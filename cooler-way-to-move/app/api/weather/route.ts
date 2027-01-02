import { connection, NextResponse } from "next/server";
import type { CurrentWeather, WeatherForecast, WeatherForecastPeriod } from "@/lib/weather";

const CWA_FORECAST_URL = "https://opendata.cwa.gov.tw/api/v1/rest/datastore/F-C0032-001";
const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const CACHE_DURATION_MS = 15 * 60 * 1_000;
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1_000;
const TAINAN_TIME_ZONE = "Asia/Taipei";
const OPEN_METEO_WEATHER_CODES: Record<number, string> = {
  0: "晴天",
  1: "晴時多雲",
  2: "多雲時晴",
  3: "陰天",
  45: "有霧",
  48: "有霧",
  51: "毛毛雨",
  53: "毛毛雨",
  55: "毛毛雨",
  56: "凍雨",
  57: "凍雨",
  61: "短暫雨",
  63: "短暫雨",
  65: "大雨",
  66: "凍雨",
  67: "凍雨",
  71: "降雪",
  73: "降雪",
  75: "降雪",
  77: "降雪",
  80: "短暫陣雨",
  81: "短暫陣雨",
  82: "大雨",
  85: "陣雪",
  86: "陣雪",
  95: "雷雨",
  96: "雷雨伴隨冰雹",
  99: "雷雨伴隨冰雹",
};

type CwaTime = {
  startTime?: unknown;
  endTime?: unknown;
  parameter?: unknown;
  elementValue?: unknown;
};

type CwaWeatherElement = {
  elementName?: unknown;
  time?: unknown;
};

let cachedForecast: { expiresAt: number; forecast: WeatherForecast } | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getCwaValue(time: CwaTime): string | null {
  if (isRecord(time.parameter) && typeof time.parameter.parameterName === "string") {
    return time.parameter.parameterName;
  }
  if (Array.isArray(time.elementValue)) {
    const firstValue = time.elementValue[0];
    if (isRecord(firstValue) && typeof firstValue.value === "string") {
      return firstValue.value;
    }
  }
  return null;
}

