export type WeatherForecastPeriod = {
  startTime: string;
  endTime: string;
  description: string;
  minTemperature: number | null;
  maxTemperature: number | null;
  precipitationProbability: number | null;
};

export type WeatherForecast = {
  location: string;
  source: "cwa" | "demo";
  periods: WeatherForecastPeriod[];
};

export function isWeatherForecast(value: unknown): value is WeatherForecast {
  if (typeof value !== "object" || value === null) return false;
  const forecast = value as Record<string, unknown>;
  if (
    forecast.location !== "臺南市"
    || (forecast.source !== "cwa" && forecast.source !== "demo")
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
