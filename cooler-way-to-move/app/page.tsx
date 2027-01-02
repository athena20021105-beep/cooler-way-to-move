"use client";

import { type FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import {
  CloudSun,
  ChevronDown,
  CircleUserRound,
  Clock3,
  Droplets,
  House,
  Languages,
  MapPin,
  Menu,
  Navigation,
  Plus,
  Search,
  Sparkles,
  Settings2,
  Sun,
  Trash2,
} from "lucide-react";
import MapView, { type MapViewMode } from "@/components/MapView";
import {
  isWeatherForecast,
  type WeatherForecast,
} from "@/lib/weather";
import {
  getClosestRoutePosition,
  getRouteApiError,
  isRestStopRecommendationResult,
  isWalkingRouteResult,
  type RestStopRecommendation,
  type RestStopRecommendationContext,
  type RouteCoordinate,
  type RouteLocation,
  type WalkingRouteResult,
} from "@/lib/routing";

const MIN_REST_STOP_DURATION_SECONDS = 20 * 60;
const MAX_AI_REST_STOPS = 2;
const MAX_ROUTE_LOCATIONS = 5;
const MAX_REST_STOP_ROUTE_DISTANCE_METERS = 200_000;
const MAX_REST_STOP_ROUTE_DURATION_SECONDS = 24 * 60 * 60;
const DEMO_WALKER_STATUS: RestStopRecommendationContext["demoWalker"] = {
  source: "demo",
  exertionLevel: "moderate",
  minutesSinceLastDrink: 45,
  waterIntakeMl: 350,
};

type MapPickTarget = "origin" | "destination";
type PlaceSearchResult = RouteLocation & { displayName: string };
type Language = "en" | "zh";
type RoutePreference = "shade" | "fastest";
const LANGUAGE_STORAGE_KEY = "cooler-language";

function getStoredLanguage(): Language {
  if (typeof window === "undefined") return "en";
  return window.localStorage.getItem(LANGUAGE_STORAGE_KEY) === "zh" ? "zh" : "en";
}

function subscribeToLanguage(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener("cooler-language-change", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("cooler-language-change", onChange);
  };
}

function getServerLanguage(): Language {
  return "en";
}

type LocalizedRouteLocation = RouteLocation & {
  nameZh: string;
  nameEn: string;
};

const translations = {
  en: {
    openMenu: "Open menu", plan: "Plan", explore: "Explore", myTrips: "My trips",
    planWalk: "Plan your walk", where: "Where are we going?", tripSettings: "Trip settings",
    weatherLabel: "36-hour weather forecast", weatherLoading: "Loading forecast…",
    weatherUnavailable: "Weather forecast is currently unavailable.",
    weatherEmpty: "No forecast periods are available.",
    weatherDemo: "Simulated data · not live",
    weatherCurrentSource: "Current",
    weatherForecastSource: "Forecast · CWA",
    feelsLike: "Feels like",
    humidity: "Humidity",
    wind: "Wind",
    cityName: "Tainan City", rainChance: "Rain", low: "Low", high: "High",
    routePreferences: "Route preferences", cooler: "Cooler route", shade: "Up to 15% extra distance",
    recommended: "Recommended", fastest: "Fastest route", short: "Shortest time", starting: "Starting point", destination: "Destination",
    stop: "Stop", addStop: "Add a stop", leave: "Leave now",
    walkingRoute: "Walking route", ready: "Ready to plan", routeNote: "Routes use the pedestrian network. Google Maps may recalculate the route, so the shade preference may not be retained.",
    distance: "Distance", estimated: "Estimated walk", directions: "Turn-by-turn directions",
    recalculate: "Recalculate route", findRoute: "Find walking route", googleNav: "Start navigation in Google Maps",
    searchPlace: "Search a Taiwan address or place", searchDestination: "Destination", searchOrigin: "Origin",
    searchPlaceholder: "e.g. Anping Fort, Tainan", searchAria: "Search places", setAs: "Set as",
    searchSending: "Search text is sent to OpenStreetMap; do not enter private addresses.",
    nominatimPolicy: "Nominatim usage policy", searching: "Searching Taiwan places…",
    aiRest: "AI rest & hydration advice", aiRestHint: "Recommended for walks of 20 minutes or more",
    demoDataLabel: "Demo profile · simulated, not saved",
    demoWalkerStatus: (minutes: number, waterIntake: number) =>
      `Moderate walk · last drank water ${minutes} min ago · ${waterIntake} mL during this walk.`,
    weatherContext: (
      description: string,
      temperature: number | null,
      feelsLike: number | null,
      humidity: number | null,
      wind: number | null,
      high: number | null,
      rain: number | null,
    ) =>
      `Current: ${description}${temperature === null ? "" : ` · ${temperature}°C`}${feelsLike === null ? "" : ` · feels like ${feelsLike}°C`}${humidity === null ? "" : ` · humidity ${humidity}%`}${wind === null ? "" : ` · wind ${wind} km/h`}${high === null ? "" : ` · forecast high ${high}°C`}${rain === null ? "" : ` · rain chance ${rain}%`}`,
    refillPoint: "Verified water refill",
    buyWater: "Purchase water here; refill not confirmed",
    waterRefillFound: "A verified refill point is highlighted on the route map.",
    waterRefillSuggested: "A verified refill point was found; add it to include it on the route.",
    waterRefillMissing: "No verified refill point is listed along this route. Nearby stores are purchase options only.",
    suggestedStops: "AI suggestions · choose what to add",
    suggestionsReady: (count: number) => `${count} suggestions found. None have been added to the route.`,
    selectedRouteStops: "Added to this route",
    addToRoute: "Add to route",
    addedToRoute: "Added",
    stopAdded: "Stop added to the route and map.",
    toilet: "Public toilet",
    restDistance: "About", fromRoute: "from the original route", restDisclaimer: "Facility and restroom data comes from local datasets; verify availability, seating, air conditioning and opening status onsite.",
    removeRest: "Remove rest stop", mapOrigin: "Choose origin on the map", mapDestination: "Choose destination on the map",
    home: "Home", map: "Map", profile: "Profile", steps: "steps", min: "min",
    mainNavAria: "Main navigation", profileAria: "Open profile", tripSettingsAria: "Trip settings",
    removeStop: "Remove stop", mapOriginAria: "Choose origin on the map", mapDestinationAria: "Choose destination on the map",
    searchTargetAria: "Apply search result to", restAria: "AI rest stop recommendations", mobileNavAria: "Mobile navigation",
    searchMin: "Enter at least 2 characters for a place name or address.",
    cannotSearch: "Unable to search places.", invalidSearch: "The place search service returned invalid data.",
    noPlaces: "No matching Taiwan place found. Try another keyword.",
    searchFailed: "An error occurred while searching places.",
    sameLocation: "Choose different origin and destination locations.",
    calculating: "Calculating walking route…", under20: "No resource suggestions are shown for walks under 20 minutes.",
    routeTooLarge: "AI rest stops support routes up to 200 km or 24 hours. The basic route is retained.",
    stopLimit: "The route has reached its stop limit, so no more AI rest stops can be added.",
    findingRest: "Finding useful stops along the route…", noRest: "No suitable resource was found nearby. The original route is retained.",
    addingRest: "Adding rest stops and recalculating route…",
    restAdded: "rest stop(s) added along the route", restUnavailable: "AI rest-stop recommendations are temporarily unavailable. The basic route is still usable.",
    routeErrorPrefix: "The basic route was calculated, but AI rest stops could not be completed:",
    routeFailed: "An error occurred while calculating the walking route.",
    restRemoved: "Rest stop removed. Recalculate to prevent this location from being recommended again.",
    routeInvalid: "The route service returned invalid data.",
    restInvalid: "The AI rest-stop service returned invalid data.",
    shadeDataUnavailable: "Shade data is unavailable; showing the fastest route.",
    shadeNoAlternatives: "No alternate route was found within the 15% detour limit; showing the fastest route.",
    shadeNoSun: "There is no sunlight at the selected time; showing the fastest route.",
    shadeCoverage: (percent: number) => `Estimated shade coverage: ${percent}%`,
    cannotRoute: "Unable to calculate walking route.", cannotRest: "Unable to recommend rest stops.",
  },
  zh: {
    openMenu: "開啟選單", plan: "規劃", explore: "探索", myTrips: "我的行程",
    planWalk: "規劃步行", where: "我們要去哪裡？", tripSettings: "行程設定",
    weatherLabel: "未來 36 小時天氣預報", weatherLoading: "正在載入天氣預報…",
    weatherUnavailable: "目前無法取得天氣預報。",
    weatherEmpty: "目前沒有可顯示的預報時段。",
    weatherDemo: "模擬資料 · 非即時",
    weatherCurrentSource: "即時天氣",
    weatherForecastSource: "天氣預報 · 氣象署",
    feelsLike: "體感",
    humidity: "濕度",
    wind: "風速",
    cityName: "臺南市", rainChance: "降雨機率", low: "低溫", high: "高溫",
    routePreferences: "路線偏好", cooler: "涼適路線", shade: "最多多走 15%",
    recommended: "推薦", fastest: "最快路線", short: "最短時間", starting: "起點", destination: "目的地",
    stop: "停留點", addStop: "新增停留點", leave: "現在出發",
    walkingRoute: "步行路線", ready: "準備規劃", routeNote: "路線使用步行交通網路；Google Maps 可能會重新規劃，因此不一定保留遮蔭偏好。",
    distance: "距離", estimated: "預估步行時間", directions: "逐步導航",
    recalculate: "重新計算路線", findRoute: "尋找步行路線", googleNav: "在 Google Maps 開始導航",
    searchPlace: "搜尋台灣地址或地點", searchDestination: "目的地", searchOrigin: "起點",
    searchPlaceholder: "例如：台南安平古堡", searchAria: "搜尋地點", setAs: "設為",
    searchSending: "搜尋文字會傳送至 OpenStreetMap；請勿輸入私人地址。",
    nominatimPolicy: "Nominatim 使用政策", searching: "正在搜尋台灣地點…",
    aiRest: "AI 休息與補水建議", aiRestHint: "步行 20 分鐘以上推薦",
    demoDataLabel: "示範使用者 · 模擬資料、不會儲存",
    demoWalkerStatus: (minutes: number, waterIntake: number) =>
      `中等步行強度 · ${minutes} 分鐘前喝水 · 本次步行已喝 ${waterIntake} 毫升`,
    weatherContext: (
      description: string,
      temperature: number | null,
      feelsLike: number | null,
      humidity: number | null,
      wind: number | null,
      high: number | null,
      rain: number | null,
    ) =>
      `目前天氣：${description}${temperature === null ? "" : ` · ${temperature}°C`}${feelsLike === null ? "" : ` · 體感 ${feelsLike}°C`}${humidity === null ? "" : ` · 濕度 ${humidity}%`}${wind === null ? "" : ` · 風速 ${wind} 公里/小時`}${high === null ? "" : ` · 預報高溫 ${high}°C`}${rain === null ? "" : ` · 降雨機率 ${rain}%`}`,
    refillPoint: "已確認飲水機，可補水",
    buyWater: "可購買飲水；未確認可裝水",
    waterRefillFound: "路線地圖已標示已確認的補水點。",
    waterRefillSuggested: "找到已確認補水點；加入後才會納入路線。",
    waterRefillMissing: "此路線附近沒有已確認的飲水機；沿線便利商店僅作購買飲水選項。",
    suggestedStops: "AI 建議 · 選擇要加入的地點",
    suggestionsReady: (count: number) => `找到 ${count} 個建議地點；尚未加入路線。`,
    selectedRouteStops: "已加入路線",
    addToRoute: "加入路線",
    addedToRoute: "已加入",
    stopAdded: "停靠點已加入路線與地圖。",
    toilet: "公廁",
    restDistance: "距原路線約", fromRoute: "", restDisclaimer: "設施與公廁資訊來自本機資料集；可用狀態、座位、空調與營業狀況請現場確認。",
    removeRest: "移除休息點", mapOrigin: "在地圖選擇起點", mapDestination: "在地圖選擇目的地",
    home: "首頁", map: "地圖", profile: "個人資料", steps: "步驟", min: "分鐘",
    mainNavAria: "主要導覽", profileAria: "個人資料", tripSettingsAria: "行程設定",
    removeStop: "移除停留點", mapOriginAria: "在地圖選擇起點", mapDestinationAria: "在地圖選擇目的地",
    searchTargetAria: "套用搜尋結果至", restAria: "AI 休息點推薦", mobileNavAria: "手機導覽",
    searchMin: "請輸入至少 2 個字元的地點名稱或地址。",
    cannotSearch: "無法搜尋地點。", invalidSearch: "地點搜尋服務回傳的資料格式無效。",
    noPlaces: "找不到符合的台灣地點，請換個關鍵字再試。",
    searchFailed: "搜尋地點時發生錯誤。",
    sameLocation: "請選擇不同的起點和目的地。",
    calculating: "正在計算步行路線…", under20: "步行未達 20 分鐘時，不顯示資源建議。",
    routeTooLarge: "AI 休息點目前僅支援 200 公里或 24 小時內的路線，已保留基本路線。",
    stopLimit: "目前路線已達停留點上限，無法再加入 AI 休息點。",
    findingRest: "正在尋找沿線補給與休息資源…", noRest: "附近找不到合適的資源，已保留原路線。",
    addingRest: "正在加入休息點並重新規劃路線…",
    restAdded: "個沿線休息點", restUnavailable: "AI 休息點推薦暫時無法使用，基本路線仍可使用。",
    routeErrorPrefix: "基本路線已計算，但無法完成 AI 休息點推薦：",
    routeFailed: "計算步行路線時發生錯誤。",
    restRemoved: "已移除休息點；重新計算路線後，AI 不會再次推薦此地點。",
    routeInvalid: "路線服務回傳的資料格式無效。",
    restInvalid: "AI 休息點服務回傳的資料格式無效。",
    shadeDataUnavailable: "目前無法取得遮蔭資料，已改用最快路線。",
    shadeNoAlternatives: "找不到繞路在 15% 內的替代路線，已使用最快路線。",
    shadeNoSun: "所選時間沒有日照，已使用最快路線。",
    shadeCoverage: (percent: number) => `估計路線約 ${percent}% 受陰影覆蓋`,
    cannotRoute: "無法計算步行路線。", cannotRest: "無法推薦中途休息點。",
  },
} as const;

const routePlaces: LocalizedRouteLocation[] = [
  { id: "tainan-station", name: "Tainan Station", nameZh: "台南火車站", nameEn: "Tainan Station", latitude: 22.9975, longitude: 120.2123 },
  { id: "chihkan-tower", name: "Chihkan Tower", nameZh: "赤崁樓", nameEn: "Chihkan Tower", latitude: 22.9975, longitude: 120.2028 },
  { id: "tainan-art-museum", name: "Tainan Art Museum", nameZh: "臺南市美術館", nameEn: "Tainan Art Museum", latitude: 22.9909, longitude: 120.2043 },
  { id: "lin-department-store", name: "Lin Department Store", nameZh: "林百貨", nameEn: "Lin Department Store", latitude: 22.9933, longitude: 120.2023 },
  { id: "hayashi-department-store", name: "Hayashi Department Store", nameZh: "林百貨後壁店", nameEn: "Hayashi Department Store", latitude: 22.99259, longitude: 120.20507 },
];

function formatDistance(distanceMeters: number): string {
  return distanceMeters >= 1000
    ? `${(distanceMeters / 1000).toFixed(1)} km`
    : `${Math.round(distanceMeters)} m`;
}

function getLocalizedPlaceName(place: LocalizedRouteLocation, language: Language): string {
  return language === "zh" ? place.nameZh : place.nameEn;
}

function getLocalizedWeatherDescription(description: string, language: Language): string {
  if (language === "zh") return description;

  const translations: Record<string, string> = {
    "晴天": "Sunny",
    "多雲時晴": "Cloudy to sunny",
    "晴時多雲": "Sunny to cloudy",
    "多雲": "Cloudy",
    "多雲時陰": "Cloudy to overcast",
    "陰時多雲": "Overcast to cloudy",
    "陰天": "Overcast",
    "多雲短暫雨": "Cloudy with brief rain",
    "短暫雨": "Brief rain",
    "短暫陣雨": "Brief showers",
    "午後短暫雷陣雨": "Afternoon thunderstorms",
    "多雲午後短暫雷陣雨": "Cloudy with afternoon thunderstorms",
    "有霧": "Fog",
    "毛毛雨": "Drizzle",
    "凍雨": "Freezing rain",
    "大雨": "Heavy rain",
    "降雪": "Snowfall",
    "陣雪": "Snow showers",
    "雷雨": "Thunderstorm",
    "雷雨伴隨冰雹": "Thunderstorm with hail",
    "天氣狀況不明": "Unknown conditions",
  };
  return translations[description] ?? description;
}

function getWeatherTimestamp(value: string): number {
  const normalized = value.includes("T") || value.endsWith("Z")
    ? value
    : `${value.replace(" ", "T")}+08:00`;
  return new Date(normalized).getTime();
}

function getCurrentWeatherContext(
  forecast: WeatherForecast | null,
): RestStopRecommendationContext["currentWeather"] {
  if (!forecast) return null;

  const now = Date.now();
  const currentPeriod = forecast.periods.find((period) => {
    const start = getWeatherTimestamp(period.startTime);
    const end = getWeatherTimestamp(period.endTime);
    return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
  });
  const period = currentPeriod
    ?? forecast.periods.find((candidate) => getWeatherTimestamp(candidate.startTime) > now)
    ?? forecast.periods[0];
  if (!period) return null;

  return {
    source: forecast.current?.source ?? forecast.source,
    description: forecast.current?.description ?? period.description,
    observedAt: forecast.current?.observedAt ?? null,
    currentTemperatureC: forecast.current?.temperature ?? null,
    apparentTemperatureC: forecast.current?.apparentTemperature ?? null,
    relativeHumidityPercent: forecast.current?.relativeHumidity ?? null,
    precipitationMm: forecast.current?.precipitationMm ?? null,
    windSpeedKph: forecast.current?.windSpeedKph ?? null,
    startTime: period.startTime,
    endTime: period.endTime,
    minTemperature: period.minTemperature,
    maxTemperature: period.maxTemperature,
    precipitationProbability: period.precipitationProbability,
  };
}

function formatForecastTime(value: string, language: Language): string {
  const normalized = value.includes("T") || value.endsWith("Z")
    ? value
    : `${value.replace(" ", "T")}+08:00`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat(language === "zh" ? "zh-TW" : "en-US", {
    timeZone: "Asia/Taipei",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: language === "en",
  }).format(date);
}

function formatDuration(durationSeconds: number, language: Language): string {
  return `${Math.max(1, Math.round(durationSeconds / 60))}${language === "zh" ? " 分鐘" : " min"}`;
}

function getGoogleMapsDirectionsUrl(waypoints: RouteLocation[]): string {
  const [origin, ...remaining] = waypoints;
  const destination = remaining.pop();
  if (!origin || !destination) return "https://www.google.com/maps";

  const params = new URLSearchParams({
    api: "1",
    origin: `${origin.latitude},${origin.longitude}`,
    destination: `${destination.latitude},${destination.longitude}`,
    travelmode: "walking",
  });
  if (remaining.length > 0) {
    params.set(
      "waypoints",
      remaining.map((place) => `${place.latitude},${place.longitude}`).join("|"),
    );
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function orderStopsAlongRoute(
  coordinates: RouteCoordinate[] | null,
  stops: RouteLocation[],
): RouteLocation[] {
  if (!coordinates || coordinates.length < 2) return stops;
  return [...stops].sort((first, second) => {
    const firstPosition = getClosestRoutePosition(
      [first.longitude, first.latitude],
      coordinates,
    ).alongRouteMeters;
    const secondPosition = getClosestRoutePosition(
      [second.longitude, second.latitude],
      coordinates,
    ).alongRouteMeters;
    return firstPosition - secondPosition;
  });
}

async function requestWalkingRoute(
  locations: RouteLocation[],
  preference: RoutePreference,
): Promise<WalkingRouteResult> {
  const response = await fetch("/api/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      locations: locations.map((place) => ({
        lat: place.latitude,
        lon: place.longitude,
      })),
      preference,
    }),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error(getRouteApiError(payload) ?? "無法計算步行路線。");
  }
  if (!isWalkingRouteResult(payload)) {
    throw new Error("路線服務回傳的資料格式無效。");
  }
  return payload;
}

