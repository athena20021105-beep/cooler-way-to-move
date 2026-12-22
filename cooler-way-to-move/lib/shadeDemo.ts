export type ShadePeriod = "morning" | "midday" | "afternoon";

type ShadeProperties = {
  period: ShadePeriod;
  level: "high" | "partial";
};

function rectangle(
  west: number,
  south: number,
  east: number,
  north: number,
  period: ShadePeriod,
  level: ShadeProperties["level"],
): GeoJSON.Feature<GeoJSON.Polygon, ShadeProperties> {
  const centerLongitude = (west + east) / 2;
  const centerLatitude = (south + north) / 2;
  const halfWidth = ((east - west) / 2) * 1.5;
  const halfHeight = ((north - south) / 2) * 1.5;
  const expandedWest = centerLongitude - halfWidth;
  const expandedEast = centerLongitude + halfWidth;
  const expandedSouth = centerLatitude - halfHeight;
  const expandedNorth = centerLatitude + halfHeight;

  return {
    type: "Feature",
    properties: { period, level },
    geometry: {
      type: "Polygon",
      coordinates: [[
        [expandedWest, expandedSouth],
        [expandedEast, expandedSouth],
        [expandedEast, expandedNorth],
        [expandedWest, expandedNorth],
        [expandedWest, expandedSouth],
      ]],
    },
  };
}

export const DEMO_SHADOWS: GeoJSON.FeatureCollection<GeoJSON.Polygon, ShadeProperties> = {
  type: "FeatureCollection",
  features: [
    rectangle(120.2028, 22.9972, 120.2032, 22.9975, "morning", "high"),
    rectangle(120.2041, 22.9947, 120.2045, 22.9950, "morning", "partial"),
    rectangle(120.2050, 22.9921, 120.2054, 22.9924, "morning", "high"),
    rectangle(120.2048, 22.9968, 120.2052, 22.9971, "midday", "partial"),
    rectangle(120.2052, 22.9942, 120.2056, 22.9945, "midday", "high"),
    rectangle(120.2038, 22.9920, 120.2042, 22.9923, "midday", "partial"),
    rectangle(120.2065, 22.9960, 120.2069, 22.9963, "afternoon", "high"),
    rectangle(120.2049, 22.9936, 120.2053, 22.9939, "afternoon", "partial"),
    rectangle(120.2032, 22.9918, 120.2036, 22.9921, "afternoon", "high"),
  ],
};
