import { NextResponse } from "next/server";
import {
  getRestStopCandidates,
  type RestStopCandidate,
} from "@/lib/restStops";
import type {
  RestStopRecommendation,
  RestStopRecommendationContext,
  RouteCoordinate,
  RouteLocation,
} from "@/lib/routing";

const MIN_WALK_DURATION_SECONDS = 20 * 60;
const MAX_REST_STOPS = 2;
const MAX_ROUTE_COORDINATES = 5000;

type RestStopRequest = {
  coordinates: RouteCoordinate[];
  distanceMeters: number;
  durationSeconds: number;
  locations: RouteLocation[];
  maxStops: number;
  excludedStopIds: string[];
  context: RestStopRecommendationContext;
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

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isRestStopRecommendationContext(
  value: unknown,
): value is RestStopRecommendationContext {
  if (!isRecord(value) || !isRecord(value.demoWalker)) return false;
  const walker = value.demoWalker;
  if (
    value.language !== "en"
    && value.language !== "zh"
  ) return false;
  if (
    walker.source !== "demo"
    || !["light", "moderate", "high"].includes(String(walker.exertionLevel))
    || typeof walker.minutesSinceLastDrink !== "number"
    || !Number.isInteger(walker.minutesSinceLastDrink)
    || walker.minutesSinceLastDrink < 0
    || walker.minutesSinceLastDrink > 24 * 60
    || typeof walker.waterIntakeMl !== "number"
    || !Number.isInteger(walker.waterIntakeMl)
    || walker.waterIntakeMl < 0
    || walker.waterIntakeMl > 5_000
  ) return false;

  if (value.currentWeather === null) return true;
  if (!isRecord(value.currentWeather)) return false;
  const weather = value.currentWeather;
  return (
    weather.source === "cwa"
    || weather.source === "open-meteo"
    || weather.source === "demo"
  )
    && typeof weather.description === "string"
    && weather.description.length <= 200
    && (weather.observedAt === null
      || (typeof weather.observedAt === "string" && weather.observedAt.length <= 64))
    && isNullableNumber(weather.currentTemperatureC)
    && isNullableNumber(weather.apparentTemperatureC)
    && isNullableNumber(weather.relativeHumidityPercent)
    && (weather.relativeHumidityPercent === null
      || (weather.relativeHumidityPercent >= 0 && weather.relativeHumidityPercent <= 100))
    && isNullableNumber(weather.precipitationMm)
    && (weather.precipitationMm === null || weather.precipitationMm >= 0)
    && isNullableNumber(weather.windSpeedKph)
    && (weather.windSpeedKph === null || weather.windSpeedKph >= 0)
    && typeof weather.startTime === "string"
    && weather.startTime.length <= 64
    && typeof weather.endTime === "string"
    && weather.endTime.length <= 64
    && isNullableNumber(weather.minTemperature)
    && isNullableNumber(weather.maxTemperature)
    && isNullableNumber(weather.precipitationProbability)
    && (weather.precipitationProbability === null
      || (weather.precipitationProbability >= 0 && weather.precipitationProbability <= 100));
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
    && value.excludedStopIds.every((id) => typeof id === "string" && id.length <= 100)
    && isRestStopRecommendationContext(value.context);
}

function shouldPrioritizeWater(context: RestStopRecommendationContext): boolean {
  const temperature = context.currentWeather?.currentTemperatureC
    ?? context.currentWeather?.maxTemperature;
  return context.demoWalker.minutesSinceLastDrink >= 30
    || (temperature !== null && temperature !== undefined && temperature >= 30);
}

function createResourceReason(
  candidate: RestStopCandidate,
  language: RestStopRecommendationContext["language"],
): string {
  if (candidate.source === "public-toilet") {
    return language === "zh"
      ? "資料集確認此處為公廁，可作為沿途如廁選項。"
      : "The local dataset lists this location as a public restroom along the route.";
  }

  const amenities = candidate.amenities.join("、");
  return language === "zh"
    ? `此涼適點${amenities ? `提供${amenities}` : "可供途中休息"}，適合作為沿途休息選項。`
    : `This listed cooling facility offers ${amenities || "a place to rest"} along the route.`;
}

function diversifyStoreRecommendations(
  suggestions: { id: string; reason: string }[],
  candidates: RestStopCandidate[],
  language: RestStopRecommendationContext["language"],
): { id: string; reason: string }[] {
  if (suggestions.length < 2) return suggestions;

  const candidatesById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const repeatedStoreIndex = suggestions.findIndex((suggestion, index) =>
    index > 0 && candidatesById.get(suggestion.id)?.source === "convenience-store",
  );
  const firstCandidate = candidatesById.get(suggestions[0]?.id ?? "");
  if (
    repeatedStoreIndex < 0
    || firstCandidate?.source !== "convenience-store"
  ) return suggestions;

  const existingIds = new Set(suggestions.map((suggestion) => suggestion.id));
  const alternative = candidates.find((candidate) =>
    candidate.source !== "convenience-store" && !existingIds.has(candidate.id),
  );
  if (!alternative) return suggestions;

  return suggestions.map((suggestion, index) =>
    index === repeatedStoreIndex
      ? { id: alternative.id, reason: createResourceReason(alternative, language) }
      : suggestion,
  );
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
    const responseLanguage = request.context.language === "zh"
      ? "繁體中文"
      : "English";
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
              "根據提供的即時天氣、天氣預報和示範步行者狀態調整建議，避免診斷或提供醫療建議。",
              "使用即時氣溫判斷炎熱程度；只有即時氣溫不存在時才參考預報最高溫。",
              "若示範步行者超過 30 分鐘未喝水，或氣溫達 30°C，且有已確認飲水機，優先選擇至少一個可裝水的地點。",
              "若沒有已確認的飲水機，可推薦便利商店購買瓶裝水；不可說便利商店可以裝水。",
              "可依步行距離和候選資料建議休息地點、公廁或補水點；不能把公廁說成休息設施。",
              "有多個名額時，避免重複推薦多間便利商店；若候選資料有合適涼適點或公廁，優先讓建議涵蓋不同用途。",
              "路程超過 45 分鐘且候選資料有公廁或設有廁所的涼適點時，在名額允許下推薦其中一個。",
              "也要考量空調、座位、無障礙設施，並讓步行路段分布合理。",
              "便利商店僅是補給候選，不可宣稱一定有座位、空調或適合久坐。",
              "營業時間只供參考，不可宣稱地點目前營業或保證可使用。",
              `以${responseLanguage}提供簡短、根據資料的選擇理由；若都不合適，回傳空陣列。`,
            ].join(""),
          },
          {
            role: "user",
            content: JSON.stringify({
              routeDistanceMeters: request.distanceMeters,
              routeDurationMinutes: Math.round(request.durationSeconds / 60),
              maxStops: request.maxStops,
              existingStops: request.locations.slice(1, -1).map((location) => location.name),
              currentWeather: request.context.currentWeather,
              demoWalker: request.context.demoWalker,
              prioritizeWater: shouldPrioritizeWater(request.context),
              candidates: candidates.map((candidate) => ({
                id: candidate.id,
                name: candidate.name,
                source: candidate.source,
                facilityType: candidate.facilityType,
                address: candidate.address,
                openingHours: candidate.openingHours,
                amenities: candidate.amenities,
                waterDispenser: candidate.waterDispenser,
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
    const prioritizeWater = shouldPrioritizeWater(body.context);
    const candidates = await getRestStopCandidates(
      body.coordinates,
      body.locations,
      body.excludedStopIds,
      prioritizeWater,
    );
    if (candidates.length === 0) {
      return NextResponse.json({ stops: [] satisfies RestStopRecommendation[] });
    }

    let suggestions = diversifyStoreRecommendations(
      await askOpenAiToSelectStops(candidates, body),
      candidates,
      body.context.language,
    );
    if (suggestions.length > body.maxStops) {
      throw new Error("AI 推薦的休息點數量超過本次路線可容納上限。");
    }

    const candidatesById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    const waterCandidate = prioritizeWater
      ? candidates.find((candidate) => candidate.waterDispenser)
      : undefined;
    if (
      waterCandidate
      && !suggestions.some((suggestion) => suggestion.id === waterCandidate.id)
      && body.maxStops > 0
    ) {
      const waterReason = body.context.language === "zh"
        ? `示範步行者已 ${body.context.demoWalker.minutesSinceLastDrink} 分鐘未補水，且此地點資料確認有飲水機。`
        : `The demo walker last drank water ${body.context.demoWalker.minutesSinceLastDrink} minutes ago, and this location has a verified water dispenser.`;
      suggestions = [
        ...suggestions.slice(0, body.maxStops - 1),
        { id: waterCandidate.id, reason: waterReason },
      ];
    }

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
        waterDispenser: candidate.waterDispenser,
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