function isShadeScoreResponse(
  value: unknown,
): value is { coverages: number[]; hasSunlight: boolean } {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.coverages)
    && candidate.coverages.every((coverage) =>
      typeof coverage === "number"
      && Number.isFinite(coverage)
      && coverage >= 0
      && coverage <= 1)
    && typeof candidate.hasSunlight === "boolean";
}

async function requestPreferredWalkingRoute(
  locations: RouteLocation[],
  preference: RoutePreference,
  departureTime: string,
  messages: {
    shadeDataUnavailable: string;
    shadeNoAlternatives: string;
    shadeNoSun: string;
  },
): Promise<{ route: WalkingRouteResult; message: string }> {
  const baseRoute = await requestWalkingRoute(locations, preference);
  if (preference === "fastest") return { route: baseRoute, message: "" };

  const candidates = [baseRoute, ...(baseRoute.alternatives ?? [])];
  let response: Response;
  try {
    response = await fetch("/api/shadows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routes: candidates.map((candidate) => candidate.coordinates),
        departureTime,
      }),
    });
    const payload: unknown = await response.json();
    if (!response.ok || !isShadeScoreResponse(payload)
      || payload.coverages.length !== candidates.length) {
      throw new Error("Shade coverage request returned invalid data.");
    }
    if (!payload.hasSunlight) {
      return {
        route: baseRoute,
        message: messages.shadeNoSun,
      };
    }

    const shortestDistance = Math.min(...candidates.map((candidate) => candidate.distanceMeters));
    const maxDistance = shortestDistance * 1.15;
    let selectedIndex = -1;
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      if (!candidate || candidate.distanceMeters > maxDistance) continue;
      const current = selectedIndex < 0 ? undefined : candidates[selectedIndex];
      const currentCoverage = selectedIndex < 0 ? -1 : payload.coverages[selectedIndex] ?? -1;
      const candidateCoverage = payload.coverages[index] ?? -1;
      if (
        !current
        || candidateCoverage > currentCoverage
        || (candidateCoverage === currentCoverage
          && candidate.distanceMeters < current.distanceMeters)
      ) {
        selectedIndex = index;
      }
    }

    const selectedRoute = candidates[selectedIndex] ?? baseRoute;
    return {
      route: { ...selectedRoute, shadeCoverage: payload.coverages[selectedIndex] ?? 0 },
      message: candidates.length === 1 ? messages.shadeNoAlternatives : "",
    };
  } catch {
    return { route: baseRoute, message: messages.shadeDataUnavailable };
  }
}

