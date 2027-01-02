import { NextResponse } from "next/server";
import { createShadowFeatureCollection, getSolarPosition } from "@/lib/shadows";
import type { RouteCoordinate } from "@/lib/routing";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const CACHE_TTL_MS = 10 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_FEATURES = 2_000;
const MAX_ROUTE_CELLS = 200;
const DEFAULT_BUILDING_HEIGHT_METERS = 9;
const DEFAULT_TREE_HEIGHT_METERS = 6;
const MIN_REQUEST_INTERVAL_MS = 1_000;
const ROUTE_CELL_SIZE_DEGREES = 0.005;
const METERS_PER_LATITUDE_DEGREE = 110_540;

type ShadowObstacle = GeoJSON.Feature<
  GeoJSON.Polygon,
  {
    id: string;
    kind: "building" | "tree";
    heightMeters: number;
    heightEstimated: boolean;
  }
>;

type CachedObstacles = {
  expiresAt: number;
  features: ShadowObstacle[];
};

const obstacleCache = new Map<string, CachedObstacles>();
let requestQueue = Promise.resolve();
let lastRequestAt = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parsePositiveNumber(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  const numeric = Number.parseFloat(normalized);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return normalized.endsWith("ft") || normalized.endsWith("feet")
    ? numeric * 0.3048
    : numeric;
}

function getBuildingHeight(tags: Record<string, unknown>) {
  const height = parsePositiveNumber(tags.height);
  if (height !== null && height <= 300) {
    return { heightMeters: height, heightEstimated: false };
  }

  const levels = parsePositiveNumber(tags["building:levels"]);
  if (levels !== null && levels <= 100) {
    return { heightMeters: Math.min(levels * 3.2, 300), heightEstimated: true };
  }

  return {
    heightMeters: DEFAULT_BUILDING_HEIGHT_METERS,
    heightEstimated: true,
  };
}

function getTreeHeight(tags: Record<string, unknown>) {
  const height = parsePositiveNumber(tags.height);
  if (height !== null && height <= 100) {
    return { heightMeters: height, heightEstimated: false };
  }
  return { heightMeters: DEFAULT_TREE_HEIGHT_METERS, heightEstimated: true };
}

function parseWayCoordinates(value: unknown): number[][] | null {
  if (!Array.isArray(value) || value.length < 4) return null;
  const coordinates: number[][] = [];
  for (const point of value) {
    if (!isRecord(point) || typeof point.lon !== "number" || typeof point.lat !== "number") {
      return null;
    }
    if (
      !Number.isFinite(point.lon)
      || !Number.isFinite(point.lat)
      || point.lon < -180
      || point.lon > 180
      || point.lat < -90
      || point.lat > 90
    ) return null;
    coordinates.push([point.lon, point.lat]);
  }

  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  if (!first || !last) return null;
  if (first[0] !== last[0] || first[1] !== last[1]) coordinates.push([...first]);
  return coordinates;
}

function createTreeCanopy(
  longitude: number,
  latitude: number,
  tags: Record<string, unknown>,
): number[][] {
  const crownDiameter = parsePositiveNumber(tags["diameter_crown"]);
  const radiusMeters = crownDiameter !== null && crownDiameter <= 50
    ? crownDiameter / 2
    : 2;
  const latitudeScale = 110_540;
  const longitudeScale = 111_320 * Math.cos(latitude * Math.PI / 180);
  const ring: number[][] = [];

  for (let index = 0; index <= 12; index += 1) {
    const angle = (index / 12) * Math.PI * 2;
    ring.push([
      longitude + (Math.cos(angle) * radiusMeters) / longitudeScale,
      latitude + (Math.sin(angle) * radiusMeters) / latitudeScale,
    ]);
  }
  return ring;
}

