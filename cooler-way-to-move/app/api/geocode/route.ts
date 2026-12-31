import { NextResponse } from "next/server";

const DEFAULT_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const MIN_REQUEST_INTERVAL_MS = 1_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 500;

type SearchPlace = {
  id: string;
  name: string;
  displayName: string;
  latitude: number;
  longitude: number;
};

const searchCache = new Map<string, { expiresAt: number; places: SearchPlace[] }>();
let requestQueue = Promise.resolve();
let lastRequestAt = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseSearchResults(value: unknown): SearchPlace[] {
  if (!Array.isArray(value)) {
    throw new Error("地點搜尋服務回傳的資料格式無效。");
  }

  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const placeId = item.place_id;
    const displayName = item.display_name;
    const latitude = typeof item.lat === "string" ? Number(item.lat) : Number.NaN;
    const longitude = typeof item.lon === "string" ? Number(item.lon) : Number.NaN;
    if (
      (typeof placeId !== "number" && typeof placeId !== "string")
      || typeof displayName !== "string"
      || !displayName.trim()
      || !Number.isFinite(latitude)
      || latitude < -90
      || latitude > 90
      || !Number.isFinite(longitude)
      || longitude < -180
      || longitude > 180
    ) {
      return [];
    }

    const name = typeof item.name === "string" && item.name.trim()
      ? item.name.trim()
      : displayName.split(",")[0]?.trim() || displayName;
    return [{
      id: `nominatim-${placeId}`,
      name,
      displayName,
      latitude,
      longitude,
    }];
  });
}

async function waitForRequestSlot(): Promise<void> {
  const previousRequest = requestQueue;
  let releaseQueue!: () => void;
  requestQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });
  await previousRequest;

  try {
    const waitMilliseconds = MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (waitMilliseconds > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMilliseconds));
    }
    lastRequestAt = Date.now();
  } finally {
    releaseQueue();
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "地點搜尋請求內容無效。" }, { status: 400 });
  }

  if (
    !isRecord(body)
    || typeof body.query !== "string"
    || body.query.trim().length < 2
    || body.query.trim().length > 200
  ) {
    return NextResponse.json(
      { error: "請輸入 2 至 200 個字元的地點名稱或地址。" },
      { status: 400 },
    );
  }

  const query = body.query.trim();
  const language = body.language === "en" ? "en" : "zh-TW";
  const cacheKey = `${language}:${query.toLocaleLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ places: cached.places });
  }
  if (cached) searchCache.delete(cacheKey);

  let searchUrl: URL;
  try {
    searchUrl = new URL(process.env.GEOCODING_SEARCH_URL || DEFAULT_SEARCH_URL);
    if (searchUrl.protocol !== "https:") throw new Error("HTTPS is required.");
  } catch (error) {
    console.error("Invalid GEOCODING_SEARCH_URL configuration:", error);
    return NextResponse.json({ error: "地點搜尋服務設定無效。" }, { status: 500 });
  }
  searchUrl.searchParams.set("q", query);
  searchUrl.searchParams.set("format", "jsonv2");
  searchUrl.searchParams.set("countrycodes", "tw");
  searchUrl.searchParams.set("limit", "5");
  searchUrl.searchParams.set("accept-language", language);

  let upstreamResponse: Response;
  try {
    await waitForRequestSlot();
    upstreamResponse = await fetch(searchUrl, {
      headers: {
        "User-Agent": "CoolerWayToMove/0.1 (https://github.com/athena20021105-beep/cooler-way-to-move)",
        "Accept-Language": language,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Place search service request failed:", error);
    return NextResponse.json(
      { error: "目前無法連線地點搜尋服務，請稍後再試。" },
      { status: 502 },
    );
  }

  if (!upstreamResponse.ok) {
    console.error(`Place search service returned HTTP ${upstreamResponse.status}.`);
    return NextResponse.json(
      { error: "地點搜尋服務暫時無法使用，請稍後再試。" },
      { status: 502 },
    );
  }

  let upstreamData: unknown;
  try {
    upstreamData = await upstreamResponse.json();
  } catch (error) {
    console.error("Place search service returned invalid JSON:", error);
    return NextResponse.json(
      { error: "地點搜尋服務回傳了無效資料。" },
      { status: 502 },
    );
  }

  let places: SearchPlace[];
  try {
    places = parseSearchResults(upstreamData);
  } catch (error) {
    console.error("Could not parse place search results:", error);
    return NextResponse.json(
      { error: "地點搜尋服務回傳的資料格式無效。" },
      { status: 502 },
    );
  }

  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestQuery = searchCache.keys().next().value;
    if (oldestQuery !== undefined) searchCache.delete(oldestQuery);
  }
  searchCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    places,
  });
  return NextResponse.json({ places });
}
