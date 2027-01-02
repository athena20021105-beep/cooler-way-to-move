export type ShadowObstacle = GeoJSON.Feature<
  GeoJSON.Polygon,
  {
    id: string;
    kind: "building" | "tree";
    heightMeters: number;
    heightEstimated: boolean;
  }
>;

type ShadowProperties = {
  kind: "building" | "tree";
  heightEstimated: boolean;
};

const METERS_PER_LATITUDE_DEGREE = 110_540;
const MIN_SUN_ELEVATION_DEGREES = 3;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

export function getSolarPosition(
  date: Date,
  latitude: number,
  longitude: number,
): { azimuthDegrees: number; elevationDegrees: number } {
  const julianDate = date.getTime() / 86_400_000 + 2_440_587.5;
  const century = (julianDate - 2_451_545) / 36_525;
  const meanLongitude = normalizeDegrees(
    280.46646 + century * (36_000.76983 + century * 0.0003032),
  );
  const meanAnomaly = 357.52911 + century * (35_999.05029 - 0.0001537 * century);
  const eccentricity = 0.016708634 - century * (0.000042037 + 0.0000001267 * century);
  const anomalyRadians = toRadians(meanAnomaly);
  const equationCenter = Math.sin(anomalyRadians)
      * (1.914602 - century * (0.004817 + 0.000014 * century))
    + Math.sin(2 * anomalyRadians) * (0.019993 - 0.000101 * century)
    + Math.sin(3 * anomalyRadians) * 0.000289;
  const trueLongitude = meanLongitude + equationCenter;
  const omega = 125.04 - 1934.136 * century;
  const apparentLongitude = trueLongitude - 0.00569 - 0.00478 * Math.sin(toRadians(omega));
  const meanObliquitySeconds = 21.448
    - century * (46.815 + century * (0.00059 - century * 0.001813));
  const meanObliquity = 23 + (26 + meanObliquitySeconds / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * Math.cos(toRadians(omega));
  const declination = Math.asin(
    Math.sin(toRadians(obliquity)) * Math.sin(toRadians(apparentLongitude)),
  );

  const y = Math.tan(toRadians(obliquity) / 2) ** 2;
  const equationOfTime = 4 * toDegrees(
    y * Math.sin(2 * toRadians(meanLongitude))
      - 2 * eccentricity * Math.sin(anomalyRadians)
      + 4 * eccentricity * y * Math.sin(anomalyRadians)
        * Math.cos(2 * toRadians(meanLongitude))
      - 0.5 * y * y * Math.sin(4 * toRadians(meanLongitude))
      - 1.25 * eccentricity * eccentricity * Math.sin(2 * anomalyRadians),
  );
  const utcMinutes = date.getUTCHours() * 60
    + date.getUTCMinutes()
    + date.getUTCSeconds() / 60;
  const trueSolarMinutes = ((utcMinutes + equationOfTime + 4 * longitude) % 1_440 + 1_440)
    % 1_440;
  const hourAngle = toRadians(trueSolarMinutes / 4 - 180);
  const latitudeRadians = toRadians(latitude);
  const cosineZenith = Math.sin(latitudeRadians) * Math.sin(declination)
    + Math.cos(latitudeRadians) * Math.cos(declination) * Math.cos(hourAngle);
  const elevationDegrees = 90 - toDegrees(Math.acos(Math.max(-1, Math.min(1, cosineZenith))));
  const azimuthDegrees = normalizeDegrees(toDegrees(Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitudeRadians)
      - Math.tan(declination) * Math.cos(latitudeRadians),
  )) + 180);

  return { azimuthDegrees, elevationDegrees };
}

function getRingArea(ring: number[][], latitudeScale: number, longitudeScale: number): number {
  let area = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const current = ring[index];
    const next = ring[index + 1];
    if (!current || !next) continue;
    const currentX = current[0] * longitudeScale;
    const currentY = current[1] * latitudeScale;
    const nextX = next[0] * longitudeScale;
    const nextY = next[1] * latitudeScale;
    area += currentX * nextY - nextX * currentY;
  }
  return area / 2;
}

function projectRingShadow(
  ring: number[][],
  latitude: number,
  sunAzimuthDegrees: number,
  shadowLengthMeters: number,
): number[][][] {
  const closedRing = ring.length > 3
    && ring[0]?.[0] === ring[ring.length - 1]?.[0]
    && ring[0]?.[1] === ring[ring.length - 1]?.[1];
  const pointCount = closedRing ? ring.length - 1 : ring.length;
  if (pointCount < 3) return [];

  const latitudeScale = METERS_PER_LATITUDE_DEGREE;
  const longitudeScale = 111_320 * Math.cos(toRadians(latitude));
  if (longitudeScale <= 0) return [];
  const area = getRingArea(ring, latitudeScale, longitudeScale);
  if (Math.abs(area) < 0.01) return [];

  const awayFromSun = toRadians(sunAzimuthDegrees + 180);
  const longitudeShift = (Math.sin(awayFromSun) * shadowLengthMeters) / longitudeScale;
  const latitudeShift = (Math.cos(awayFromSun) * shadowLengthMeters) / latitudeScale;
  const sunEast = Math.sin(toRadians(sunAzimuthDegrees));
  const sunNorth = Math.cos(toRadians(sunAzimuthDegrees));
  const quads: number[][][] = [];

  for (let index = 0; index < pointCount; index += 1) {
    const first = ring[index];
    const second = ring[(index + 1) % pointCount];
    if (!first || !second) continue;
    const dx = (second[0] - first[0]) * longitudeScale;
    const dy = (second[1] - first[1]) * latitudeScale;
    const outwardEast = area > 0 ? dy : -dy;
    const outwardNorth = area > 0 ? -dx : dx;
    if (outwardEast * sunEast + outwardNorth * sunNorth <= 0) continue;

    quads.push([
      [first[0], first[1]],
      [second[0], second[1]],
      [second[0] + longitudeShift, second[1] + latitudeShift],
      [first[0] + longitudeShift, first[1] + latitudeShift],
      [first[0], first[1]],
    ]);
  }
  return quads;
}

export function createShadowFeatureCollection(
  obstacles: ShadowObstacle[],
  latitude: number,
  sunAzimuthDegrees: number,
  sunElevationDegrees: number,
): GeoJSON.FeatureCollection<GeoJSON.Polygon, ShadowProperties> {
  if (sunElevationDegrees <= MIN_SUN_ELEVATION_DEGREES) {
    return { type: "FeatureCollection", features: [] };
  }

  const features: GeoJSON.Feature<GeoJSON.Polygon, ShadowProperties>[] = [];
  for (const obstacle of obstacles) {
    const shadowLength = Math.min(
      obstacle.properties.heightMeters / Math.tan(toRadians(sunElevationDegrees)),
      250,
    );
    for (const ring of obstacle.geometry.coordinates.slice(0, 1)) {
      for (const shadowRing of projectRingShadow(
        ring,
        latitude,
        sunAzimuthDegrees,
        shadowLength,
      )) {
        features.push({
          type: "Feature",
          properties: {
            kind: obstacle.properties.kind,
            heightEstimated: obstacle.properties.heightEstimated,
          },
          geometry: { type: "Polygon", coordinates: [shadowRing] },
        });
      }
    }
  }

  return { type: "FeatureCollection", features };
}
