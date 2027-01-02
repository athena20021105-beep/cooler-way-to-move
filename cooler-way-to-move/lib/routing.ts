export type RouteLocation = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
};

export type RouteCoordinate = [number, number];

export type RestStopRecommendationContext = {
  language: "en" | "zh";
  currentWeather: {
    source: "cwa" | "open-meteo" | "demo";
    description: string;
    observedAt: string | null;
    currentTemperatureC: number | null;
    apparentTemperatureC: number | null;
    relativeHumidityPercent: number | null;
    precipitationMm: number | null;
    windSpeedKph: number | null;
    startTime: string;
    endTime: string;
    minTemperature: number | null;
    maxTemperature: number | null;
    precipitationProbability: number | null;
  } | null;
  demoWalker: {
    source: "demo";
    exertionLevel: "light" | "moderate" | "high";
    minutesSinceLastDrink: number;
    waterIntakeMl: number;
  };
};

export type RoutePosition = {
  distanceMeters: number;
  alongRouteMeters: number;
  routeLengthMeters: number;
};

export function getClosestRoutePosition(
  point: RouteCoordinate,
  coordinates: RouteCoordinate[],
): RoutePosition {
  let accumulatedMeters = 0;
  let distanceMeters = Number.POSITIVE_INFINITY;
  let alongRouteMeters = 0;

  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];
    if (!start || !end) continue;

    const latitude = (start[1] + end[1] + point[1]) / 3;
    const metersPerLongitude = 111_320 * Math.cos(latitude * Math.PI / 180);
    const deltaX = (end[0] - start[0]) * metersPerLongitude;
    const deltaY = (end[1] - start[1]) * 111_320;
    const pointX = (point[0] - start[0]) * metersPerLongitude;
    const pointY = (point[1] - start[1]) * 111_320;
    const segmentLength = Math.hypot(deltaX, deltaY);
    const projection = segmentLength === 0
      ? 0
      : Math.max(0, Math.min(1, (pointX * deltaX + pointY * deltaY) / segmentLength ** 2));
    const offsetMeters = Math.hypot(pointX - projection * deltaX, pointY - projection * deltaY);

    if (offsetMeters < distanceMeters) {
      distanceMeters = offsetMeters;
      alongRouteMeters = accumulatedMeters + projection * segmentLength;
    }
    accumulatedMeters += segmentLength;
  }

  return { distanceMeters, alongRouteMeters, routeLengthMeters: accumulatedMeters };
}

export type RestStopRecommendation = RouteLocation & {
  source: "cooling-facility" | "convenience-store" | "public-toilet";
  facilityType: string;
  address: string;
  openingHours: string;
  amenities: string[];
  waterDispenser: boolean;
  reason: string;
  distanceFromRouteMeters: number;
  routePositionPercent: number;
};

export type WalkingRoutePath = {
  coordinates: RouteCoordinate[];
  distanceMeters: number;
  durationSeconds: number;
  maneuvers: {
    instruction: string;
    distanceMeters: number;
    durationSeconds: number;
  }[];
};

export type WalkingRouteResult = WalkingRoutePath & {
  alternatives?: WalkingRoutePath[];
  shadeCoverage?: number;
};

export function isRestStopRecommendationResult(
  value: unknown,
): value is { stops: RestStopRecommendation[] } {
  if (typeof value !== "object" || value === null) return false;
  const stops = (value as Record<string, unknown>).stops;
  if (!Array.isArray(stops)) return false;

  return stops.every((stop) => {
    if (typeof stop !== "object" || stop === null) return false;
    const candidate = stop as Record<string, unknown>;
    return typeof candidate.id === "string"
      && typeof candidate.name === "string"
      && (
        candidate.source === "cooling-facility"
        || candidate.source === "convenience-store"
        || candidate.source === "public-toilet"
      )
      && typeof candidate.facilityType === "string"
      && typeof candidate.latitude === "number"
      && Number.isFinite(candidate.latitude)
      && candidate.latitude >= -90
      && candidate.latitude <= 90
      && typeof candidate.longitude === "number"
      && Number.isFinite(candidate.longitude)
      && candidate.longitude >= -180
      && candidate.longitude <= 180
      && typeof candidate.address === "string"
      && typeof candidate.openingHours === "string"
      && Array.isArray(candidate.amenities)
      && candidate.amenities.every((amenity) => typeof amenity === "string")
      && typeof candidate.waterDispenser === "boolean"
      && typeof candidate.reason === "string"
      && typeof candidate.distanceFromRouteMeters === "number"
      && Number.isFinite(candidate.distanceFromRouteMeters)
      && typeof candidate.routePositionPercent === "number"
      && Number.isFinite(candidate.routePositionPercent);
  });
}

export function isWalkingRouteResult(value: unknown): value is WalkingRouteResult {
  if (typeof value !== "object" || value === null) return false;

  const fields = value as Record<string, unknown>;
  const isRoutePath = (route: unknown): route is WalkingRoutePath => {
    if (typeof route !== "object" || route === null) return false;
    const path = route as Record<string, unknown>;
    if (
      !Array.isArray(path.coordinates)
      || !Array.isArray(path.maneuvers)
      || typeof path.distanceMeters !== "number"
      || !Number.isFinite(path.distanceMeters)
      || typeof path.durationSeconds !== "number"
      || !Number.isFinite(path.durationSeconds)
    ) {
      return false;
    }

    const validCoordinates = path.coordinates.every((coordinate) =>
      Array.isArray(coordinate)
      && coordinate.length === 2
      && typeof coordinate[0] === "number"
      && Number.isFinite(coordinate[0])
      && typeof coordinate[1] === "number"
      && Number.isFinite(coordinate[1]),
    );
    const validManeuvers = path.maneuvers.every((maneuver) =>
      typeof maneuver === "object"
      && maneuver !== null
      && typeof (maneuver as Record<string, unknown>).instruction === "string"
      && typeof (maneuver as Record<string, unknown>).distanceMeters === "number"
      && Number.isFinite((maneuver as Record<string, unknown>).distanceMeters)
      && typeof (maneuver as Record<string, unknown>).durationSeconds === "number"
      && Number.isFinite((maneuver as Record<string, unknown>).durationSeconds),
    );

    return validCoordinates && path.coordinates.length >= 2 && validManeuvers;
  };

  if (!isRoutePath(value)) return false;
  if (
    fields.alternatives !== undefined
    && (!Array.isArray(fields.alternatives) || !fields.alternatives.every(isRoutePath))
  ) {
    return false;
  }
  return fields.shadeCoverage === undefined
    || (typeof fields.shadeCoverage === "number"
      && Number.isFinite(fields.shadeCoverage)
      && fields.shadeCoverage >= 0
      && fields.shadeCoverage <= 1);
}

export function getRouteApiError(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const error = (value as Record<string, unknown>).error;
  return typeof error === "string" ? error : null;
}
