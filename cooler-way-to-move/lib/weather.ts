export type WeatherForecastPeriod = {
  startTime: string;
  endTime: string;
  description: string;
  minTemperature: number | null;
  maxTemperature: number | null;
  precipitationProbability: number | null;
};

export type CurrentWeather = {
  source: "open-meteo" | "demo";
  observedAt: string;
  description: string;
  temperature: number | null;
  apparentTemperature: number | null;
  relativeHumidity: number | null;
  precipitationMm: number | null;
  windSpeedKph: number | null;
};

export type WeatherForecast = {
  location: string;
  source: "cwa" | "open-meteo" | "demo";
  current: CurrentWeather | null;
  periods: WeatherForecastPeriod[];
};

export function isWeatherForecast(value: unknown): value is WeatherForecast {
  if (typeof value !== "object" || value === null) return false;
  const forecast = value as Record<string, unknown>;
  if (
    forecast.location !== "臺南市"
    || !["cwa", "open-meteo", "demo"].includes(String(forecast.source))
    || !(forecast.current === null || isCurrentWeather(forecast.current))
    || !Array.isArray(forecast.periods)
  ) return false;

  return forecast.periods.length > 0 && forecast.periods.every((period) => {
    if (typeof period !== "object" || period === null) return false;
    const item = period as Record<string, unknown>;
    return typeof item.startTime === "string"
      && typeof item.endTime === "string"
      && typeof item.description === "string"
      && (item.minTemperature === null
        || (typeof item.minTemperature === "number" && Number.isFinite(item.minTemperature)))
      && (item.maxTemperature === null
        || (typeof item.maxTemperature === "number" && Number.isFinite(item.maxTemperature)))
      && (item.precipitationProbability === null
        || (typeof item.precipitationProbability === "number"
          && item.precipitationProbability >= 0
          && item.precipitationProbability <= 100));
  });
}

function isCurrentWeather(value: unknown): value is CurrentWeather {
  if (typeof value !== "object" || value === null) return false;
  const current = value as Record<string, unknown>;
  const optionalNumbers = [
    current.temperature,
    current.apparentTemperature,
    current.relativeHumidity,
    current.precipitationMm,
    current.windSpeedKph,
  ];
  return (current.source === "open-meteo" || current.source === "demo")
    && typeof current.observedAt === "string"
    && typeof current.description === "string"
    && optionalNumbers.every((number) =>
      number === null || (typeof number === "number" && Number.isFinite(number))
    )
    && (current.relativeHumidity === null
      || (typeof current.relativeHumidity === "number"
        && current.relativeHumidity >= 0
        && current.relativeHumidity <= 100))
    && (current.precipitationMm === null
      || (typeof current.precipitationMm === "number" && current.precipitationMm >= 0))
    && (current.windSpeedKph === null
      || (typeof current.windSpeedKph === "number" && current.windSpeedKph >= 0));
}
