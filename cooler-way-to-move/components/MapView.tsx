"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapLayerMouseEvent,
} from "maplibre-gl";
import {
  Accessibility,
  Droplets,
  Layers3,
  MapPin,
  Umbrella,
  X,
} from "lucide-react";
import { parseCsv } from "@/lib/csv";
import type { RouteCoordinate, RouteLocation } from "@/lib/routing";
import {
  createShadowFeatureCollection,
  getSolarPosition,
  type ShadowObstacle,
} from "@/lib/shadows";

type CoolingFacility = {
  id: string;
  name: string;
  district: string;
  address: string;
  openingHours: string;
  coolingType: string;
  stationType: string;
  airConditioning: boolean;
  restroom: boolean;
  waterDispenser: boolean;
  accessible: boolean;
  longitude: number;
  latitude: number;
};

type PublicToilet = {
  id: string;
  name: string;
  address: string;
  village: string;
  grade: string;
  type: string;
  administration: string;
  diaperChanging: boolean;
  longitude: number;
  latitude: number;
};

type FacilityLayers = {
  cooling: boolean;
  water: boolean;
  publicToilets: boolean;
};

const SHADEMAP_REFERENCE_URL =
  "https://shademap.app/@22.99259,120.20507,15z,1797909318913t,0b,0p,0m";

const EMPTY_FEATURES: GeoJSON.FeatureCollection<GeoJSON.Point, CoolingFacility> = {
  type: "FeatureCollection",
  features: [],
};

const EMPTY_TOILETS: GeoJSON.FeatureCollection<GeoJSON.Point, PublicToilet> = {
  type: "FeatureCollection",
  features: [],
};

const EMPTY_ROUTE: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
  type: "FeatureCollection",
  features: [],
};

const EMPTY_ROUTE_STOPS: GeoJSON.FeatureCollection<
  GeoJSON.Point,
  { id: string; name: string; index: number }
> = {
  type: "FeatureCollection",
  features: [],
};

const EMPTY_ROUTE_ENDPOINTS: GeoJSON.FeatureCollection<
  GeoJSON.Point,
  { name: string; role: "origin" | "destination" }
> = {
  type: "FeatureCollection",
  features: [],
};

const EMPTY_SHADOWS: GeoJSON.FeatureCollection<
  GeoJSON.Polygon,
  { kind: "building" | "tree"; heightEstimated: boolean }
> = {
  type: "FeatureCollection",
  features: [],
};

