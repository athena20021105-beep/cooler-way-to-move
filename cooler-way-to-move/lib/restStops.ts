import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseCsv } from "@/lib/csv";
import { getClosestRoutePosition, type RouteCoordinate, type RouteLocation } from "@/lib/routing";

const MAX_ROUTE_DETOUR_METERS = 700;
const MIN_ROUTE_PROGRESS = 0.15;
const MAX_ROUTE_PROGRESS = 0.85;
const EXCLUDED_LOCATION_RADIUS_METERS = 350;
const MAX_CANDIDATES = 20;

export type RestStopCandidate = RouteLocation & {
  source: "cooling-facility" | "convenience-store" | "public-toilet";
  facilityType: string;
  address: string;
  openingHours: string;
  stationType: string;
  coolingType: string;
  airConditioning: boolean;
  seats: number;
  restroom: boolean;
  waterDispenser: boolean;
  accessible: boolean;
  amenities: string[];
  distanceFromRouteMeters: number;
  routePositionPercent: number;
  alongRouteMeters: number;
};

type ConvenienceStore = RouteLocation & {
  address: string;
};

type PublicToilet = RouteLocation & {
  address: string;
  grade: string;
  type: string;
};

type FacilityRow = {
  id: string;
  name: string;
  city: string;
  address: string;
  openingHours: string;
  stationType: string;
  coolingType: string;
  airConditioning: boolean;
  seats: number;
  restroom: boolean;
  waterDispenser: boolean;
  accessible: boolean;
  latitude: number;
  longitude: number;
};

function readFacilities(text: string): FacilityRow[] {
  const [headerRow, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!headerRow) throw new Error("涼適點 CSV 沒有標題列。");

  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const column = (row: string[], name: string) => {
    const index = headers.indexOf(name);
    return index === -1 ? "" : row[index]?.trim() ?? "";
  };
  const enabled = (value: string) => value === "1";

  return rows.flatMap((row, index) => {
    const city = column(row, "city");
    const name = column(row, "placename");
    const latitude = Number(column(row, "latitude"));
    const longitude = Number(column(row, "longitude"));
    if (
      !name
      || !["臺南市", "台南市"].includes(city)
      || !Number.isFinite(latitude)
      || !Number.isFinite(longitude)
      || latitude < -90
      || latitude > 90
      || longitude < -180
      || longitude > 180
    ) {
      return [];
    }

    return [{
      id: column(row, "recordid") || `facility-${index}`,
      name,
      city,
      address: column(row, "address"),
      openingHours: column(row, "openinghours"),
      stationType: column(row, "stationtype"),
      coolingType: column(row, "coolingtype"),
      airConditioning: enabled(column(row, "airconditioning")),
      seats: Number(column(row, "seats")) || 0,
      restroom: enabled(column(row, "restroom")),
      waterDispenser: enabled(column(row, "waterdispenser")),
      accessible: enabled(column(row, "isaccessible")),
      latitude,
      longitude,
    }];
  });
}

function readConvenienceStores(text: string): ConvenienceStore[] {
  const [headerRow, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!headerRow) throw new Error("台南超商 CSV 沒有標題列。");

  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const column = (row: string[], name: string) => {
    const index = headers.indexOf(name);
    return index === -1 ? "" : row[index]?.trim() ?? "";
  };

  return rows.flatMap((row) => {
    const latitude = Number(column(row, "latitude"));
    const longitude = Number(column(row, "longitude"));
    const name = column(row, "name");
    if (
      !name
      || !Number.isFinite(latitude)
      || !Number.isFinite(longitude)
      || latitude < -90
      || latitude > 90
      || longitude < -180
      || longitude > 180
    ) {
      return [];
    }

    return [{
      id: column(row, "id"),
      name: `7-ELEVEN ${name}門市`,
      latitude,
      longitude,
      address: column(row, "address"),
    }];
  });
}

function readPublicToilets(text: string): PublicToilet[] {
  const [headerRow, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!headerRow) throw new Error("公廁 CSV 沒有標題列。");

  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const column = (row: string[], name: string) => {
    const index = headers.indexOf(name);
    return index === -1 ? "" : row[index]?.trim() ?? "";
  };

  const toilets = rows.flatMap((row, index) => {
    const address = column(row, "address");
    const latitude = Number(column(row, "latitude"));
    const longitude = Number(column(row, "longitude"));
    const name = column(row, "name").replace(/[-－\s]*(?:男廁所?|女廁所?|親子廁所|無障礙廁所)$/, "").trim();
    if (
      !name
      || !/(臺南市|台南市)/.test(address)
      || !Number.isFinite(latitude)
      || !Number.isFinite(longitude)
      || latitude < -90
      || latitude > 90
      || longitude < -180
      || longitude > 180
    ) {
      return [];
    }

    return [{
      id: column(row, "number") || `toilet-${index}`,
      name,
      latitude,
      longitude,
      address,
      grade: column(row, "grade"),
      type: column(row, "type"),
    }];
  });
  const groupedToilets = new Map<string, PublicToilet>();
  for (const toilet of toilets) {
    const key = `${toilet.latitude.toFixed(6)},${toilet.longitude.toFixed(6)}`;
    const existing = groupedToilets.get(key);
    if (!existing) {
      groupedToilets.set(key, toilet);
      continue;
    }

    const types = new Set([...existing.type.split("、"), toilet.type]);
    groupedToilets.set(key, {
      ...existing,
      grade: existing.grade || toilet.grade,
      type: [...types].filter(Boolean).join("、"),
    });
  }
  return [...groupedToilets.values()];
}