function parseOverpassResponse(value: unknown): ShadowObstacle[] | null {
  if (!isRecord(value) || !Array.isArray(value.elements)) return null;
  const features: ShadowObstacle[] = [];

  for (const element of value.elements) {
    if (!isRecord(element) || !isRecord(element.tags)) continue;
    const tags = element.tags;
    const id = `${String(element.type)}-${String(element.id)}`;

    if (element.type === "way") {
      const coordinates = parseWayCoordinates(element.geometry);
      if (!coordinates) continue;

      if (typeof tags.building === "string" && tags.building !== "no") {
        const { heightMeters, heightEstimated } = getBuildingHeight(tags);
        features.push({
          type: "Feature",
          id,
          properties: { id, kind: "building", heightMeters, heightEstimated },
          geometry: { type: "Polygon", coordinates: [coordinates] },
        });
      } else if (tags.natural === "tree") {
        const { heightMeters, heightEstimated } = getTreeHeight(tags);
        features.push({
          type: "Feature",
          id,
          properties: { id, kind: "tree", heightMeters, heightEstimated },
          geometry: { type: "Polygon", coordinates: [coordinates] },
        });
      }
    } else if (
      element.type === "node"
      && tags.natural === "tree"
      && typeof element.lon === "number"
      && typeof element.lat === "number"
      && Number.isFinite(element.lon)
      && Number.isFinite(element.lat)
    ) {
      const { heightMeters, heightEstimated } = getTreeHeight(tags);
      features.push({
        type: "Feature",
        id,
        properties: { id, kind: "tree", heightMeters, heightEstimated },
        geometry: {
          type: "Polygon",
          coordinates: [createTreeCanopy(element.lon, element.lat, tags)],
        },
      });
    }

    if (features.length >= MAX_FEATURES) break;
  }

  return features;
}

async function waitForRequestSlot(signal: AbortSignal): Promise<boolean> {
  const previousRequest = requestQueue;
  let releaseQueue!: () => void;
  requestQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });
  await previousRequest;

  try {
    if (signal.aborted) return false;
    const waitMilliseconds = MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (waitMilliseconds > 0) {
      const canContinue = await new Promise<boolean>((resolve) => {
        const timeout = setTimeout(() => {
          signal.removeEventListener("abort", abort);
          resolve(true);
        }, waitMilliseconds);
        const abort = () => {
          clearTimeout(timeout);
          resolve(false);
        };
        signal.addEventListener("abort", abort, { once: true });
      });
      if (!canContinue) return false;
    }
    if (signal.aborted) return false;
    lastRequestAt = Date.now();
    return true;
  } finally {
    releaseQueue();
  }
}

async function fetchOverpass(query: string, request: Request): Promise<Response | null> {
  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  request.signal.addEventListener("abort", abortRequest, { once: true });
  try {
    const hasRequestSlot = await waitForRequestSlot(controller.signal);
    if (!hasRequestSlot) return null;
    return await fetch(OVERPASS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
        "User-Agent": "CoolerWayToMove/0.1",
      },
      body: new URLSearchParams({ data: query }),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (!request.signal.aborted) {
      console.error("OpenStreetMap shadow data request failed:", error);
    }
    return null;
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", abortRequest);
  }
}

function isRouteCoordinate(value: unknown): value is RouteCoordinate {
  return Array.isArray(value)
    && value.length === 2
    && typeof value[0] === "number"
    && Number.isFinite(value[0])
    && value[0] >= -180
    && value[0] <= 180
    && typeof value[1] === "number"
    && Number.isFinite(value[1])
    && value[1] >= -90
    && value[1] <= 90;
}

function getRouteCells(routes: RouteCoordinate[][]): string[] {
  const cells = new Set<string>();
  for (const route of routes) {
    for (const [longitude, latitude] of route) {
      const latitudeCell = Math.floor(latitude / ROUTE_CELL_SIZE_DEGREES);
      const longitudeCell = Math.floor(longitude / ROUTE_CELL_SIZE_DEGREES);
      for (let latitudeOffset = -1; latitudeOffset <= 1; latitudeOffset += 1) {
        for (let longitudeOffset = -1; longitudeOffset <= 1; longitudeOffset += 1) {
          cells.add(`${latitudeCell + latitudeOffset},${longitudeCell + longitudeOffset}`);
        }
      }
    }
  }
  return [...cells].sort();
}

function createRouteShadowQuery(cells: string[]): string {
  const queries = cells.flatMap((cell) => {
    const [latitudeCell, longitudeCell] = cell.split(",").map(Number);
    const south = Math.max(-90, latitudeCell * ROUTE_CELL_SIZE_DEGREES);
    const west = Math.max(-180, longitudeCell * ROUTE_CELL_SIZE_DEGREES);
    const north = Math.min(90, south + ROUTE_CELL_SIZE_DEGREES);
    const east = Math.min(180, west + ROUTE_CELL_SIZE_DEGREES);
    const bounds = `${south},${west},${north},${east}`;
    return [
      `way["building"](${bounds});`,
      `way["natural"="tree"](${bounds});`,
      `node["natural"="tree"](${bounds});`,
    ];
  });
  return `[out:json][timeout:25];(${queries.join("")});out body geom;`;
}

