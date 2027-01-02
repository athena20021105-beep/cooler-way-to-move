import { NextResponse } from "next/server";
import type { WeatherForecast, WeatherForecastPeriod } from "@/lib/weather";

const CWA_FORECAST_URL = "https://opendata.cwa.gov.tw/api/v1/rest/datastore/F-C0032-001";
const CACHE_DURATION_MS = 15 * 60 * 1_000;
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1_000;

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
    ? { location: "臺南市", source: "cwa", periods: periods.slice(0, 3) }
    : null;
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

export async function GET() {
  if (cachedForecast && cachedForecast.expiresAt > Date.now()) {
    return NextResponse.json(cachedForecast.forecast);
  }

  const apiKey = process.env.CWA_API_KEY;
  if (!apiKey) {
    return NextResponse.json(createSimulatedForecast());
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
    return NextResponse.json({ error: "weather_service_unavailable" }, { status: 502 });
  }

  if (!response.ok) {
    console.error(`CWA weather forecast service returned HTTP ${response.status}.`);
    return NextResponse.json({ error: "weather_service_unavailable" }, { status: 502 });
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    console.error("CWA weather forecast service returned invalid JSON:", error);
    return NextResponse.json({ error: "weather_invalid_response" }, { status: 502 });
  }

  const forecast = parseCwaForecast(payload);
  if (!forecast) {
    console.error("Could not parse Tainan's CWA 36-hour forecast.");
    return NextResponse.json({ error: "weather_invalid_response" }, { status: 502 });
  }

  cachedForecast = { expiresAt: Date.now() + CACHE_DURATION_MS, forecast };
  return NextResponse.json(forecast);
}