function getTaiwanDateTime(date: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.get("year")}-${values.get("month")}-${values.get("day")}`,
    time: `${values.get("hour")}:${values.get("minute")}`,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isShadowResponse(value: unknown): value is { features: ShadowObstacle[] } {
  if (!isRecord(value) || !Array.isArray(value.features)) return false;
  return value.features.every((feature) => {
    if (!isRecord(feature) || !isRecord(feature.properties) || !isRecord(feature.geometry)) {
      return false;
    }
    const properties = feature.properties;
    const coordinates = feature.geometry.coordinates;
    return feature.geometry.type === "Polygon"
      && typeof properties.id === "string"
      && (properties.kind === "building" || properties.kind === "tree")
      && typeof properties.heightMeters === "number"
      && Number.isFinite(properties.heightMeters)
      && typeof properties.heightEstimated === "boolean"
      && Array.isArray(coordinates)
      && coordinates.length > 0
      && coordinates.every((ring) =>
        Array.isArray(ring)
        && ring.every((point) =>
          Array.isArray(point)
          && point.length === 2
          && typeof point[0] === "number"
          && Number.isFinite(point[0])
          && typeof point[1] === "number"
          && Number.isFinite(point[1])
        )
      );
  });
}

function parseFacilities(text: string): CoolingFacility[] {
  const [headerRow, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!headerRow) throw new Error("CSV 沒有標題列。");

  const headers = headerRow.map((header) => header.trim());
  const column = (row: string[], name: string) => {
    const index = headers.indexOf(name);
    return index === -1 ? "" : row[index]?.trim() ?? "";
  };
  const isEnabled = (value: string) => value === "1";

  return rows.flatMap((row, index) => {
    const longitude = Number(column(row, "longitude"));
    const latitude = Number(column(row, "latitude"));
    const name = column(row, "placename");
    if (
      !name
      || !Number.isFinite(longitude)
      || !Number.isFinite(latitude)
      || longitude < -180
      || longitude > 180
      || latitude < -90
      || latitude > 90
    ) {
      return [];
    }

    return [{
      id: column(row, "recordid") || `facility-${index}`,
      name,
      district: column(row, "district"),
      address: column(row, "address"),
      openingHours: column(row, "openinghours"),
      coolingType: column(row, "coolingtype"),
      stationType: column(row, "stationtype"),
      airConditioning: isEnabled(column(row, "airconditioning")),
      restroom: isEnabled(column(row, "restroom")),
      waterDispenser: isEnabled(column(row, "waterdispenser")),
      accessible: isEnabled(column(row, "isaccessible")),
      longitude,
      latitude,
    }];
  });
}

function parsePublicToilets(text: string): PublicToilet[] {
  const [headerRow, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!headerRow) throw new Error("公廁 CSV 沒有標題列。");

  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const column = (row: string[], name: string) => {
    const index = headers.indexOf(name);
    return index === -1 ? "" : row[index]?.trim() ?? "";
  };

  return rows.flatMap((row, index) => {
    const longitude = Number(column(row, "longitude"));
    const latitude = Number(column(row, "latitude"));
    const name = column(row, "name");
    if (
      !name
      || !Number.isFinite(longitude)
      || !Number.isFinite(latitude)
      || longitude < -180
      || longitude > 180
      || latitude < -90
      || latitude > 90
    ) {
      return [];
    }

    return [{
      id: column(row, "number") || `toilet-${index}`,
      name,
      address: column(row, "address"),
      village: column(row, "village"),
      grade: column(row, "grade"),
      type: column(row, "type"),
      administration: column(row, "administration"),
      diaperChanging: column(row, "diaper") === "1",
      longitude,
      latitude,
    }];
  });
}

function addPopupLine(container: HTMLElement, label: string, value: string) {
  if (!value) return;
  const line = document.createElement("p");
  line.className = "facility-popup-line";
  line.textContent = `${label}：${value}`;
  container.append(line);
}

function createFacilityPopup(facility: CoolingFacility, language: "en" | "zh"): HTMLElement {
  const content = document.createElement("div");
  content.className = "facility-popup";
  const title = document.createElement("strong");
  title.textContent = facility.name;
  content.append(title);
  const labels = language === "zh"
    ? { district: "行政區", address: "地址", hours: "營業時間", type: "類型", facilities: "設施", air: "冷氣", restroom: "廁所", water: "飲水機", accessible: "無障礙" }
    : { district: "District", address: "Address", hours: "Opening hours", type: "Type", facilities: "Facilities", air: "Air conditioning", restroom: "Restroom", water: "Water dispenser", accessible: "Accessible" };
  addPopupLine(content, labels.district, facility.district);
  addPopupLine(content, labels.address, facility.address);
  addPopupLine(content, labels.hours, facility.openingHours);
  addPopupLine(content, labels.type, facility.stationType || facility.coolingType);
  const amenities = [
    facility.airConditioning && labels.air,
    facility.restroom && labels.restroom,
    facility.waterDispenser && labels.water,
    facility.accessible && labels.accessible,
  ].filter(Boolean);
  addPopupLine(content, labels.facilities, amenities.join(language === "zh" ? "、" : ", "));
  return content;
}

function createToiletPopup(toilet: PublicToilet, language: "en" | "zh"): HTMLElement {
  const content = document.createElement("div");
  content.className = "facility-popup";
  const title = document.createElement("strong");
  title.textContent = toilet.name;
  content.append(title);
  const labels = language === "zh"
    ? { address: "地址", village: "里別", type: "類型", grade: "評等", administration: "管理單位", diaper: "尿布台", yes: "有" }
    : { address: "Address", village: "Village", type: "Type", grade: "Grade", administration: "Administration", diaper: "Baby-changing", yes: "Yes" };
  addPopupLine(content, labels.address, toilet.address);
  addPopupLine(content, labels.village, toilet.village);
  addPopupLine(content, labels.type, toilet.type);
  addPopupLine(content, labels.grade, toilet.grade);
  addPopupLine(content, labels.administration, toilet.administration);
  addPopupLine(content, labels.diaper, toilet.diaperChanging ? labels.yes : "");
  return content;
}

function toFeatureCollection(
  facilities: CoolingFacility[],
): GeoJSON.FeatureCollection<GeoJSON.Point, CoolingFacility> {
  return {
    type: "FeatureCollection",
    features: facilities.map((facility) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [facility.longitude, facility.latitude],
      },
      properties: facility,
    })),
  };
}

function toToiletFeatureCollection(
  toilets: PublicToilet[],
): GeoJSON.FeatureCollection<GeoJSON.Point, PublicToilet> {
  return {
    type: "FeatureCollection",
    features: toilets.map((toilet) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [toilet.longitude, toilet.latitude],
      },
      properties: toilet,
    })),
  };
}

function toRouteFeatureCollection(
  coordinates: RouteCoordinate[] | null,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: coordinates && coordinates.length >= 2
      ? [{
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates },
      }]
      : [],
  };
}

function toRouteStopFeatureCollection(
  stops: RouteLocation[],
): GeoJSON.FeatureCollection<GeoJSON.Point, { id: string; name: string; index: number }> {
  return {
    type: "FeatureCollection",
    features: stops.map((stop, index) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [stop.longitude, stop.latitude],
      },
      properties: { id: stop.id, name: stop.name, index: index + 1 },
    })),
  };
}

function toRouteEndpointFeatureCollection(
  origin: RouteLocation | undefined,
  destination: RouteLocation | undefined,
): GeoJSON.FeatureCollection<
  GeoJSON.Point,
  { name: string; role: "origin" | "destination" }
> {
  const endpoints = [
    origin && { location: origin, role: "origin" as const },
    destination && { location: destination, role: "destination" as const },
  ].filter((endpoint): endpoint is NonNullable<typeof endpoint> => Boolean(endpoint));

  return {
    type: "FeatureCollection",
    features: endpoints.map(({ location, role }) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [location.longitude, location.latitude],
      },
      properties: { name: location.name, role },
    })),
  };
}

export type MapViewMode = "shademap" | "facilities";
type GeolocationStatus = "ready" | "tracking" | "background" | "unavailable";

type MapViewProps = {
  routeCoordinates: RouteCoordinate[] | null;
  routeStops: RouteLocation[];
  origin: RouteLocation | undefined;
  destination: RouteLocation | undefined;
  focusedLocation: RouteLocation | null;
  language: "en" | "zh";
  mapPickTarget: "origin" | "destination" | null;
  onMapLocationPick: (
    target: "origin" | "destination",
    longitude: number,
    latitude: number,
  ) => void;
  onCancelMapPick: () => void;
  mapView: MapViewMode;
  onMapViewChange: (view: MapViewMode) => void;
  onShadowDateTimeChange: (date: string, time: string) => void;
};

export default function MapView({
  routeCoordinates,
  routeStops,
  origin,
  destination,
  focusedLocation,
  language,
  mapPickTarget,
  onMapLocationPick,
  onCancelMapPick,
  mapView,
  onMapViewChange,
  onShadowDateTimeChange,
}: MapViewProps) {
  const mapText = language === "zh"
    ? {
      pickOrigin: "點擊地圖選擇起點",
      pickDestination: "點擊地圖選擇目的地",
      cancel: "取消",
      shadeMap: "ShadeMap 實際陰影",
      facilities: "站點與日照陰影",
      chooseSource: "選擇地圖來源",
      partialData: "部分地點資料載入失敗",
      loadingData: "正在載入地點資料…",
      shadeDemo: "依建物與樹木推算陰影",
      nonLive: "估算結果",
      shadeSource: "參考 ShadeMap 原始視角",
      choosePeriod: "選擇陰影日期與時間",
      date: "日期",
      time: "時間",
      shadowLoading: "正在載入畫面範圍內的建物與樹木…",
      shadowReady: (buildings: number, trees: number, estimated: number) =>
        `${buildings} 棟建物 · ${trees} 棵樹 · ${estimated} 個高度為估值`,
      shadowEmpty: "此範圍沒有可用的建物或樹木資料。",
      shadowZoom: "請放大至街區層級以載入陰影資料。",
      shadowUnavailable: "陰影資料暫時無法取得，請稍後重試。",
      shadowApproximation: "以 OpenStreetMap 標記估算；高度缺漏會採預設值。樹冠、地形及遮蔽物細節可能不完整。",
      sunBelowHorizon: "所選時間太陽在地平線下，沒有日照陰影。",
      locationStatus: {
        ready: "點擊右上角定位按鈕，開始 GPS 即時追蹤。",
        tracking: "GPS 即時定位中；位置會隨移動更新。",
        background: "GPS 仍在更新位置；點擊定位按鈕可重新置中。",
        unavailable: "GPS 無法使用；請檢查裝置支援、位置權限與安全連線。",
      },
      shadeAttribution: "建物／樹木資料 © OpenStreetMap contributors",
      moreShade: "建物陰影",
      partialShade: "樹木陰影",
      coolingPoints: "涼適點",
      toilets: "公廁",
      water: "飲水機",
      shadow: "建物與樹木陰影",
      layers: "地圖圖層",
      closeLayers: "關閉圖層選單",
      mapLayers: "圖層",
      mapData: "涼適點／公廁：本機資料集；步行路線：Valhalla / OpenStreetMap",
    }
    : {
      pickOrigin: "Click the map to choose the origin",
      pickDestination: "Click the map to choose the destination",
      cancel: "Cancel",
      shadeMap: "ShadeMap live shade",
      facilities: "Facilities & solar shadows",
      chooseSource: "Choose map source",
      partialData: "Some location data failed to load",
      loadingData: "Loading location data…",
      shadeDemo: "Building & tree shadow estimate",
      nonLive: "Estimated",
      shadeSource: "View original ShadeMap",
      choosePeriod: "Choose shadow date and time",
      date: "Date",
      time: "Time",
      shadowLoading: "Loading buildings and trees in this map view…",
      shadowReady: (buildings: number, trees: number, estimated: number) =>
        `${buildings} buildings · ${trees} trees · ${estimated} estimated heights`,
      shadowEmpty: "No building or tree data found in this area.",
      shadowZoom: "Zoom in to street level to load shadow data.",
      shadowUnavailable: "Shadow data is temporarily unavailable. Try again later.",
      shadowApproximation: "Estimated from OpenStreetMap tags. Missing heights use defaults; canopy, terrain, and other obstructions may be incomplete.",
      sunBelowHorizon: "The sun is below the horizon at the selected time.",
      locationStatus: {
        ready: "Select the location button at the top right to start live GPS tracking.",
        tracking: "Live GPS tracking is on; your position updates as you move.",
        background: "GPS still updates your position; select the location button to recenter.",
        unavailable: "GPS is unavailable. Check device support, location permission, and secure connection.",
      },
      shadeAttribution: "Building / tree data © OpenStreetMap contributors",
      moreShade: "Building shadows",
      partialShade: "Tree shadows",
      coolingPoints: "Cooling places",
      toilets: "Public toilets",
      water: "Water stations",
      shadow: "Building & tree shadows",
      layers: "Map layers",
      closeLayers: "Close layer menu",
      mapLayers: "Layers",
      mapData: "Cooling places / toilets: local datasets; walking routes: Valhalla / OpenStreetMap",
    };
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const mapPickTargetRef = useRef(mapPickTarget);
  const languageRef = useRef(language);
  const onMapLocationPickRef = useRef(onMapLocationPick);
  const onShadowDateTimeChangeRef = useRef(onShadowDateTimeChange);
  const [facilities, setFacilities] = useState<CoolingFacility[]>([]);
  const [publicToilets, setPublicToilets] = useState<PublicToilet[]>([]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [shadowsVisible, setShadowsVisible] = useState(true);
  const [shadowDate, setShadowDate] = useState("");
  const [shadowTime, setShadowTime] = useState("");
  const [mapCenter, setMapCenter] = useState({ latitude: 22.99259, longitude: 120.20507 });
  const [shadowObstacles, setShadowObstacles] = useState<ShadowObstacle[]>([]);
  const [shadowStatus, setShadowStatus] = useState<
    "loading" | "ready" | "empty" | "zoom" | "unavailable"
  >("loading");
  const [shadowViewRevision, setShadowViewRevision] = useState(0);
  const [layers, setLayers] = useState<FacilityLayers>({
    cooling: true,
    water: true,
    publicToilets: true,
  });
  const [mapLoaded, setMapLoaded] = useState(false);
  const [dataError, setDataError] = useState("");
  const [toiletDataError, setToiletDataError] = useState("");
  const [tileError, setTileError] = useState(false);
  const [geolocationStatus, setGeolocationStatus] = useState<GeolocationStatus>("ready");

  useEffect(() => {
    mapPickTargetRef.current = mapPickTarget;
    onMapLocationPickRef.current = onMapLocationPick;
    onShadowDateTimeChangeRef.current = onShadowDateTimeChange;
    if (mapRef.current) {
      mapRef.current.getCanvas().style.cursor = mapPickTarget ? "crosshair" : "";
    }
  }, [mapPickTarget, onMapLocationPick, onShadowDateTimeChange]);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const current = getTaiwanDateTime(new Date());
      setShadowDate(current.date);
      setShadowTime(current.time);
      onShadowDateTimeChangeRef.current(current.date, current.time);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const updateShadowDateTime = (date: string, time: string) => {
    setShadowDate(date);
    setShadowTime(time);
    onShadowDateTimeChange(date, time);
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!mapLoaded || !map) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;

    const loadShadowObstacles = async () => {
      const bounds = map.getBounds();
      const south = bounds.getSouth();
      const west = bounds.getWest();
      const north = bounds.getNorth();
      const east = bounds.getEast();
      if (map.getZoom() < 14 || north - south > 0.04 || east - west > 0.04) {
        controller?.abort();
        setShadowObstacles([]);
        setShadowStatus("zoom");
        return;
      }

      controller?.abort();
      controller = new AbortController();
      setShadowStatus("loading");
      const query = new URLSearchParams({
        south: south.toFixed(5),
        west: west.toFixed(5),
        north: north.toFixed(5),
        east: east.toFixed(5),
      });

      try {
        const response = await fetch(`/api/shadows?${query}`, {
          signal: controller.signal,
        });
        const payload: unknown = await response.json();
        if (!response.ok || !isShadowResponse(payload)) {
          throw new Error("Shadow data request returned an invalid response.");
        }
        setShadowObstacles(payload.features);
        setShadowStatus(payload.features.length > 0 ? "ready" : "empty");
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.error("Could not load building and tree shadow data:", error);
        setShadowObstacles([]);
        setShadowStatus("unavailable");
      }
    };

    const scheduleLoad = () => {
      const center = map.getCenter();
      setMapCenter({ latitude: center.lat, longitude: center.lng });
      setShadowViewRevision((revision) => revision + 1);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void loadShadowObstacles(), 450);
    };

    map.on("moveend", scheduleLoad);
    void loadShadowObstacles();
    return () => {
      if (timer) clearTimeout(timer);
      controller?.abort();
      map.off("moveend", scheduleLoad);
    };
  }, [mapLoaded]);

  useEffect(() => {
    const container = mapContainer.current;
    if (!container) return;

    maplibregl.setWorkerUrl(workerUrl);
    let cancelled = false;
    const map = new maplibregl.Map({
      container,
      center: [120.20507, 22.99259],
      zoom: 15,
      maxZoom: 19,
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap contributors",
          },
        },
        layers: [{ id: "osm", type: "raster", source: "osm" }],
      },
    });

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    const geolocateControl = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true, maximumAge: 5_000, timeout: 10_000 },
      trackUserLocation: true,
      showUserLocation: true,
      showAccuracyCircle: true,
    });
    geolocateControl.on("trackuserlocationstart", () => setGeolocationStatus("tracking"));
    geolocateControl.on("trackuserlocationend", () => setGeolocationStatus("background"));
    geolocateControl.on("userlocationlostfocus", () => setGeolocationStatus("background"));
    geolocateControl.on("userlocationfocus", () => setGeolocationStatus("tracking"));
    geolocateControl.on("error", () => setGeolocationStatus("unavailable"));
    map.addControl(geolocateControl, "top-right");

    map.on("load", () => {
      if (cancelled) return;
      if (!navigator.geolocation) setGeolocationStatus("unavailable");
      if (navigator.permissions) {
        void navigator.permissions.query({ name: "geolocation" }).then((permission) => {
          if (!cancelled && permission.state === "denied") {
            setGeolocationStatus("unavailable");
          }
        }).catch(() => {
          if (!cancelled && !navigator.geolocation) setGeolocationStatus("unavailable");
        });
      }
      const center = map.getCenter();
      setMapCenter({ latitude: center.lat, longitude: center.lng });

      map.addSource("cooling-facilities", {
        type: "geojson",
        data: EMPTY_FEATURES,
      });
      map.addSource("public-toilets", {
        type: "geojson",
        data: EMPTY_TOILETS,
      });
      map.addSource("walking-route", {
        type: "geojson",
        data: EMPTY_ROUTE,
      });
      map.addSource("route-rest-stops", {
        type: "geojson",
        data: EMPTY_ROUTE_STOPS,
      });
      map.addSource("route-endpoints", {
        type: "geojson",
        data: EMPTY_ROUTE_ENDPOINTS,
      });
      map.addSource("solar-shadows", {
        type: "geojson",
        data: EMPTY_SHADOWS,
      });
      map.addLayer({
        id: "solar-shadow-fill",
        type: "fill",
        source: "solar-shadows",
        paint: {
          "fill-color": [
            "match",
            ["get", "kind"],
            "tree",
            "#356b4b",
            "#465466",
          ],
          "fill-opacity": 0.43,
          "fill-outline-color": "#465466",
        },
      });
      map.addLayer({
        id: "walking-route-casing",
        type: "line",
        source: "walking-route",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": 9,
        },
      });
      map.addLayer({
        id: "walking-route-line",
        type: "line",
        source: "walking-route",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#2563eb",
          "line-width": 5,
        },
      });
      map.addLayer({
        id: "cooling-facility-points",
        type: "circle",
        source: "cooling-facilities",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 5, 14, 8],
          "circle-color": "#2d72db",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      map.addLayer({
        id: "public-toilet-points",
        type: "circle",
        source: "public-toilets",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 4, 14, 7],
          "circle-color": "#d65a57",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      map.addLayer({
        id: "route-rest-stop-points",
        type: "circle",
        source: "route-rest-stops",
        paint: {
          "circle-radius": 11,
          "circle-color": "#1687a4",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 3,
        },
      });
      map.addLayer({
        id: "route-endpoint-points",
        type: "circle",
        source: "route-endpoints",
        paint: {
          "circle-radius": 9,
          "circle-color": [
            "match",
            ["get", "role"],
            "origin",
            "#2d72db",
            "#e58835",
          ],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 3,
        },
      });
      map.on("click", (event) => {
        const target = mapPickTargetRef.current;
        if (target) {
          onMapLocationPickRef.current(target, event.lngLat.lng, event.lngLat.lat);
        }
      });
      map.on("click", "route-endpoint-points", (event: MapLayerMouseEvent) => {
        const name = event.features?.[0]?.properties?.name;
        if (typeof name !== "string") return;

        new maplibregl.Popup({ offset: 12 })
          .setLngLat(event.lngLat)
          .setText(name)
          .addTo(map);
      });
      map.on("click", "cooling-facility-points", (event: MapLayerMouseEvent) => {
        const facility = event.features?.[0]?.properties as CoolingFacility | undefined;
        if (!facility) return;

        new maplibregl.Popup({ offset: 10 })
          .setLngLat(event.lngLat)
          .setDOMContent(createFacilityPopup(facility, languageRef.current))
          .addTo(map);
      });
      map.on("click", "public-toilet-points", (event: MapLayerMouseEvent) => {
        const toilet = event.features?.[0]?.properties as PublicToilet | undefined;
        if (!toilet) return;

        new maplibregl.Popup({ offset: 10 })
          .setLngLat(event.lngLat)
          .setDOMContent(createToiletPopup(toilet, languageRef.current))
          .addTo(map);
      });
      map.on("click", "route-rest-stop-points", (event: MapLayerMouseEvent) => {
        const name = event.features?.[0]?.properties?.name;
        if (typeof name !== "string") return;

        new maplibregl.Popup({ offset: 12 })
          .setLngLat(event.lngLat)
          .setText(name)
          .addTo(map);
      });
      map.on("mouseenter", "cooling-facility-points", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseenter", "public-toilet-points", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "cooling-facility-points", () => {
        map.getCanvas().style.cursor = "";
      });
      map.on("mouseleave", "public-toilet-points", () => {
        map.getCanvas().style.cursor = "";
      });
      setMapLoaded(true);
    });

    map.on("error", (event) => {
      if (!event.error.message.toLowerCase().includes("abort")) setTileError(true);
    });

    fetch("/Preview_Data.csv")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((text) => {
        const parsed = parseFacilities(text);
        if (parsed.length === 0) {
          throw new Error("CSV 中沒有可用的涼適點座標資料。");
        }
        if (!cancelled) setFacilities(parsed);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDataError(error instanceof Error ? error.message : "無法讀取涼適點資料。");
        }
      });

    fetch("/fac_p_07.csv")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((text) => {
        const parsed = parsePublicToilets(text);
        if (parsed.length === 0) throw new Error("公廁資料中沒有有效座標。");
        if (!cancelled) setPublicToilets(parsed);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setToiletDataError(error instanceof Error ? error.message : "無法讀取公廁資料。");
        }
      });

    return () => {
      cancelled = true;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("cooling-facilities") as GeoJSONSource | undefined;
    if (!mapLoaded || !map || !source) return;

    const visibleFacilities = facilities.filter((facility) =>
      (layers.cooling && Boolean(facility.coolingType || facility.stationType))
      || (layers.water && facility.waterDispenser),
    );
    source.setData(toFeatureCollection(visibleFacilities));
  }, [facilities, layers, mapLoaded]);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("public-toilets") as GeoJSONSource | undefined;
    if (!mapLoaded || !source) return;

    source.setData(toToiletFeatureCollection(layers.publicToilets ? publicToilets : []));
  }, [layers.publicToilets, mapLoaded, publicToilets]);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("solar-shadows") as GeoJSONSource | undefined;
    if (!mapLoaded || !map || !source) return;

    const date = new Date(`${shadowDate}T${shadowTime}:00+08:00`);
    if (Number.isNaN(date.getTime())) {
      source.setData(EMPTY_SHADOWS);
      return;
    }
    const center = map.getCenter();
    const solarPosition = getSolarPosition(date, center.lat, center.lng);
    const isSunBelowHorizon = solarPosition.elevationDegrees <= 3;
    const shadows = shadowsVisible && !isSunBelowHorizon
      ? createShadowFeatureCollection(
        shadowObstacles,
        center.lat,
        solarPosition.azimuthDegrees,
        solarPosition.elevationDegrees,
      )
      : EMPTY_SHADOWS;
    source.setData(shadows);
  }, [mapLoaded, shadowDate, shadowObstacles, shadowTime, shadowsVisible, shadowViewRevision]);

  useEffect(() => {
    mapRef.current?.resize();
  }, [mapView]);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("walking-route") as GeoJSONSource | undefined;
    if (!mapLoaded || !map || !source) return;

    source.setData(toRouteFeatureCollection(routeCoordinates));
    if (!routeCoordinates || routeCoordinates.length < 2) return;

    const bounds = new maplibregl.LngLatBounds(routeCoordinates[0], routeCoordinates[0]);
    routeCoordinates.slice(1).forEach((coordinate) => bounds.extend(coordinate));
    map.fitBounds(bounds, { padding: 90, maxZoom: 16, duration: 500 });
  }, [mapLoaded, routeCoordinates]);

  useEffect(() => {
    const source = mapRef.current?.getSource("route-rest-stops") as GeoJSONSource | undefined;
    if (!mapLoaded || !source) return;

    source.setData(toRouteStopFeatureCollection(routeStops));
  }, [mapLoaded, routeStops]);

  useEffect(() => {
    const source = mapRef.current?.getSource("route-endpoints") as GeoJSONSource | undefined;
    if (!mapLoaded || !source) return;

    source.setData(toRouteEndpointFeatureCollection(origin, destination));
  }, [destination, mapLoaded, origin]);

  useEffect(() => {
    if (!mapLoaded || !focusedLocation) return;
    mapRef.current?.flyTo({
      center: [focusedLocation.longitude, focusedLocation.latitude],
      zoom: 15,
      duration: 450,
    });
  }, [focusedLocation, mapLoaded]);

  const toggleLayer = (key: keyof FacilityLayers) => {
    setLayers((current) => ({ ...current, [key]: !current[key] }));
  };
  const buildingCount = shadowObstacles.filter(
    (obstacle) => obstacle.properties.kind === "building",
  ).length;
  const treeCount = shadowObstacles.length - buildingCount;
  const estimatedHeightCount = shadowObstacles.filter(
    (obstacle) => obstacle.properties.heightEstimated,
  ).length;
  const selectedDate = new Date(`${shadowDate}T${shadowTime}:00+08:00`);
  const selectedSolarPosition = !Number.isNaN(selectedDate.getTime())
    ? getSolarPosition(selectedDate, mapCenter.latitude, mapCenter.longitude)
    : null;
  const selectedTimeHasNoSun = selectedSolarPosition !== null
    && selectedSolarPosition.elevationDegrees <= 3;

  return (
    <div className="map-area">
      <div
        className={`map-canvas${mapView === "shademap" ? " map-canvas-covered" : ""}`}
        ref={mapContainer}
        aria-label="OpenStreetMap of Taiwan"
      />

      {mapPickTarget && mapView === "facilities" && (
        <div className="map-pick-banner" role="status">
          <span>{mapPickTarget === "origin" ? mapText.pickOrigin : mapText.pickDestination}</span>
          <button type="button" onClick={onCancelMapPick}>{mapText.cancel}</button>
        </div>
      )}

      {mapView === "shademap" && (
        <iframe
          className="shademap-frame"
          src={SHADEMAP_REFERENCE_URL}
          title="ShadeMap 台南即時陰影參考地圖"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      )}

      <div className="map-view-switch" role="group" aria-label={mapText.chooseSource}>
        <button
          type="button"
          className={mapView === "shademap" ? "active" : ""}
          aria-pressed={mapView === "shademap"}
          onClick={() => onMapViewChange("shademap")}
        >
          {mapText.shadeMap}
        </button>
        <button
          type="button"
          className={mapView === "facilities" ? "active" : ""}
          aria-pressed={mapView === "facilities"}
          onClick={() => onMapViewChange("facilities")}
        >
          {mapText.facilities}
        </button>
      </div>

      {mapView === "facilities" && (
        <p
          className={`gps-status${geolocationStatus === "unavailable" ? " unavailable" : ""}`}
          role="status"
        >
          {mapText.locationStatus[geolocationStatus]}
        </p>
      )}

      {mapView === "facilities" && (
        <>
          <div className="map-info-card">
            <div className="map-info-icon"><MapPin size={17} /></div>
            <div>
              <strong>OpenStreetMap</strong>
              <span>
                {dataError || toiletDataError
                  ? mapText.partialData
                  : facilities.length > 0 && publicToilets.length > 0
                    ? language === "zh"
                      ? `${facilities.length} 個涼適點 · ${publicToilets.length} 個公廁`
                      : `${facilities.length} cooling places · ${publicToilets.length} public toilets`
                    : mapText.loadingData}
              </span>
            </div>
          </div>

          {shadowsVisible && (
            <div className="shade-demo-panel">
              <div className="shade-demo-heading">
                <Umbrella size={15} />
                <strong>{mapText.shadeDemo}</strong>
                <span>{mapText.nonLive}</span>
              </div>
              <div className="shade-datetime-controls" role="group" aria-label={mapText.choosePeriod}>
                <label>
                  <span>{mapText.date}</span>
                  <input
                    type="date"
                    value={shadowDate}
                    onChange={(event) => updateShadowDateTime(event.target.value, shadowTime)}
                    aria-label={mapText.date}
                  />
                </label>
                <label>
                  <span>{mapText.time}</span>
                  <input
                    type="time"
                    value={shadowTime}
                    onChange={(event) => updateShadowDateTime(shadowDate, event.target.value)}
                    aria-label={mapText.time}
                  />
                </label>
              </div>
              <p className={`shadow-data-status${shadowStatus === "unavailable" ? " error" : ""}`} role="status">
                {shadowStatus === "loading" && mapText.shadowLoading}
                {shadowStatus === "ready"
                  && mapText.shadowReady(buildingCount, treeCount, estimatedHeightCount)}
                {shadowStatus === "empty" && mapText.shadowEmpty}
                {shadowStatus === "zoom" && mapText.shadowZoom}
                {shadowStatus === "unavailable" && mapText.shadowUnavailable}
              </p>
              {selectedTimeHasNoSun && (
                <p className="shadow-data-status">{mapText.sunBelowHorizon}</p>
              )}
              <p className="shadow-data-disclaimer">{mapText.shadowApproximation}</p>
              <a
                className="shade-source-link"
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
              >
                {mapText.shadeAttribution}
              </a>
              <div className="shade-legend">
                <span><i className="shade-swatch shade-high" />{mapText.moreShade}</span>
                <span><i className="shade-swatch shade-partial" />{mapText.partialShade}</span>
              </div>
            </div>
          )}

          {(dataError || toiletDataError || tileError) && (
            <div className="map-error" role="status">
              {dataError && <p>無法載入涼適點：{dataError}</p>}
              {toiletDataError && <p>無法載入公廁資料：{toiletDataError}</p>}
              {tileError && <p>載入 OSM 地圖時發生錯誤，請檢查網路連線。</p>}
            </div>
          )}

          <div className="layers-wrap">
            {layersOpen && (
              <div className="layer-menu">
                <div className="layer-menu-heading">
                  <strong>{mapText.layers}</strong>
                  <button onClick={() => setLayersOpen(false)} aria-label={mapText.closeLayers}><X size={16} /></button>
                </div>
                <button className={layers.cooling ? "active" : ""} onClick={() => toggleLayer("cooling")}>
                  <MapPin size={17} /> {mapText.coolingPoints} <span />
                </button>
                <button
                  className={shadowsVisible ? "active" : ""}
                  onClick={() => setShadowsVisible((visible) => !visible)}
                  aria-pressed={shadowsVisible}
                >
                  <Umbrella size={17} /> {mapText.shadow} <span />
                </button>
                <button className={layers.water ? "active" : ""} onClick={() => toggleLayer("water")}>
                  <Droplets size={17} /> {mapText.water} <span />
                </button>
                <button
                  className={layers.publicToilets ? "active" : ""}
                  onClick={() => toggleLayer("publicToilets")}
                  aria-pressed={layers.publicToilets}
                >
                  <Accessibility size={17} /> {mapText.toilets} <span />
                </button>
              </div>
            )}
            <button className="layers-button" onClick={() => setLayersOpen((open) => !open)}>
              <Layers3 size={18} /> {mapText.mapLayers}
            </button>
          </div>

          <div className="map-attribution-note">{mapText.mapData}</div>
        </>
      )}
    </div>
  );
}