function distanceMeters(
  first: RouteCoordinate,
  second: RouteCoordinate,
): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = toRadians(second[1] - first[1]);
  const longitudeDelta = toRadians(second[0] - first[0]);
  const firstLatitude = toRadians(first[1]);
  const secondLatitude = toRadians(second[1]);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude)
    * Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function getAmenities(facility: FacilityRow): string[] {
  return [
    facility.airConditioning && "空調",
    facility.seats > 0 && "座位",
    facility.restroom && "廁所",
    facility.waterDispenser && "飲水",
    facility.accessible && "無障礙",
  ].filter((amenity): amenity is string => Boolean(amenity));
}

export async function getRestStopCandidates(
  coordinates: RouteCoordinate[],
  excludedLocations: RouteLocation[],
  excludedStopIds: string[],
  prioritizeWater = false,
): Promise<RestStopCandidate[]> {
  const facilitiesPath = path.join(process.cwd(), "public", "Preview_Data.csv");
  const convenienceStoresPath = path.join(process.cwd(), "public", "tainan-7-eleven.csv");
  const publicToiletsPath = path.join(process.cwd(), "public", "fac_p_07.csv");
  const [facilityText, convenienceStoreText, publicToiletText] = await Promise.all([
    readFile(facilitiesPath, "utf8"),
    readFile(convenienceStoresPath, "utf8"),
    readFile(publicToiletsPath, "utf8"),
  ]);
  const facilities = readFacilities(facilityText);
  const convenienceStores = readConvenienceStores(convenienceStoreText);
  const publicToilets = readPublicToilets(publicToiletText);
  const excludedIds = new Set(excludedStopIds);
  const locations: Omit<RestStopCandidate, "distanceFromRouteMeters" | "routePositionPercent" | "alongRouteMeters">[] = [
    ...facilities.map((facility) => ({
      id: facility.id,
      name: facility.name,
      source: "cooling-facility" as const,
      facilityType: facility.stationType || facility.coolingType || "涼適點",
      address: facility.address,
      openingHours: facility.openingHours,
      stationType: facility.stationType,
      coolingType: facility.coolingType,
      airConditioning: facility.airConditioning,
      seats: facility.seats,
      restroom: facility.restroom,
      waterDispenser: facility.waterDispenser,
      accessible: facility.accessible,
      amenities: getAmenities(facility),
      latitude: facility.latitude,
      longitude: facility.longitude,
    })),
    ...convenienceStores.map((store) => ({
      ...store,
      source: "convenience-store" as const,
      facilityType: "7-ELEVEN 便利商店",
      openingHours: "",
      stationType: "便利商店",
      coolingType: "",
      airConditioning: false,
      seats: 0,
      restroom: false,
      waterDispenser: false,
      accessible: false,
      amenities: ["便利商店補給", "座位與空調狀況需現場確認"],
    })),
    ...publicToilets.map((toilet) => ({
      ...toilet,
      source: "public-toilet" as const,
      facilityType: toilet.type || "公廁",
      openingHours: "",
      stationType: "公廁",
      coolingType: "",
      airConditioning: false,
      seats: 0,
      restroom: true,
      waterDispenser: false,
      accessible: false,
      amenities: [toilet.grade, toilet.type].filter(Boolean),
    })),
  ];
  const routeLengthMeters = coordinates.slice(1).reduce((total, coordinate, index) => {
    const previous = coordinates[index];
    return previous ? total + distanceMeters(previous, coordinate) : total;
  }, 0);
  if (routeLengthMeters === 0) return [];

  const rankedCandidates = locations.flatMap((location) => {
    if (excludedIds.has(location.id)) return [];
    const point: RouteCoordinate = [location.longitude, location.latitude];
    if (excludedLocations.some((excluded) =>
      distanceMeters(point, [excluded.longitude, excluded.latitude]) < EXCLUDED_LOCATION_RADIUS_METERS,
    )) {
      return [];
    }

    const position = getClosestRoutePosition(point, coordinates);
    const progress = position.alongRouteMeters / position.routeLengthMeters;
    if (
      position.routeLengthMeters === 0
      || position.distanceMeters > MAX_ROUTE_DETOUR_METERS
      || progress < MIN_ROUTE_PROGRESS
      || progress > MAX_ROUTE_PROGRESS
    ) {
      return [];
    }

    return [{
      ...location,
      distanceFromRouteMeters: Math.round(position.distanceMeters),
      routePositionPercent: Math.round(progress * 100),
      alongRouteMeters: position.alongRouteMeters,
    }];
  })
    .sort((first, second) => {
      const firstComfortBonus = Number(first.source === "cooling-facility") * 250
        + Number(first.airConditioning) * 180
        + Number(first.seats > 0) * 100
        + Number(first.waterDispenser) * 50;
      const secondComfortBonus = Number(second.source === "cooling-facility") * 250
        + Number(second.airConditioning) * 180
        + Number(second.seats > 0) * 100
        + Number(second.waterDispenser) * 50;
      return (first.distanceFromRouteMeters - firstComfortBonus)
        - (second.distanceFromRouteMeters - secondComfortBonus);
    });
  const selectedCandidates = rankedCandidates.slice(0, MAX_CANDIDATES);
  const waterCandidate = prioritizeWater
    ? rankedCandidates.find((candidate) => candidate.waterDispenser)
    : undefined;
  if (
    waterCandidate
    && !selectedCandidates.some((candidate) => candidate.id === waterCandidate.id)
  ) {
    return [
      ...selectedCandidates.slice(0, MAX_CANDIDATES - 1),
      waterCandidate,
    ].sort((first, second) => first.alongRouteMeters - second.alongRouteMeters);
  }

  return selectedCandidates;
}