async function requestRestStopRecommendations(
  route: WalkingRouteResult,
  locations: RouteLocation[],
  maxStops: number,
  excludedStopIds: string[],
  context: RestStopRecommendationContext,
): Promise<RestStopRecommendation[]> {
  const response = await fetch("/api/rest-stops", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      coordinates: route.coordinates,
      distanceMeters: route.distanceMeters,
      durationSeconds: route.durationSeconds,
      locations,
      maxStops,
      excludedStopIds,
      context,
    }),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error(getRouteApiError(payload) ?? "無法推薦中途休息點。");
  }
  if (
    !isRestStopRecommendationResult(payload)
    || payload.stops.length > maxStops
  ) {
    throw new Error("AI 休息點服務回傳的資料格式無效。");
  }
  return payload.stops;
}

function isPlaceSearchResponse(value: unknown): value is { places: PlaceSearchResult[] } {
  if (typeof value !== "object" || value === null) return false;
  const places = (value as Record<string, unknown>).places;
  if (!Array.isArray(places)) return false;

  return places.every((place) => {
    if (typeof place !== "object" || place === null) return false;
    const candidate = place as Record<string, unknown>;
    return typeof candidate.id === "string"
      && typeof candidate.name === "string"
      && candidate.name.length > 0
      && typeof candidate.displayName === "string"
      && candidate.displayName.length > 0
      && typeof candidate.latitude === "number"
      && Number.isFinite(candidate.latitude)
      && candidate.latitude >= -90
      && candidate.latitude <= 90
      && typeof candidate.longitude === "number"
      && Number.isFinite(candidate.longitude)
      && candidate.longitude >= -180
      && candidate.longitude <= 180;
  });
}

