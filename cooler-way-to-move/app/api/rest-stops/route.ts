import { NextResponse } from "next/server";
import {
  getRestStopCandidates,
  type RestStopCandidate,
} from "@/lib/restStops";
import type {
  RestStopRecommendation,
  RouteCoordinate,
  RouteLocation,
} from "@/lib/routing";

const MIN_WALK_DURATION_SECONDS = 30 * 60;
const MAX_REST_STOPS = 2;
const MAX_ROUTE_COORDINATES = 5000;

type RestStopRequest = {
  coordinates: RouteCoordinate[];
  distanceMeters: number;
  durationSeconds: number;
  locations: RouteLocation[];
  maxStops: number;
  excludedStopIds: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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

function isRouteLocation(value: unknown): value is RouteLocation {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.name === "string"
    && typeof value.latitude === "number"
    && Number.isFinite(value.latitude)
    && value.latitude >= -90
    && value.latitude <= 90
    && typeof value.longitude === "number"
    && Number.isFinite(value.longitude)
    && value.longitude >= -180
    && value.longitude <= 180;
}

function isRestStopRequest(value: unknown): value is RestStopRequest {
  if (!isRecord(value)) return false;
  return Array.isArray(value.coordinates)
    && value.coordinates.length >= 2
    && value.coordinates.length <= MAX_ROUTE_COORDINATES
    && value.coordinates.every(isRouteCoordinate)
    && typeof value.distanceMeters === "number"
    && Number.isFinite(value.distanceMeters)
    && value.distanceMeters > 0
    && value.distanceMeters <= 200_000
    && typeof value.durationSeconds === "number"
    && Number.isFinite(value.durationSeconds)
    && value.durationSeconds > 0
    && value.durationSeconds <= 24 * 60 * 60
    && Array.isArray(value.locations)
    && value.locations.length >= 2
    && value.locations.length <= 5
    && value.locations.every(isRouteLocation)
    && typeof value.maxStops === "number"
    && Number.isInteger(value.maxStops)
    && value.maxStops >= 0
    && value.maxStops <= MAX_REST_STOPS
    && Array.isArray(value.excludedStopIds)
    && value.excludedStopIds.length <= 100
    && value.excludedStopIds.every((id) => typeof id === "string" && id.length <= 100);
}

function readSuggestedIds(value: unknown): { id: string; reason: string }[] {
  if (!isRecord(value) || !Array.isArray(value.stops)) {
    throw new Error("AI 回傳的休息點格式無效。");
  }

  return value.stops.map((stop) => {
    if (!isRecord(stop) || typeof stop.id !== "string" || typeof stop.reason !== "string") {
      throw new Error("AI 回傳的休息點格式無效。");
    }
    const reason = stop.reason.trim();
    if (!reason || reason.length > 160) {
      throw new Error("AI 回傳的休息原因格式無效。");
    }
    return { id: stop.id, reason };
  });
}

async function askOpenAiToSelectStops(
  candidates: RestStopCandidate[],
  request: RestStopRequest,
): Promise<{ id: string; reason: string }[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("尚未在 Next.js 專案的 .env 設定 OPENAI_API_KEY。");

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        store: false,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content: [
              "你是台南步行旅程的休息點規劃助手。",
              "只能從提供的候選資料選擇 0 到指定上限的地點，不可創造或修改地點。",
              "優先考慮空調、座位、飲水及無障礙設施，並讓步行路段分布合理。",
              "便利商店僅是補給候選，不可宣稱一定有座位、空調或適合久坐。",
              "營業時間只供參考，不可宣稱地點目前營業或保證可使用。",
              "以繁體中文提供簡短、根據資料的選擇理由；若都不合適，回傳空陣列。",
            ].join(""),
          },
          {
            role: "user",
            content: JSON.stringify({
              routeDistanceMeters: request.distanceMeters,
              routeDurationMinutes: Math.round(request.durationSeconds / 60),
              maxStops: request.maxStops,
              existingStops: request.locations.slice(1, -1).map((location) => location.name),
              candidates: candidates.map((candidate) => ({
                id: candidate.id,
                name: candidate.name,
                source: candidate.source,
                facilityType: candidate.facilityType,
                address: candidate.address,
                openingHours: candidate.openingHours,
                amenities: candidate.amenities,
                distanceFromRouteMeters: candidate.distanceFromRouteMeters,
                routePositionPercent: candidate.routePositionPercent,
              })),
            }),
          },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "rest_stop_recommendations",
            strict: true,
            schema: {
              type: "object",
              properties: {
                stops: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      reason: { type: "string" },
                    },
                    required: ["id", "reason"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["stops"],
              additionalProperties: false,
            },
          },
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    console.error("OpenAI rest-stop recommendation request failed:", error);
    throw new Error("目前無法連線 OpenAI 休息點推薦服務，請稍後再試。");
  }

  if (!response.ok) {
    console.error(`OpenAI rest-stop recommendation returned HTTP ${response.status}.`);
    if (response.status === 401 || response.status === 403) {
      throw new Error("OpenAI API Key 無效，或目前帳號無法使用休息點推薦模型。");
    }
    if (response.status === 429) {
      throw new Error("OpenAI API 額度不足或請求過於頻繁，請檢查帳戶額度。");
    }
    throw new Error("OpenAI 休息點推薦服務暫時無法使用。");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    console.error("OpenAI returned invalid JSON for rest-stop recommendations:", error);
    throw new Error("OpenAI 回傳了無效的休息點推薦資料。");
  }

  if (!isRecord(payload) || !Array.isArray(payload.choices)) {
    throw new Error("OpenAI 回傳的休息點推薦格式無效。");
  }
  const firstChoice = payload.choices[0];
  if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
    throw new Error("OpenAI 沒有回傳休息點推薦內容。");
  }
  const content = firstChoice.message.content;
  if (typeof content !== "string") {
    throw new Error("OpenAI 沒有回傳可讀取的休息點推薦內容。");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("OpenAI 回傳的休息點推薦不是有效 JSON。");
  }

  return readSuggestedIds(parsed);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "休息點推薦請求內容無效。" }, { status: 400 });
  }

  if (!isRestStopRequest(body)) {
    return NextResponse.json({ error: "請提供有效的路線與休息點推薦參數。" }, { status: 400 });
  }
  if (body.durationSeconds < MIN_WALK_DURATION_SECONDS || body.maxStops === 0) {
    return NextResponse.json({ stops: [] satisfies RestStopRecommendation[] });
  }

  try {
    const candidates = await getRestStopCandidates(
      body.coordinates,
      body.locations,
      body.excludedStopIds,
    );
    if (candidates.length === 0) {
      return NextResponse.json({ stops: [] satisfies RestStopRecommendation[] });
    }

    const suggestions = await askOpenAiToSelectStops(candidates, body);
    if (suggestions.length > body.maxStops) {
      throw new Error("AI 推薦的休息點數量超過本次路線可容納上限。");
    }

    const candidatesById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    const usedIds = new Set<string>();
    const stops = suggestions.map(({ id, reason }) => {
      const candidate = candidatesById.get(id);
      if (!candidate || usedIds.has(id)) {
        throw new Error("AI 推薦了不存在或重複的休息點。");
      }
      usedIds.add(id);
      return {
        id: candidate.id,
        name: candidate.name,
        source: candidate.source,
        facilityType: candidate.facilityType,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        address: candidate.address,
        openingHours: candidate.openingHours,
        amenities: candidate.amenities,
        reason,
        distanceFromRouteMeters: candidate.distanceFromRouteMeters,
        routePositionPercent: candidate.routePositionPercent,
      } satisfies RestStopRecommendation;
    }).sort((first, second) => {
      const firstCandidate = candidatesById.get(first.id);
      const secondCandidate = candidatesById.get(second.id);
      return (firstCandidate?.alongRouteMeters ?? 0) - (secondCandidate?.alongRouteMeters ?? 0);
    });

    return NextResponse.json({ stops });
  } catch (error) {
    const message = error instanceof Error ? error.message : "推薦中途休息點時發生錯誤。";
    console.error("Rest-stop recommendation failed:", error);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