function isPointInRing(point: RouteCoordinate, ring: number[][]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const currentPoint = ring[index];
    const previousPoint = ring[previous];
    if (!currentPoint || !previousPoint) continue;
    const crosses = (currentPoint[1] > point[1]) !== (previousPoint[1] > point[1])
      && point[0] < ((previousPoint[0] - currentPoint[0]) * (point[1] - currentPoint[1]))
        / (previousPoint[1] - currentPoint[1]) + currentPoint[0];
    if (crosses) inside = !inside;
  }
  return inside;
}

function indexShadowsByCell(
  shadows: ReturnType<typeof createShadowFeatureCollection>,
): Map<string, typeof shadows.features> {
  const index = new Map<string, typeof shadows.features>();
  for (const feature of shadows.features) {
    const points = feature.geometry.coordinates.flat();
    if (points.length === 0) continue;
    let minLongitude = Number.POSITIVE_INFINITY;
    let maxLongitude = Number.NEGATIVE_INFINITY;
    let minLatitude = Number.POSITIVE_INFINITY;
    let maxLatitude = Number.NEGATIVE_INFINITY;
    for (const point of points) {
      minLongitude = Math.min(minLongitude, point[0]);
      maxLongitude = Math.max(maxLongitude, point[0]);
      minLatitude = Math.min(minLatitude, point[1]);
      maxLatitude = Math.max(maxLatitude, point[1]);
    }
    const minLongitudeCell = Math.floor(minLongitude / ROUTE_CELL_SIZE_DEGREES);
    const maxLongitudeCell = Math.floor(maxLongitude / ROUTE_CELL_SIZE_DEGREES);
    const minLatitudeCell = Math.floor(minLatitude / ROUTE_CELL_SIZE_DEGREES);
    const maxLatitudeCell = Math.floor(maxLatitude / ROUTE_CELL_SIZE_DEGREES);

    for (let latitudeCell = minLatitudeCell; latitudeCell <= maxLatitudeCell; latitudeCell += 1) {
      for (let longitudeCell = minLongitudeCell; longitudeCell <= maxLongitudeCell; longitudeCell += 1) {
        const key = `${latitudeCell},${longitudeCell}`;
        const features = index.get(key);
        if (features) features.push(feature);
        else index.set(key, [feature]);
      }
    }
  }
  return index;
}

