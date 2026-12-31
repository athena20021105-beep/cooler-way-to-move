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
import { DEMO_SHADOWS, type ShadePeriod } from "@/lib/shadeDemo";
import { parseCsv } from "@/lib/csv";
import type { RouteCoordinate, RouteLocation } from "@/lib/routing";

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

const SHADE_PERIODS: { id: ShadePeriod; label: string }[] = [
  { id: "morning", label: "11:15" },
  { id: "midday", label: "13:00" },
  { id: "afternoon", label: "16:00" },
];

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
}: MapViewProps) {
  const mapText = language === "zh"
    ? {
      pickOrigin: "點擊地圖選擇起點",
      pickDestination: "點擊地圖選擇目的地",
      cancel: "取消",
      shadeMap: "ShadeMap 實際陰影",
      facilities: "站點與示意陰影",
      chooseSource: "選擇地圖來源",
      partialData: "部分地點資料載入失敗",
      loadingData: "正在載入地點資料…",
      shadeDemo: "陰影示意",
      nonLive: "非即時資料",
      shadeSource: "參考 ShadeMap 原始視角",
      choosePeriod: "選擇陰影時段",
      moreShade: "較多遮蔭",
      partialShade: "部分遮蔭",
      coolingPoints: "涼適點",
      toilets: "公廁",
      water: "飲水機",
      shadow: "陰影示意",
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
      facilities: "Facilities & demo shade",
      chooseSource: "Choose map source",
      partialData: "Some location data failed to load",
      loadingData: "Loading location data…",
      shadeDemo: "Shade preview",
      nonLive: "Demo data",
      shadeSource: "View original ShadeMap",
      choosePeriod: "Choose shade period",
      moreShade: "More shade",
      partialShade: "Partial shade",
      coolingPoints: "Cooling places",
      toilets: "Public toilets",
      water: "Water stations",
      shadow: "Shade preview",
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
  const [facilities, setFacilities] = useState<CoolingFacility[]>([]);
  const [publicToilets, setPublicToilets] = useState<PublicToilet[]>([]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [shadowsVisible, setShadowsVisible] = useState(true);
  const [shadowPeriod, setShadowPeriod] = useState<ShadePeriod>("morning");
  const [layers, setLayers] = useState<FacilityLayers>({
    cooling: true,
    water: true,
    publicToilets: true,
  });
  const [mapLoaded, setMapLoaded] = useState(false);
  const [dataError, setDataError] = useState("");
  const [toiletDataError, setToiletDataError] = useState("");
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    mapPickTargetRef.current = mapPickTarget;
    onMapLocationPickRef.current = onMapLocationPick;
    if (mapRef.current) {
      mapRef.current.getCanvas().style.cursor = mapPickTarget ? "crosshair" : "";
    }
  }, [mapPickTarget, onMapLocationPick]);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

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
    map.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
      }),
      "top-right",
    );

    map.on("load", () => {
      if (cancelled) return;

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
      map.addSource("demo-shadows", {
        type: "geojson",
        data: DEMO_SHADOWS,
      });
      map.addLayer({
        id: "demo-shadow-fill",
        type: "fill",
        source: "demo-shadows",
        filter: ["==", ["get", "period"], "midday"],
        paint: {
          "fill-color": [
            "match",
            ["get", "level"],
            "high",
            "#465466",
            "partial",
            "#758397",
            "#465466",
          ],
          "fill-opacity": 0.48,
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
    if (!mapLoaded || !map || !map.getLayer("demo-shadow-fill")) return;

    map.setFilter("demo-shadow-fill", ["==", ["get", "period"], shadowPeriod]);
    map.setLayoutProperty("demo-shadow-fill", "visibility", shadowsVisible ? "visible" : "none");
  }, [mapLoaded, shadowPeriod, shadowsVisible]);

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
              <a
                className="shade-source-link"
                href={SHADEMAP_REFERENCE_URL}
                target="_blank"
                rel="noreferrer"
              >
                {mapText.shadeSource}
              </a>
              <div className="shade-time-options" role="group" aria-label={mapText.choosePeriod}>
                {SHADE_PERIODS.map((period) => (
                  <button
                    key={period.id}
                    type="button"
                    aria-pressed={shadowPeriod === period.id}
                    className={shadowPeriod === period.id ? "active" : ""}
                    onClick={() => setShadowPeriod(period.id)}
                  >
                    {period.label}
                  </button>
                ))}
              </div>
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
