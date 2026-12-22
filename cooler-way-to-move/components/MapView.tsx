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

type FacilityLayers = {
  cooling: boolean;
  water: boolean;
  restroom: boolean;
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

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((value) => value.length > 0)) rows.push(row);
  }

  return rows;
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

function addPopupLine(container: HTMLElement, label: string, value: string) {
  if (!value) return;
  const line = document.createElement("p");
  line.className = "facility-popup-line";
  line.textContent = `${label}：${value}`;
  container.append(line);
}

function createFacilityPopup(facility: CoolingFacility): HTMLElement {
  const content = document.createElement("div");
  content.className = "facility-popup";
  const title = document.createElement("strong");
  title.textContent = facility.name;
  content.append(title);
  addPopupLine(content, "行政區", facility.district);
  addPopupLine(content, "地址", facility.address);
  addPopupLine(content, "營業時間", facility.openingHours);
  addPopupLine(content, "類型", facility.stationType || facility.coolingType);
  const amenities = [
    facility.airConditioning && "冷氣",
    facility.restroom && "廁所",
    facility.waterDispenser && "飲水機",
    facility.accessible && "無障礙",
  ].filter(Boolean);
  addPopupLine(content, "設施", amenities.join("、"));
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

export default function MapView() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapView, setMapView] = useState<"shademap" | "facilities">("shademap");
  const [facilities, setFacilities] = useState<CoolingFacility[]>([]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [shadowsVisible, setShadowsVisible] = useState(true);
  const [shadowPeriod, setShadowPeriod] = useState<ShadePeriod>("morning");
  const [layers, setLayers] = useState<FacilityLayers>({
    cooling: true,
    water: true,
    restroom: true,
  });
  const [mapLoaded, setMapLoaded] = useState(false);
  const [dataError, setDataError] = useState("");
  const [tileError, setTileError] = useState(false);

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
      map.on("click", "cooling-facility-points", (event: MapLayerMouseEvent) => {
        const facility = event.features?.[0]?.properties as CoolingFacility | undefined;
        if (!facility) return;

        new maplibregl.Popup({ offset: 10 })
          .setLngLat(event.lngLat)
          .setDOMContent(createFacilityPopup(facility))
          .addTo(map);
      });
      map.on("mouseenter", "cooling-facility-points", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "cooling-facility-points", () => {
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
      || (layers.water && facility.waterDispenser)
      || (layers.restroom && facility.restroom),
    );
    source.setData(toFeatureCollection(visibleFacilities));

  }, [facilities, layers, mapLoaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapLoaded || !map || !map.getLayer("demo-shadow-fill")) return;

    map.setFilter("demo-shadow-fill", ["==", ["get", "period"], shadowPeriod]);
    map.setLayoutProperty("demo-shadow-fill", "visibility", shadowsVisible ? "visible" : "none");
  }, [mapLoaded, shadowPeriod, shadowsVisible]);

  useEffect(() => {
    mapRef.current?.resize();
  }, [mapView]);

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

      {mapView === "shademap" && (
        <iframe
          className="shademap-frame"
          src={SHADEMAP_REFERENCE_URL}
          title="ShadeMap 台南即時陰影參考地圖"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      )}

      <div className="map-view-switch" role="group" aria-label="選擇地圖來源">
        <button
          type="button"
          className={mapView === "shademap" ? "active" : ""}
          aria-pressed={mapView === "shademap"}
          onClick={() => setMapView("shademap")}
        >
          ShadeMap 實際陰影
        </button>
        <button
          type="button"
          className={mapView === "facilities" ? "active" : ""}
          aria-pressed={mapView === "facilities"}
          onClick={() => setMapView("facilities")}
        >
          站點與示意陰影
        </button>
      </div>

      {mapView === "facilities" && (
        <>
          <div className="map-info-card">
            <div className="map-info-icon"><MapPin size={17} /></div>
            <div>
              <strong>OpenStreetMap</strong>
              <span>
                {dataError
                  ? "涼適點資料載入失敗"
                  : facilities.length > 0
                    ? `${facilities.length} 個全台涼適點`
                    : "正在載入涼適點…"}
              </span>
            </div>
          </div>

          {shadowsVisible && (
            <div className="shade-demo-panel">
              <div className="shade-demo-heading">
                <Umbrella size={15} />
                <strong>陰影示意</strong>
                <span>非即時資料</span>
              </div>
              <a
                className="shade-source-link"
                href={SHADEMAP_REFERENCE_URL}
                target="_blank"
                rel="noreferrer"
              >
                參考 ShadeMap 原始視角
              </a>
              <div className="shade-time-options" role="group" aria-label="選擇陰影時段">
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
                <span><i className="shade-swatch shade-high" />較多遮蔭</span>
                <span><i className="shade-swatch shade-partial" />部分遮蔭</span>
              </div>
            </div>
          )}

          {(dataError || tileError) && (
            <div className="map-error" role="status">
              {dataError && <p>無法載入涼適點：{dataError}</p>}
              {tileError && <p>載入 OSM 地圖時發生錯誤，請檢查網路連線。</p>}
            </div>
          )}

          <div className="layers-wrap">
            {layersOpen && (
              <div className="layer-menu">
                <div className="layer-menu-heading">
                  <strong>地圖圖層</strong>
                  <button onClick={() => setLayersOpen(false)} aria-label="關閉圖層選單"><X size={16} /></button>
                </div>
                <button className={layers.cooling ? "active" : ""} onClick={() => toggleLayer("cooling")}>
                  <MapPin size={17} /> 涼適點 <span />
                </button>
                <button
                  className={shadowsVisible ? "active" : ""}
                  onClick={() => setShadowsVisible((visible) => !visible)}
                  aria-pressed={shadowsVisible}
                >
                  <Umbrella size={17} /> 陰影示意 <span />
                </button>
                <button className={layers.water ? "active" : ""} onClick={() => toggleLayer("water")}>
                  <Droplets size={17} /> 飲水機 <span />
                </button>
                <button className={layers.restroom ? "active" : ""} onClick={() => toggleLayer("restroom")}>
                  <Accessibility size={17} /> 廁所 <span />
                </button>
              </div>
            )}
            <button className="layers-button" onClick={() => setLayersOpen((open) => !open)}>
              <Layers3 size={18} /> 圖層
            </button>
          </div>

          <div className="map-attribution-note">涼適點資料：環境部 Cool Map；陰影為示意資料</div>
        </>
      )}
    </div>
  );
}