function getRouteShadeCoverage(
  route: RouteCoordinate[],
  shadowIndex: Map<string, ReturnType<typeof createShadowFeatureCollection>["features"]>,
): number {
  let routeLengthMeters = 0;
  let shadedMeters = 0;

  for (let index = 1; index < route.length; index += 1) {
    const start = route[index - 1];
    const end = route[index];
    if (!start || !end) continue;
    const latitudeRadians = ((start[1] + end[1]) / 2) * Math.PI / 180;
    const deltaX = (end[0] - start[0]) * 111_320 * Math.cos(latitudeRadians);
    const deltaY = (end[1] - start[1]) * METERS_PER_LATITUDE_DEGREE;
    const segmentLength = Math.hypot(deltaX, deltaY);
    if (segmentLength === 0) continue;

    const sampleCount = Math.max(1, Math.ceil(segmentLength / 10));
    const sampleLength = segmentLength / sampleCount;
    routeLengthMeters += segmentLength;
    for (let sample = 0; sample < sampleCount; sample += 1) {
      const fraction = (sample + 0.5) / sampleCount;
      const point: RouteCoordinate = [
        start[0] + (end[0] - start[0]) * fraction,
        start[1] + (end[1] - start[1]) * fraction,
      ];
      const cell = `${Math.floor(point[1] / ROUTE_CELL_SIZE_DEGREES)},${Math.floor(point[0] / ROUTE_CELL_SIZE_DEGREES)}`;
      const isShaded = (shadowIndex.get(cell) ?? []).some((feature) => {
        const [outerRing, ...holes] = feature.geometry.coordinates;
        return outerRing !== undefined
          && isPointInRing(point, outerRing)
          && !holes.some((hole) => isPointInRing(point, hole));
      });
      if (isShaded) shadedMeters += sampleLength;
    }
  }

  return routeLengthMeters === 0 ? 0 : shadedMeters / routeLengthMeters;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const bounds = ["south", "west", "north", "east"].map((key) =>
    Number(url.searchParams.get(key)),
  );
  const [south, west, north, east] = bounds;

  if (
    bounds.some((bound) => !Number.isFinite(bound))
    || south === undefined
    || west === undefined
    || north === undefined
    || east === undefined
    || south >= north
    || west >= east
    || south < -90
    || north > 90
    || west < -180
    || east > 180
    || north - south > 0.04
    || east - west > 0.04
  ) {
    return NextResponse.json({ error: "invalid_shadow_bounds" }, { status: 400 });
  }

  const cacheKey = bounds.map((bound) => bound.toFixed(3)).join(",");
  const cached = obstacleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ features: cached.features });
  }
  if (cached) obstacleCache.delete(cacheKey);

  const bbox = `${south},${west},${north},${east}`;
  const query = [
    "[out:json][timeout:20];",
    "(",
    `way["building"](${bbox});`,
    `way["natural"="tree"](${bbox});`,
    `node["natural"="tree"](${bbox});`,
    ");",
    "out body geom;",
  ].join("");

  const response = await fetchOverpass(query, request);
  if (!response) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return NextResponse.json({ error: "shadow_data_unavailable" }, { status: 502 });
  }

  if (!response.ok) {
    console.error(`OpenStreetMap shadow data returned HTTP ${response.status}.`);
    return NextResponse.json({ error: "shadow_data_unavailable" }, { status: 502 });
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    console.error("OpenStreetMap shadow data returned invalid JSON:", error);
    return NextResponse.json({ error: "shadow_data_invalid" }, { status: 502 });
  }

  const features = parseOverpassResponse(payload);
  if (!features) {
    console.error("Could not parse OpenStreetMap building and tree data.");
    return NextResponse.json({ error: "shadow_data_invalid" }, { status: 502 });
  }

  if (obstacleCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = obstacleCache.keys().next().value;
    if (oldestKey !== undefined) obstacleCache.delete(oldestKey);
  }
  obstacleCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, features });
  return NextResponse.json({ features });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_shade_route_request" }, { status: 400 });
  }

  if (!isRecord(body)
    || !Array.isArray(body.routes)
    || body.routes.length < 1
    || body.routes.length > 3
    || !body.routes.every((route) =>
      Array.isArray(route)
      && route.length >= 2
      && route.length <= 10_000
      && route.every(isRouteCoordinate))
    || typeof body.departureTime !== "string"
    || !Number.isFinite(Date.parse(body.departureTime))
  ) {
    return NextResponse.json({ error: "invalid_shade_route_request" }, { status: 400 });
  }

  const routes = body.routes as RouteCoordinate[][];
  const cells = getRouteCells(routes);
  if (cells.length > MAX_ROUTE_CELLS) {
    return NextResponse.json({ error: "shade_route_too_large" }, { status: 413 });
  }
  const cacheKey = `route:${cells.join("|")}`;
  const cached = obstacleCache.get(cacheKey);
  let obstacles = cached && cached.expiresAt > Date.now() ? cached.features : null;
  if (!obstacles) {
    const response = await fetchOverpass(createRouteShadowQuery(cells), request);
    if (!response) {
      if (request.signal.aborted) return new Response(null, { status: 499 });
      return NextResponse.json({ error: "shadow_data_unavailable" }, { status: 502 });
    }
    if (!response.ok) {
      console.error(`OpenStreetMap shadow data returned HTTP ${response.status}.`);
      return NextResponse.json({ error: "shadow_data_unavailable" }, { status: 502 });
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      console.error("OpenStreetMap shadow data returned invalid JSON:", error);
      return NextResponse.json({ error: "shadow_data_invalid" }, { status: 502 });
    }
    obstacles = parseOverpassResponse(payload);
    if (!obstacles) {
      console.error("Could not parse OpenStreetMap building and tree data.");
      return NextResponse.json({ error: "shadow_data_invalid" }, { status: 502 });
    }
    if (obstacleCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = obstacleCache.keys().next().value;
      if (oldestKey !== undefined) obstacleCache.delete(oldestKey);
    }
    obstacleCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, features: obstacles });
  }

  const departureDate = new Date(body.departureTime);
  const shadowsByRoute = routes.map((route) => {
    const middlePoint = route[Math.floor(route.length / 2)];
    if (!middlePoint) {
      return createShadowFeatureCollection([], 0, 0, 0);
    }
    const solarPosition = getSolarPosition(departureDate, middlePoint[1], middlePoint[0]);
    return createShadowFeatureCollection(
      obstacles,
      middlePoint[1],
      solarPosition.azimuthDegrees,
      solarPosition.elevationDegrees,
    );
  });
  const coverages = routes.map((route, index) => {
    const shadows = shadowsByRoute[index];
    return shadows
      ? getRouteShadeCoverage(route, indexShadowsByCell(shadows))
      : 0;
  });
  const middleRoutePoint = routes[0]?.[Math.floor((routes[0]?.length ?? 0) / 2)];
  const hasSunlight = middleRoutePoint
    ? getSolarPosition(departureDate, middleRoutePoint[1], middleRoutePoint[0])
      .elevationDegrees > 3
    : false;

  return NextResponse.json({ coverages, hasSunlight });
}
