import { NextResponse } from "next/server";
import type {
  RouteCoordinate,
  WalkingRoutePath,
  WalkingRouteResult,
} from "@/lib/routing";

type ValhallaManeuver = {
  instruction?: unknown;
  length?: unknown;
  time?: unknown;
};

type ValhallaLeg = {
  shape?: unknown;
  maneuvers?: unknown;
};

type ValhallaTrip = {
  summary?: {
    length?: unknown;
    time?: unknown;
  };
  legs?: unknown;
};

type RouteRequestLocation = {
  lat: number;
  lon: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRouteRequestLocation(value: unknown): value is RouteRequestLocation {
  if (!isRecord(value)) return false;
  return typeof value.lat === "number"
    && Number.isFinite(value.lat)
    && value.lat >= -90
    && value.lat <= 90
    && typeof value.lon === "number"
    && Number.isFinite(value.lon)
    && value.lon >= -180
    && value.lon <= 180;
}

function decodePolyline6(encoded: string): RouteCoordinate[] {
  const coordinates: RouteCoordinate[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  const decodeComponent = () => {
    let result = 0;
    let shift = 0;
    let byte = 0;

    do {
      if (index >= encoded.length || shift > 30) {
        throw new Error("路線幾何資料格式錯誤。");
      }
      byte = encoded.charCodeAt(index) - 63;
      if (byte < 0 || byte > 63) throw new Error("路線幾何資料格式錯誤。");
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    return (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
  };

  while (index < encoded.length) {
    latitude += decodeComponent();
    longitude += decodeComponent();
    coordinates.push([longitude / 1e6, latitude / 1e6]);
  }

  return coordinates;
}

function normalizeValhallaTrip(tripValue: unknown): WalkingRoutePath | null {
  if (!isRecord(tripValue)) return null;
  const trip = tripValue as ValhallaTrip;
  const summary = trip.summary;
  if (
    !summary
    || typeof summary.length !== "number"
    || !Number.isFinite(summary.length)
    || typeof summary.time !== "number"
    || !Number.isFinite(summary.time)
    || !Array.isArray(trip.legs)
    || trip.legs.length === 0
  ) {
    return null;
  }

  const coordinates: RouteCoordinate[] = [];
  const maneuvers: WalkingRouteResult["maneuvers"] = [];

  for (const legValue of trip.legs) {
    if (!isRecord(legValue)) return null;
    const leg = legValue as ValhallaLeg;
    if (typeof leg.shape !== "string" || !Array.isArray(leg.maneuvers)) return null;

    const legCoordinates = decodePolyline6(leg.shape);
    coordinates.push(...(coordinates.length > 0 ? legCoordinates.slice(1) : legCoordinates));

    for (const maneuverValue of leg.maneuvers as ValhallaManeuver[]) {
      if (
        !maneuverValue
        || typeof maneuverValue.instruction !== "string"
        || typeof maneuverValue.length !== "number"
        || !Number.isFinite(maneuverValue.length)
        || typeof maneuverValue.time !== "number"
        || !Number.isFinite(maneuverValue.time)
      ) {
        return null;
      }
      maneuvers.push({
        instruction: maneuverValue.instruction,
        distanceMeters: maneuverValue.length * 1000,
        durationSeconds: maneuverValue.time,
      });
    }
  }

  if (coordinates.length < 2) return null;

  return {
    coordinates,
    distanceMeters: summary.length * 1000,
    durationSeconds: summary.time,
    maneuvers,
  };
}

function normalizeValhallaResponse(value: unknown): WalkingRouteResult | null {
  if (!isRecord(value)) return null;
  const route = normalizeValhallaTrip(value.trip);
  if (!route) return null;

  const alternatives: WalkingRoutePath[] = [];
  if (Array.isArray(value.alternates)) {
    for (const alternate of value.alternates) {
      if (!isRecord(alternate)) return null;
      const candidate = normalizeValhallaTrip(alternate.trip ?? alternate);
      if (!candidate) return null;
      alternatives.push(candidate);
    }
  }

  return { ...route, alternatives };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "路線請求內容無效。" }, { status: 400 });
  }

  if (
    !isRecord(body)
    || !Array.isArray(body.locations)
    || body.locations.length < 2
    || body.locations.length > 5
    || !body.locations.every(isRouteRequestLocation)
    || (body.preference !== undefined
      && body.preference !== "shade"
      && body.preference !== "fastest")
  ) {
    return NextResponse.json({ error: "請提供 2 至 5 個有效的路線地點。" }, { status: 400 });
  }

  const preferShade = body.preference === "shade";
  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch("https://valhalla1.openstreetmap.de/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locations: body.locations,
        costing: "pedestrian",
        units: "kilometers",
        ...(preferShade ? { alternates: 2 } : {}),
        directions_options: {
          units: "kilometers",
          language: "zh-TW",
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    console.error("Walking route service request failed:", error);
    return NextResponse.json(
      { error: "目前無法連線步行路線服務，請稍後再試。" },
      { status: 502 },
    );
  }

  if (!upstreamResponse.ok) {
    console.error(`Walking route service returned HTTP ${upstreamResponse.status}.`);
    return NextResponse.json(
      { error: "步行路線服務暫時無法計算此路線。" },
      { status: 502 },
    );
  }

  let upstreamData: unknown;
  try {
    upstreamData = await upstreamResponse.json();
  } catch (error) {
    console.error("Walking route service returned invalid JSON:", error);
    return NextResponse.json(
      { error: "步行路線服務回傳了無效資料。" },
      { status: 502 },
    );
  }

  let route: WalkingRouteResult | null;
  try {
    route = normalizeValhallaResponse(upstreamData);
  } catch (error) {
    console.error("Could not decode the pedestrian route geometry:", error);
    return NextResponse.json(
      { error: "步行路線服務回傳了無法解讀的路線資料。" },
      { status: 502 },
    );
  }
  if (!route) {
    console.error("Walking route service response did not contain a valid pedestrian route.");
    return NextResponse.json(
      { error: "找不到這些地點之間可用的步行路線。" },
      { status: 502 },
    );
  }

  return NextResponse.json(route);
}