export default function Home() {
  const language = useSyncExternalStore(
    subscribeToLanguage,
    getStoredLanguage,
    getServerLanguage,
  );
  const [mapView, setMapView] = useState<MapViewMode>("facilities");
  const [routePreference, setRoutePreference] = useState<RoutePreference>("shade");
  const [originId, setOriginId] = useState("tainan-station");
  const [destinationId, setDestinationId] = useState("hayashi-department-store");
  const [stops, setStops] = useState(["Chihkan Tower"]);
  const [customPlaces, setCustomPlaces] = useState<RouteLocation[]>([]);
  const [focusedLocation, setFocusedLocation] = useState<RouteLocation | null>(null);
  const [mapPickTarget, setMapPickTarget] = useState<MapPickTarget | null>(null);
  const [searchTarget, setSearchTarget] = useState<MapPickTarget>("destination");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [restStops, setRestStops] = useState<RestStopRecommendation[]>([]);
  const [excludedRestStopIds, setExcludedRestStopIds] = useState<string[]>([]);
  const [route, setRoute] = useState<WalkingRouteResult | null>(null);
  const [routeError, setRouteError] = useState("");
  const [routing, setRouting] = useState(false);
  const [routingStatus, setRoutingStatus] = useState("");
  const [restStopMessage, setRestStopMessage] = useState("");
  const [routePreferenceMessage, setRoutePreferenceMessage] = useState("");
  const t = translations[language];
  const [weatherForecast, setWeatherForecast] = useState<WeatherForecast | null>(null);
  const currentWeatherContext = getCurrentWeatherContext(weatherForecast);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherError, setWeatherError] = useState("");
  const [restStopSuggestions, setRestStopSuggestions] = useState<RestStopRecommendation[]>([]);

  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-TW" : "en";
  }, [language]);

  useEffect(() => {
    let cancelled = false;

    const loadWeatherForecast = async () => {
      try {
        const response = await fetch("/api/weather");
        const payload: unknown = await response.json();
        if (!response.ok) {
          const errorCode = typeof payload === "object" && payload !== null
            ? (payload as Record<string, unknown>).error
            : null;
          throw new Error(typeof errorCode === "string" ? errorCode : "weather_unavailable");
        }
        if (!isWeatherForecast(payload)) throw new Error("weather_invalid_response");
        if (!cancelled) {
          setWeatherForecast(payload);
        }
      } catch (error) {
        if (!cancelled) {
          setWeatherError(error instanceof Error ? error.message : "weather_unavailable");
        }
      } finally {
        if (!cancelled) setWeatherLoading(false);
      }
    };

    void loadWeatherForecast();
    return () => {
      cancelled = true;
    };
  }, []);

  const changeLanguage = (nextLanguage: Language) => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
    window.dispatchEvent(new Event("cooler-language-change"));
    document.documentElement.lang = nextLanguage === "zh" ? "zh-TW" : "en";
  };

  const availablePlaces: RouteLocation[] = [
    ...routePlaces.map((place) => ({
      ...place,
      name: getLocalizedPlaceName(place, language),
    })),
    ...customPlaces,
  ];
  const origin = availablePlaces.find((place) => place.id === originId);
  const destination = availablePlaces.find((place) => place.id === destinationId);
  const selectedStops = stops.flatMap((name) => {
    const place = routePlaces.find((candidate) => candidate.name === name);
    return place ? [place] : [];
  });
  const orderedStops = orderStopsAlongRoute(
    route?.coordinates ?? null,
    [...selectedStops, ...restStops],
  );
  const waypoints = origin && destination ? [origin, ...orderedStops, destination] : [];

  const clearRoute = () => {
    setRoute(null);
    setRouteError("");
    setRoutePreferenceMessage("");
    setRestStops([]);
    setRestStopSuggestions([]);
    setExcludedRestStopIds([]);
    setRestStopMessage("");
  };

  const searchForPlaces = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query.length < 2) {
      setSearchError(t.searchMin);
      setSearchResults([]);
      return;
    }

    setSearchingPlaces(true);
    setSearchError("");
    setSearchResults([]);
    try {
      const response = await fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, language }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(getRouteApiError(payload) ?? t.cannotSearch);
      }
      if (!isPlaceSearchResponse(payload)) {
        throw new Error(t.invalidSearch);
      }
      if (payload.places.length === 0) {
        setSearchError(t.noPlaces);
        return;
      }
      setSearchResults(payload.places);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : t.searchFailed);
    } finally {
      setSearchingPlaces(false);
    }
  };

  const selectSearchResult = (place: PlaceSearchResult) => {
    setCustomPlaces((current) => current.some((item) => item.id === place.id)
      ? current.map((item) => item.id === place.id ? place : item)
      : [...current, place]);
    if (searchTarget === "origin") {
      setOriginId(place.id);
    } else {
      setDestinationId(place.id);
    }
    setFocusedLocation(place);
    setMapPickTarget(null);
    clearRoute();
  };

  const selectMapLocation = (
    target: MapPickTarget,
    longitude: number,
    latitude: number,
  ) => {
    const place: RouteLocation = {
      id: `map-pin-${crypto.randomUUID()}`,
      name: language === "zh"
        ? `地圖標記 ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
        : `Map pin ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
      latitude,
      longitude,
    };
    setCustomPlaces((current) => [...current, place]);
    if (target === "origin") {
      setOriginId(place.id);
    } else {
      setDestinationId(place.id);
    }
    setFocusedLocation(place);
    setMapPickTarget(null);
    clearRoute();
  };

  const addStop = () => {
    if (selectedStops.length + restStops.length >= MAX_ROUTE_LOCATIONS - 2) return;
    const next = routePlaces.find((place) =>
      place.id !== originId
      && place.id !== destinationId
      && !stops.includes(place.name),
    );
    if (next) {
      setStops((current) => [...current, next.name]);
      clearRoute();
    }
  };

  const calculateRoute = async () => {
    if (!origin || !destination || origin.id === destination.id) {
      setRouteError(t.sameLocation);
      return;
    }

    setRouting(true);
    setRoutingStatus(t.calculating);
    setRoute(null);
    setRestStopSuggestions([]);
    setRouteError("");
    setRestStopMessage("");
    setRoutePreferenceMessage("");
    setMapView("facilities");
    let hasCalculatedBaseRoute = false;
    try {
      const departureTime = new Date().toISOString();
      const initialResult = await requestPreferredWalkingRoute(
        waypoints,
        routePreference,
        departureTime,
        t,
      );
      const initialRoute = initialResult.route;
      setRoute(initialRoute);
      setRoutePreferenceMessage(initialResult.message);
      hasCalculatedBaseRoute = true;

      if (initialRoute.durationSeconds < MIN_REST_STOP_DURATION_SECONDS) {
        setRestStopMessage(t.under20);
        return;
      }
      if (
        initialRoute.distanceMeters > MAX_REST_STOP_ROUTE_DISTANCE_METERS
        || initialRoute.durationSeconds > MAX_REST_STOP_ROUTE_DURATION_SECONDS
      ) {
        setRestStopMessage(t.routeTooLarge);
        return;
      }
      const maxRestStops = Math.min(
        MAX_AI_REST_STOPS - restStops.length,
        MAX_ROUTE_LOCATIONS - waypoints.length,
      );
      if (maxRestStops === 0) {
        setRestStopMessage(t.stopLimit);
        return;
      }

      setRoutingStatus(t.findingRest);
      const recommendations = await requestRestStopRecommendations(
        initialRoute,
        waypoints,
        maxRestStops,
        excludedRestStopIds,
        {
          language,
          currentWeather: currentWeatherContext,
          demoWalker: DEMO_WALKER_STATUS,
        },
      );
      if (recommendations.length === 0) {
        setRestStopMessage(t.noRest);
        return;
      }

      setRestStopSuggestions(recommendations);
      setRestStopMessage(t.suggestionsReady(recommendations.length));
    } catch (error) {
      const message = error instanceof Error ? error.message : t.routeFailed;
      if (hasCalculatedBaseRoute) {
        setRestStopMessage(t.restUnavailable);
      }
      setRouteError(
        hasCalculatedBaseRoute
          ? `${t.routeErrorPrefix}${message}`
          : message,
      );
    } finally {
      setRouting(false);
      setRoutingStatus("");
    }
  };

  const addRecommendedStop = async (stop: RestStopRecommendation) => {
    if (
      !origin
      || !destination
      || !route
      || restStops.some((selected) => selected.id === stop.id)
    ) return;
    if (selectedStops.length + restStops.length >= MAX_ROUTE_LOCATIONS - 2) {
      setRestStopMessage(t.stopLimit);
      return;
    }

    const nextRestStops = [...restStops, stop];
    const nextStops = orderStopsAlongRoute(
      route.coordinates,
      [...selectedStops, ...nextRestStops],
    );
    setRouting(true);
    setRoutingStatus(t.addingRest);
    setRouteError("");
    try {
      const result = await requestPreferredWalkingRoute(
        [origin, ...nextStops, destination],
        routePreference,
        new Date().toISOString(),
        t,
      );
      setRestStops(nextRestStops);
      setRoute(result.route);
      setRoutePreferenceMessage(result.message);
      setRestStopMessage(t.stopAdded);
    } catch (error) {
      setRouteError(error instanceof Error ? error.message : t.routeFailed);
    } finally {
      setRouting(false);
      setRoutingStatus("");
    }
  };

  const removeRestStop = async (id: string) => {
    if (!origin || !destination) return;
    const nextRestStops = restStops.filter((stop) => stop.id !== id);
    const nextStops = orderStopsAlongRoute(
      route?.coordinates ?? null,
      [...selectedStops, ...nextRestStops],
    );
    setRouting(true);
    setRoutingStatus(t.calculating);
    setRouteError("");
    try {
      const result = await requestPreferredWalkingRoute(
        [origin, ...nextStops, destination],
        routePreference,
        new Date().toISOString(),
        t,
      );
      setRestStops(nextRestStops);
      setExcludedRestStopIds((current) => current.includes(id) ? current : [...current, id]);
      setRoute(result.route);
      setRoutePreferenceMessage(result.message);
      setRestStopMessage(t.restRemoved);
    } catch (error) {
      setRouteError(error instanceof Error ? error.message : t.routeFailed);
    } finally {
      setRouting(false);
      setRoutingStatus("");
    }
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="mobile-menu" aria-label={t.openMenu}><Menu size={22} /></button>
        <a className="brand" href="#" aria-label="Cooler Way to Move home">
          <span className="brand-mark"><Sun size={23} strokeWidth={2.4} /></span>
          <span className="brand-name">
            <strong>Cooler Way</strong>
            <small>to Move &amp; Fun</small>
          </span>
        </a>

        <nav className="main-nav" aria-label={t.mainNavAria}>
          <a className="nav-active" href="#">{t.plan}</a>
          <a href="#">{t.explore}</a>
          <a href="#">{t.myTrips}</a>
        </nav>

        <div className="header-actions">
          <button
            className="language-button"
            type="button"
            aria-label={language === "en" ? "Switch to Traditional Chinese" : "切換至英文"}
            title={language === "en" ? "Switch to Traditional Chinese" : "Switch to English"}
            onClick={() => changeLanguage(language === "en" ? "zh" : "en")}
          >
            <Languages size={18} />
            <span>{language === "en" ? "中文" : "EN"}</span>
          </button>
          <button className="profile-button" aria-label={t.profileAria}><CircleUserRound size={23} /></button>
        </div>
      </header>

      <section className="workspace">
        <aside className="planning-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">{t.planWalk}</p>
              <h1>{t.where}</h1>
            </div>
            <button className="icon-button" aria-label={t.tripSettingsAria}><Settings2 size={18} /></button>
          </div>

          <div className="weather-card" aria-label={t.weatherLabel}>
            <div className="weather-header">
              <span className="weather-location"><MapPin size={13} /> {t.cityName}</span>
              {weatherLoading && <span className="weather-status">{t.weatherLoading}</span>}
              {weatherForecast?.source === "demo" && (
                <span className="weather-status">{t.weatherDemo}</span>
              )}
              {weatherForecast?.source === "cwa" && (
                <span className="weather-status">{t.weatherForecastSource}</span>
              )}
              {weatherForecast?.current?.source === "open-meteo" && (
                <span className="weather-status">
                  {t.weatherCurrentSource} · {formatForecastTime(weatherForecast.current.observedAt, language)} ·{" "}
                  <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
                    Open-Meteo
                  </a>
                </span>
              )}
              {weatherError && (
                <span className="weather-status weather-error" role="status">
                  {t.weatherUnavailable}
                </span>
              )}
            </div>
            {weatherForecast?.current && (
              <div className="weather-current">
                <span className="weather-current-main">
                  <CloudSun size={18} />
                  <strong>
                    {weatherForecast.current.temperature === null
                      ? "–"
                      : `${Math.round(weatherForecast.current.temperature)}°`}
                  </strong>
                  <span>
                    {getLocalizedWeatherDescription(weatherForecast.current.description, language)}
                  </span>
                </span>
                <span className="weather-current-details">
                  {weatherForecast.current.apparentTemperature !== null
                    && `${t.feelsLike} ${Math.round(weatherForecast.current.apparentTemperature)}°`}
                  {weatherForecast.current.relativeHumidity !== null
                    && ` · ${t.humidity} ${Math.round(weatherForecast.current.relativeHumidity)}%`}
                  {weatherForecast.current.windSpeedKph !== null
                    && ` · ${t.wind} ${Math.round(weatherForecast.current.windSpeedKph)} km/h`}
                </span>
              </div>
            )}
            {weatherForecast && (
              <ol className="weather-forecast-list">
                {weatherForecast.periods.map((period, index) => (
                  <li key={`${period.startTime}-${index}`}>
                    <span className="weather-period-time">
                      {formatForecastTime(period.startTime, language)}
                    </span>
                    <span className="weather-period-description">
                      <CloudSun size={16} />
                      {getLocalizedWeatherDescription(period.description, language)}
                    </span>
                    <span className="weather-period-temperatures">
                      {period.maxTemperature !== null && (
                        <span>{t.high} {period.maxTemperature}°</span>
                      )}
                      {period.minTemperature !== null && (
                        <span>{t.low} {period.minTemperature}°</span>
                      )}
                    </span>
                    {period.precipitationProbability !== null && (
                      <span className="weather-period-rain">
                        <Droplets size={13} /> {t.rainChance} {period.precipitationProbability}%
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {!weatherLoading && !weatherError && !weatherForecast && (
              <span className="weather-status">{t.weatherEmpty}</span>
            )}
          </div>

          <div className="route-presets" aria-label={t.routePreferences}>
            <button
              className={`route-preset${routePreference === "shade" ? " active" : ""}`}
              type="button"
              aria-pressed={routePreference === "shade"}
              onClick={() => {
                setRoutePreference("shade");
                clearRoute();
              }}
            >
              <span className="preset-icon shade"><Sun size={16} /></span>
              <span className="route-preset-copy">
                <span className="route-preset-title">
                  <strong>{t.cooler}</strong>
                  <small className="route-recommended">{t.recommended}</small>
                </span>
                <small>{t.shade}</small>
              </span>
            </button>
            <button
              className={`route-preset${routePreference === "fastest" ? " active" : ""}`}
              type="button"
              aria-pressed={routePreference === "fastest"}
              onClick={() => {
                setRoutePreference("fastest");
                clearRoute();
              }}
            >
              <span className="preset-icon fast"><Navigation size={16} /></span>
              <span className="route-preset-copy">
                <span className="route-preset-title"><strong>{t.fastest}</strong></span>
                <small>{t.short}</small>
              </span>
            </button>
          </div>

          <div className="route-form">
            <div className="location-row">
              <span className="route-dot start-dot" />
              <div className="location-field">
                <label>{t.starting}</label>
                <div>
                  <MapPin size={16} />
                  <select
                    value={originId}
                    onChange={(event) => {
                      setOriginId(event.target.value);
                      setMapPickTarget(null);
                      setFocusedLocation(
                        availablePlaces.find((place) => place.id === event.target.value) ?? null,
                      );
                      setStops((current) =>
                        current.filter((name) =>
                          routePlaces.find((place) => place.name === name)?.id !== event.target.value,
                        ),
                      );
                      clearRoute();
                    }}
                    aria-label={t.starting}
                  >
                    {availablePlaces.map((place) => (
                      <option key={place.id} value={place.id} disabled={place.id === destinationId}>
                        {place.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                className="map-pick-button"
                aria-label={t.mapOriginAria}
                onClick={() => {
                  setMapView("facilities");
                  setMapPickTarget("origin");
                }}
              >
                <MapPin size={16} />
              </button>
            </div>

            {stops.map((stop, index) => (
              <div className="location-row stop-row" key={stop}>
                <span className="route-dot stop-dot">{index + 1}</span>
                <div className="location-field">
                  <label>{t.stop} {index + 1}</label>
                  <div>
                    <MapPin size={16} />
                    <select
                      value={stop}
                      onChange={(event) => {
                        setStops((current) =>
                          current.map((item, itemIndex) => itemIndex === index ? event.target.value : item),
                        );
                        clearRoute();
                      }}
                      aria-label={`${t.stop} ${index + 1}`}
                    >
                      {routePlaces
                        .filter((place) => place.id !== originId && place.id !== destinationId)
                        .map((place) => (
                          <option key={place.id} value={place.name}>
                            {getLocalizedPlaceName(place, language)}
                          </option>
                        ))}
                    </select>
                  </div>
                  <button
                    className="remove-stop"
                    aria-label={`${t.removeStop} ${stop}`}
                    onClick={() => {
                      setStops((current) => current.filter((_, itemIndex) => itemIndex !== index));
                      clearRoute();
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}

            <div className="location-row">
              <span className="route-dot end-dot" />
              <div className="location-field">
                <label>{t.destination}</label>
                <div>
                  <MapPin size={16} />
                  <select
                    value={destinationId}
                    onChange={(event) => {
                      setDestinationId(event.target.value);
                      setMapPickTarget(null);
                      setFocusedLocation(
                        availablePlaces.find((place) => place.id === event.target.value) ?? null,
                      );
                      setStops((current) =>
                        current.filter((name) =>
                          routePlaces.find((place) => place.name === name)?.id !== event.target.value,
                        ),
                      );
                      clearRoute();
                    }}
                    aria-label={t.destination}
                  >
                    {availablePlaces.map((place) => (
                      <option key={place.id} value={place.id} disabled={place.id === originId}>
                        {place.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                className="map-pick-button"
                aria-label={t.mapDestinationAria}
                onClick={() => {
                  setMapView("facilities");
                  setMapPickTarget("destination");
                }}
              >
                <MapPin size={16} />
              </button>
            </div>

            <form className="place-search" onSubmit={searchForPlaces}>
              <label htmlFor="place-search-query">{t.searchPlace}</label>
              <div className="place-search-controls">
                <select
                  aria-label={t.searchTargetAria}
                  value={searchTarget}
                  onChange={(event) =>
                    setSearchTarget(event.target.value === "origin" ? "origin" : "destination")
                  }
                >
                  <option value="destination">{t.searchDestination}</option>
                  <option value="origin">{t.searchOrigin}</option>
                </select>
                <input
                  id="place-search-query"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t.searchPlaceholder}
                  maxLength={200}
                />
                <button type="submit" aria-label={t.searchAria} disabled={searchingPlaces}>
                  <Search size={16} />
                </button>
              </div>
              <small className="place-search-attribution">
                {t.searchSending} ©{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                  OpenStreetMap
                </a>
                {" · "}
                <a
                  href="https://operations.osmfoundation.org/policies/nominatim/"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.nominatimPolicy}
                </a>
              </small>
              {searchingPlaces && <p className="place-search-status">{t.searching}</p>}
              {searchError && <p className="place-search-error" role="status">{searchError}</p>}
              {searchResults.length > 0 && (
                <ul className="place-search-results">
                  {searchResults.map((place) => (
                    <li key={place.id}>
                      <button type="button" onClick={() => selectSearchResult(place)}>
                        <strong>{place.name}</strong>
                        <small>{place.displayName}</small>
                        <span>{t.setAs}{searchTarget === "origin" ? t.searchOrigin : t.searchDestination}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </form>

            {selectedStops.length + restStops.length < MAX_ROUTE_LOCATIONS - 2 && (
              <button className="add-stop" onClick={addStop}><Plus size={16} /> {t.addStop}</button>
            )}
          </div>

          <div className="departure-row">
            <button><Clock3 size={16} /><span>{t.leave}</span><ChevronDown size={14} /></button>
          </div>

          <div className="route-section">
            <div className="section-title">
              <h2>{t.walkingRoute}</h2>
              <span>{route ? `${route.maneuvers.length} ${t.steps}` : t.ready}</span>
            </div>
            <p className="route-note">
              {t.routeNote}
            </p>

            {route && (
              <>
                <div className="route-summary">
                  <div>
                    <Navigation className="route-metric-icon" size={17} />
                    <span><strong>{formatDistance(route.distanceMeters)}</strong><small>{t.distance}</small></span>
                  </div>
                  <div>
                    <Clock3 className="route-metric-icon" size={17} />
                    <span><strong>{formatDuration(route.durationSeconds, language)}</strong><small>{t.estimated}</small></span>
                  </div>
                </div>
                {route.shadeCoverage !== undefined && (
                  <p className="route-note" role="status">
                    {t.shadeCoverage(Math.round(route.shadeCoverage * 100))}
                  </p>
                )}
                {routePreferenceMessage && (
                  <p className="route-note" role="status">{routePreferenceMessage}</p>
                )}
                <section className="rest-stop-panel" aria-label={t.restAria}>
                  <div className="rest-stop-heading">
                    <Sparkles size={15} />
                    <strong>{t.aiRest}</strong>
                    <span>{t.aiRestHint}</span>
                  </div>
                  <div className="demo-advice-context">
                    <span className="demo-data-badge">{t.demoDataLabel}</span>
                    <p>
                      {t.demoWalkerStatus(
                        DEMO_WALKER_STATUS.minutesSinceLastDrink,
                        DEMO_WALKER_STATUS.waterIntakeMl,
                      )}
                    </p>
                    <p>
                      {currentWeatherContext
                        ? t.weatherContext(
                          getLocalizedWeatherDescription(currentWeatherContext.description, language),
                        currentWeatherContext.currentTemperatureC,
                        currentWeatherContext.apparentTemperatureC,
                        currentWeatherContext.relativeHumidityPercent,
                        currentWeatherContext.windSpeedKph,
                          currentWeatherContext.maxTemperature,
                          currentWeatherContext.precipitationProbability,
                        )
                        : t.weatherUnavailable}
                    </p>
                    <p>
                      {restStops.some((stop) => stop.waterDispenser)
                        ? t.waterRefillFound
                      : restStopSuggestions.some((stop) => stop.waterDispenser)
                        ? t.waterRefillSuggested
                        : t.waterRefillMissing}
                    </p>
                  </div>
                  {restStopSuggestions.length > 0 && (
                    <>
                    <strong className="rest-stop-list-heading">{t.suggestedStops}</strong>
                    <ul className="rest-stop-suggestion-list">
                      {restStopSuggestions.map((stop) => {
                        const added = restStops.some((selected) => selected.id === stop.id);
                        const atStopLimit = selectedStops.length + restStops.length
                          >= MAX_ROUTE_LOCATIONS - 2;
                        return (
                          <li key={stop.id}>
                            <div className="rest-stop-details">
                              <strong>{stop.name}</strong>
                              <small>
                                {stop.source === "public-toilet" ? t.toilet : stop.facilityType}
                              </small>
                              {stop.address && <small>{stop.address}</small>}
                              <small>
                                {stop.amenities.length > 0 ? stop.amenities.join(" · ") : "涼適點"}
                                {stop.openingHours && ` · ${stop.openingHours}`}
                              </small>
                              {stop.waterDispenser && (
                                <span className="water-resource-badge refill">
                                  <Droplets size={12} /> {t.refillPoint}
                                </span>
                              )}
                              {!stop.waterDispenser && stop.source === "convenience-store" && (
                                <span className="water-resource-badge purchase">
                                  <Droplets size={12} /> {t.buyWater}
                                </span>
                              )}
                              <p>{stop.reason}</p>
                              <small>{t.restDistance} {formatDistance(stop.distanceFromRouteMeters)}{t.fromRoute}</small>
                            </div>
                            <button
                              type="button"
                              className="add-suggested-stop"
                              disabled={routing || added || atStopLimit}
                              aria-label={`${added ? t.addedToRoute : t.addToRoute} ${stop.name}`}
                              onClick={() => void addRecommendedStop(stop)}
                            >
                              <Plus size={14} />
                              {added ? t.addedToRoute : t.addToRoute}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    </>
                  )}
                  {restStops.length > 0 && (
                    <>
                    <strong className="rest-stop-list-heading">{t.selectedRouteStops}</strong>
                    <ul>
                      {restStops.map((stop) => (
                        <li key={stop.id}>
                          <div className="rest-stop-details">
                            <strong>{stop.name}</strong>
                            <small>
                              {stop.source === "public-toilet" ? t.toilet : stop.facilityType}
                            </small>
                            {stop.address && <small>{stop.address}</small>}
                            <small>
                              {stop.amenities.length > 0 ? stop.amenities.join(" · ") : "涼適點"}
                              {stop.openingHours && ` · ${stop.openingHours}`}
                            </small>
                            {stop.waterDispenser && (
                              <span className="water-resource-badge refill">
                                <Droplets size={12} /> {t.refillPoint}
                              </span>
                            )}
                            {!stop.waterDispenser && stop.source === "convenience-store" && (
                              <span className="water-resource-badge purchase">
                                <Droplets size={12} /> {t.buyWater}
                              </span>
                            )}
                            <p>{stop.reason}</p>
                            <small>{t.restDistance} {formatDistance(stop.distanceFromRouteMeters)}{t.fromRoute}</small>
                          </div>
                          <button
                            type="button"
                            className="remove-rest-stop"
                            aria-label={`${t.removeRest} ${stop.name}`}
                            disabled={routing}
                            onClick={() => void removeRestStop(stop.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    </>
                  )}
                  {restStopMessage && <p className="rest-stop-message">{restStopMessage}</p>}
                  <p className="rest-stop-disclaimer">
                    {t.restDisclaimer}
                  </p>
                </section>
                <div className="route-directions">
                  <strong>{t.directions}</strong>
                  <ol>
                    {route.maneuvers.map((maneuver, index) => (
                      <li key={`${index}-${maneuver.instruction}`}>
                        <span className="step-number">{index + 1}</span>
                        <span>
                          <span>{maneuver.instruction}</span>
                          <small>{formatDistance(maneuver.distanceMeters)}</small>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            )}

            {routeError && <p className="route-error" role="alert">{routeError}</p>}
          </div>

          <div className="route-actions">
            <button className="route-calculate-button" onClick={calculateRoute} disabled={routing}>
              <Navigation size={17} />
              {routing ? routingStatus : route ? t.recalculate : t.findRoute}
            </button>
            {route && (
              <a
                className="start-button"
                href={getGoogleMapsDirectionsUrl(waypoints)}
                target="_blank"
                rel="noreferrer"
              >
                <Navigation size={18} fill="currentColor" /> {t.googleNav}
              </a>
            )}
          </div>
        </aside>

        <MapView
          routeCoordinates={route?.coordinates ?? null}
          routeStops={restStops}
          origin={origin}
          destination={destination}
          focusedLocation={focusedLocation}
          mapPickTarget={mapPickTarget}
          onMapLocationPick={selectMapLocation}
          onCancelMapPick={() => setMapPickTarget(null)}
          mapView={mapView}
          onMapViewChange={setMapView}
          language={language}
        />
      </section>

      <nav className="mobile-bottom-nav" aria-label={t.mobileNavAria}>
        <button type="button" className="active"><House size={20} /><span>{t.home}</span></button>
        <button type="button"><MapPin size={20} /><span>{t.map}</span></button>
        <button type="button"><CircleUserRound size={20} /><span>{t.profile}</span></button>
      </nav>
    </main>
  );
}