function parseNumber(value: string | null): number | null {
  if (value === null || !value.trim() || value === "-" || value === "—") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseCwaForecast(value: unknown): WeatherForecast | null {
  if (!isRecord(value) || !isRecord(value.records) || !Array.isArray(value.records.location)) {
    return null;
  }

  const locations = value.records.location;
  const location = locations.find((item) =>
    isRecord(item) && (item.locationName === "臺南市" || item.locationName === "台南市"),
  );
  if (!isRecord(location) || !Array.isArray(location.weatherElement)) return null;

  const elements = new Map<string, CwaTime[]>();
  for (const rawElement of location.weatherElement) {
    if (!isRecord(rawElement)) continue;
    const element = rawElement as CwaWeatherElement;
    if (
      typeof element.elementName === "string"
      && Array.isArray(element.time)
      && element.time.every(isRecord)
    ) {
      elements.set(element.elementName, element.time as CwaTime[]);
    }
  }

  const weatherPeriods = elements.get("Wx") ?? [];
  const minimums = elements.get("MinT") ?? [];
  const maximums = elements.get("MaxT") ?? [];
  const precipitation = elements.get("PoP12h") ?? [];
  const periods: WeatherForecastPeriod[] = weatherPeriods.flatMap((time, index) => {
    if (typeof time.startTime !== "string" || typeof time.endTime !== "string") return [];
    const description = getCwaValue(time);
    if (!description) return [];

    return [{
      startTime: time.startTime,
      endTime: time.endTime,
      description,
      minTemperature: parseNumber(minimums[index] ? getCwaValue(minimums[index]) : null),
      maxTemperature: parseNumber(maximums[index] ? getCwaValue(maximums[index]) : null),
      precipitationProbability: parseNumber(
        precipitation[index] ? getCwaValue(precipitation[index]) : null,
      ),
    }];
  });

  return periods.length > 0
    ? { location: "臺南市", source: "cwa", current: null, periods: periods.slice(0, 3) }
    : null;
}

function parseOpenMeteoTime(value: string): number {
  return new Date(`${value}+08:00`).getTime();
}

function getOpenMeteoNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function getOpenMeteoDescription(value: unknown): string {
  return typeof value === "number"
    ? OPEN_METEO_WEATHER_CODES[value] ?? "天氣狀況不明"
    : "天氣狀況不明";
}

function parseOpenMeteoForecast(value: unknown): WeatherForecast | null {
  if (!isRecord(value) || !isRecord(value.current) || !isRecord(value.hourly)) return null;
  const current = value.current;
  const hourly = value.hourly;
  const times = hourly.time;
  const temperatures = hourly.temperature_2m;
  const weatherCodes = hourly.weather_code;
  const precipitationProbabilities = hourly.precipitation_probability;
  if (
    typeof current.time !== "string"
    || !Array.isArray(times)
    || !times.every((time) => typeof time === "string")
    || !Array.isArray(temperatures)
    || !Array.isArray(weatherCodes)
    || !Array.isArray(precipitationProbabilities)
    || temperatures.length !== times.length
    || weatherCodes.length !== times.length
    || precipitationProbabilities.length !== times.length
  ) return null;

  const currentTimestamp = parseOpenMeteoTime(current.time);
  if (!Number.isFinite(currentTimestamp)) return null;

  const currentWeather: CurrentWeather = {
    source: "open-meteo",
    observedAt: new Date(currentTimestamp).toISOString(),
    description: getOpenMeteoDescription(current.weather_code),
    temperature: getOpenMeteoNumber(current.temperature_2m),
    apparentTemperature: getOpenMeteoNumber(current.apparent_temperature),
    relativeHumidity: getOpenMeteoNumber(current.relative_humidity_2m),
    precipitationMm: getOpenMeteoNumber(current.precipitation),
    windSpeedKph: getOpenMeteoNumber(current.wind_speed_10m),
  };
  const periods: WeatherForecastPeriod[] = [];

  for (let periodIndex = 0; periodIndex < 3; periodIndex += 1) {
    const startTimestamp = currentTimestamp + periodIndex * TWELVE_HOURS_MS;
    const endTimestamp = startTimestamp + TWELVE_HOURS_MS;
    const samples = times.flatMap((time, index) => {
      const timestamp = parseOpenMeteoTime(time);
      const temperature = getOpenMeteoNumber(temperatures[index]);
      const weatherCode = getOpenMeteoNumber(weatherCodes[index]);
      const precipitationProbability = getOpenMeteoNumber(precipitationProbabilities[index]);
      return timestamp >= startTimestamp && timestamp < endTimestamp && temperature !== null
        ? [{ temperature, weatherCode, precipitationProbability }]
        : [];
    });
    if (samples.length === 0) continue;

    const weatherCodeCounts = new Map<number, number>();
    for (const sample of samples) {
      if (sample.weatherCode !== null) {
        weatherCodeCounts.set(sample.weatherCode, (weatherCodeCounts.get(sample.weatherCode) ?? 0) + 1);
      }
    }
    const mostCommonWeatherCode = [...weatherCodeCounts.entries()]
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    const probabilities = samples.flatMap((sample) =>
      sample.precipitationProbability === null ? [] : [sample.precipitationProbability],
    );

    periods.push({
      startTime: new Date(startTimestamp).toISOString(),
      endTime: new Date(endTimestamp).toISOString(),
      description: mostCommonWeatherCode === undefined
        ? "天氣狀況不明"
        : getOpenMeteoDescription(mostCommonWeatherCode),
      minTemperature: Math.round(Math.min(...samples.map((sample) => sample.temperature))),
      maxTemperature: Math.round(Math.max(...samples.map((sample) => sample.temperature))),
      precipitationProbability: probabilities.length > 0
        ? Math.round(probabilities.reduce((total, probability) => total + probability, 0) / probabilities.length)
        : null,
    });
  }

  return periods.length === 3
    ? { location: "臺南市", source: "open-meteo", current: currentWeather, periods }
    : null;
}

async function fetchOpenMeteoForecast(): Promise<WeatherForecast> {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", "22.9975");
  url.searchParams.set("longitude", "120.2123");
  url.searchParams.set(
    "current",
    "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
  );
  url.searchParams.set("hourly", "temperature_2m,precipitation_probability,weather_code");
  url.searchParams.set("timezone", TAINAN_TIME_ZONE);
  url.searchParams.set("forecast_days", "3");
  url.searchParams.set("wind_speed_unit", "kmh");

  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Open-Meteo weather service returned HTTP ${response.status}.`);
  }

  const payload: unknown = await response.json();
  const forecast = parseOpenMeteoForecast(payload);
  if (!forecast) throw new Error("Open-Meteo weather service returned invalid data.");
  return forecast;
}

function createSimulatedForecast(): WeatherForecast {
  const firstStart = new Date();
  firstStart.setMinutes(0, 0, 0);
  const samples = [
    { description: "多雲時晴", minTemperature: 25, maxTemperature: 32, precipitationProbability: 20 },
    { description: "多雲", minTemperature: 24, maxTemperature: 30, precipitationProbability: 30 },
    { description: "短暫陣雨", minTemperature: 24, maxTemperature: 29, precipitationProbability: 60 },
  ];

  return {
    location: "臺南市",
    source: "demo",
    current: {
      source: "demo",
      observedAt: new Date().toISOString(),
      description: "多雲時晴",
      temperature: 28,
      apparentTemperature: 31,
      relativeHumidity: 70,
      precipitationMm: 0,
      windSpeedKph: 10,
    },
    periods: samples.map((sample, index) => {
      const start = new Date(firstStart.getTime() + index * TWELVE_HOURS_MS);
      return {
        ...sample,
        startTime: start.toISOString(),
        endTime: new Date(start.getTime() + TWELVE_HOURS_MS).toISOString(),
      };
    }),
  };
}

async function getFallbackForecast(): Promise<WeatherForecast> {
  try {
    return await fetchOpenMeteoForecast();
  } catch (error) {
    console.error("Open-Meteo weather forecast request failed:", error);
    return createSimulatedForecast();
  }
}

function cacheAndRespond(forecast: WeatherForecast): NextResponse {
  cachedForecast = { expiresAt: Date.now() + CACHE_DURATION_MS, forecast };
  return NextResponse.json(forecast);
}

export async function GET() {
  await connection();
  if (cachedForecast && cachedForecast.expiresAt > Date.now()) {
    return NextResponse.json(cachedForecast.forecast);
  }

  const apiKey = process.env.CWA_API_KEY;
  if (!apiKey) {
    return cacheAndRespond(await getFallbackForecast());
  }

  const url = new URL(CWA_FORECAST_URL);
  url.searchParams.set("Authorization", apiKey);
  url.searchParams.set("format", "JSON");
  url.searchParams.set("locationName", "臺南市");

  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("CWA weather forecast request failed:", error);
    return cacheAndRespond(await getFallbackForecast());
  }

  if (!response.ok) {
    console.error(`CWA weather forecast service returned HTTP ${response.status}.`);
    return cacheAndRespond(await getFallbackForecast());
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    console.error("CWA weather forecast service returned invalid JSON:", error);
    return cacheAndRespond(await getFallbackForecast());
  }

  const forecast = parseCwaForecast(payload);
  if (!forecast) {
    console.error("Could not parse Tainan's CWA 36-hour forecast.");
    return cacheAndRespond(await getFallbackForecast());
  }

  try {
    const currentConditions = await fetchOpenMeteoForecast();
    forecast.current = currentConditions.current;
  } catch (error) {
    console.error("Open-Meteo current weather request failed:", error);
  }

  return cacheAndRespond(forecast);
}
