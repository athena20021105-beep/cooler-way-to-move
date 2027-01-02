import { NextResponse } from "next/server";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const CACHE_TTL_MS = 10 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_FEATURES = 2_000;
const DEFAULT_BUILDING_HEIGHT_METERS = 9;
const DEFAULT_TREE_HEIGHT_METERS = 6;
const MIN_REQUEST_INTERVAL_MS = 1_000;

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

  let response: Response;
  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  request.signal.addEventListener("abort", abortRequest, { once: true });
  try {
    const hasRequestSlot = await waitForRequestSlot(controller.signal);
    if (!hasRequestSlot) return new Response(null, { status: 499 });
    response = await fetch(OVERPASS_URL, {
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
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("OpenStreetMap shadow data request failed:", error);
    return NextResponse.json({ error: "shadow_data_unavailable" }, { status: 502 });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", abortRequest);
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
