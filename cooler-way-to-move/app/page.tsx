"use client";

import { type FormEvent, useState } from "react";
import {
  CloudSun,
  ChevronDown,
  CircleUserRound,
  Clock3,
  Droplets,
  Footprints,
  Heart,
  House,
  Languages,
  MapPin,
  Menu,
  Navigation,
  Plus,
  Search,
  Sparkles,
  Settings2,
  Sun,
  Trash2,
} from "lucide-react";
import MapView, { type MapViewMode } from "@/components/MapView";
import {
  getClosestRoutePosition,
  getRouteApiError,
  isRestStopRecommendationResult,
  isWalkingRouteResult,
  type RestStopRecommendation,
  type RouteCoordinate,
  type RouteLocation,
  type WalkingRouteResult,
} from "@/lib/routing";

const MIN_REST_STOP_DURATION_SECONDS = 30 * 60;
const MAX_AI_REST_STOPS = 2;
const MAX_ROUTE_LOCATIONS = 5;
const MAX_REST_STOP_ROUTE_DISTANCE_METERS = 200_000;
const MAX_REST_STOP_ROUTE_DURATION_SECONDS = 24 * 60 * 60;

type MapPickTarget = "origin" | "destination";
type PlaceSearchResult = RouteLocation & { displayName: string };

const routePlaces: RouteLocation[] = [
  { id: "tainan-station", name: "Tainan Station", latitude: 22.9975, longitude: 120.2123 },
  { id: "chihkan-tower", name: "Chihkan Tower", latitude: 22.9975, longitude: 120.2028 },
  { id: "tainan-art-museum", name: "Tainan Art Museum", latitude: 22.9909, longitude: 120.2043 },
  { id: "lin-department-store", name: "Lin Department Store", latitude: 22.9933, longitude: 120.2023 },
  { id: "hayashi-department-store", name: "Hayashi Department Store", latitude: 22.99259, longitude: 120.20507 },
];

function formatDistance(distanceMeters: number): string {
  return distanceMeters >= 1000
    ? `${(distanceMeters / 1000).toFixed(1)} km`
    : `${Math.round(distanceMeters)} m`;
}

function formatDuration(durationSeconds: number): string {
  return `${Math.max(1, Math.round(durationSeconds / 60))} min`;
}

function getGoogleMapsDirectionsUrl(waypoints: RouteLocation[]): string {
  const [origin, ...remaining] = waypoints;
  const destination = remaining.pop();
  if (!origin || !destination) return "https://www.google.com/maps";

  const params = new URLSearchParams({
    api: "1",
    origin: `${origin.latitude},${origin.longitude}`,
    destination: `${destination.latitude},${destination.longitude}`,
    travelmode: "walking",
  });
  if (remaining.length > 0) {
    params.set(
      "waypoints",
      remaining.map((place) => `${place.latitude},${place.longitude}`).join("|"),
    );
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function orderStopsAlongRoute(
  coordinates: RouteCoordinate[] | null,
  stops: RouteLocation[],
): RouteLocation[] {
  if (!coordinates || coordinates.length < 2) return stops;
  return [...stops].sort((first, second) => {
    const firstPosition = getClosestRoutePosition(
      [first.longitude, first.latitude],
      coordinates,
    ).alongRouteMeters;
    const secondPosition = getClosestRoutePosition(
      [second.longitude, second.latitude],
      coordinates,
    ).alongRouteMeters;
    return firstPosition - secondPosition;
  });
}

async function requestWalkingRoute(locations: RouteLocation[]): Promise<WalkingRouteResult> {
  const response = await fetch("/api/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      locations: locations.map((place) => ({
        lat: place.latitude,
        lon: place.longitude,
      })),
    }),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error(getRouteApiError(payload) ?? "無法計算步行路線。");
  }
  if (!isWalkingRouteResult(payload)) {
    throw new Error("路線服務回傳的資料格式無效。");
  }
  return payload;
}

async function requestRestStopRecommendations(
  route: WalkingRouteResult,
  locations: RouteLocation[],
  maxStops: number,
  excludedStopIds: string[],
): Promise<RestStopRecommendation[]> {
  const response = await fetch("/api/rest-stops", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      coordinates: route.coordinates,
      distanceMeters: route.distanceMeters,
      durationSeconds: route.durationSeconds,
      locations,
      maxStops,
      excludedStopIds,
    }),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error(getRouteApiError(payload) ?? "無法推薦中途休息點。");
  }
  if (
    !isRestStopRecommendationResult(payload)
    || payload.stops.length > maxStops
  ) {
    throw new Error("AI 休息點服務回傳的資料格式無效。");
  }
  return payload.stops;
}

function isPlaceSearchResponse(value: unknown): value is { places: PlaceSearchResult[] } {
  if (typeof value !== "object" || value === null) return false;
  const places = (value as Record<string, unknown>).places;
  if (!Array.isArray(places)) return false;

  return places.every((place) => {
    if (typeof place !== "object" || place === null) return false;
    const candidate = place as Record<string, unknown>;
    return typeof candidate.id === "string"
      && typeof candidate.name === "string"
      && candidate.name.length > 0
      && typeof candidate.displayName === "string"
      && candidate.displayName.length > 0
      && typeof candidate.latitude === "number"
      && Number.isFinite(candidate.latitude)
      && candidate.latitude >= -90
      && candidate.latitude <= 90
      && typeof candidate.longitude === "number"
      && Number.isFinite(candidate.longitude)
      && candidate.longitude >= -180
      && candidate.longitude <= 180;
  });
}

export default function Home() {
  const [mapView, setMapView] = useState<MapViewMode>("facilities");
  const [originId, setOriginId] = useState("tainan-station");
  const [destinationId, setDestinationId] = useState("hayashi-department-store");
  const [stops, setStops] = useState(["Chihkan Tower"]);
  const [customPlaces, setCustomPlaces] = useState<RouteLocation[]>([]);
  const [focusedLocation, setFocusedLocation] = useState<RouteLocation | null>(null);
  const [mapPickTarget, setMapPickTarget] = useState<MapPickTarget | null>(null);
  const [searchTarget, setSearchTarget] = useState<MapPickTarget>("destination");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [restStops, setRestStops] = useState<RestStopRecommendation[]>([]);
  const [excludedRestStopIds, setExcludedRestStopIds] = useState<string[]>([]);
  const [route, setRoute] = useState<WalkingRouteResult | null>(null);
  const [routeError, setRouteError] = useState("");
  const [routing, setRouting] = useState(false);
  const [routingStatus, setRoutingStatus] = useState("");
  const [restStopMessage, setRestStopMessage] = useState("");

  const availablePlaces = [...routePlaces, ...customPlaces];
  const origin = availablePlaces.find((place) => place.id === originId);
  const destination = availablePlaces.find((place) => place.id === destinationId);
  const selectedStops = stops.flatMap((name) => {
    const place = routePlaces.find((candidate) => candidate.name === name);
    return place ? [place] : [];
  });
  const orderedStops = orderStopsAlongRoute(
    route?.coordinates ?? null,
    [...selectedStops, ...restStops],
  );
  const waypoints = origin && destination ? [origin, ...orderedStops, destination] : [];
  const baseWaypoints = origin && destination ? [origin, ...selectedStops, destination] : [];

  const clearRoute = () => {
    setRoute(null);
    setRouteError("");
    setRestStops([]);
    setExcludedRestStopIds([]);
    setRestStopMessage("");
  };

  const searchForPlaces = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query.length < 2) {
      setSearchError("請輸入至少 2 個字元的地點名稱或地址。");
      setSearchResults([]);
      return;
    }

    setSearchingPlaces(true);
    setSearchError("");
    setSearchResults([]);
    try {
      const response = await fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(getRouteApiError(payload) ?? "無法搜尋地點。");
      }
      if (!isPlaceSearchResponse(payload)) {
        throw new Error("地點搜尋服務回傳的資料格式無效。");
      }
      if (payload.places.length === 0) {
        setSearchError("找不到符合的台灣地點，請換個關鍵字再試。");
        return;
      }
      setSearchResults(payload.places);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "搜尋地點時發生錯誤。");
    } finally {
      setSearchingPlaces(false);
    }
  };

  const selectSearchResult = (place: PlaceSearchResult) => {
    setCustomPlaces((current) => current.some((item) => item.id === place.id)
      ? current.map((item) => item.id === place.id ? place : item)
      : [...current, place]);
    if (searchTarget === "origin") {
      setOriginId(place.id);
    } else {
      setDestinationId(place.id);
    }
    setFocusedLocation(place);
    setMapPickTarget(null);
    clearRoute();
  };

  const selectMapLocation = (
    target: MapPickTarget,
    longitude: number,
    latitude: number,
  ) => {
    const place: RouteLocation = {
      id: `map-pin-${crypto.randomUUID()}`,
      name: `Map pin ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
      latitude,
      longitude,
    };
    setCustomPlaces((current) => [...current, place]);
    if (target === "origin") {
      setOriginId(place.id);
    } else {
      setDestinationId(place.id);
    }
    setFocusedLocation(place);
    setMapPickTarget(null);
    clearRoute();
  };

  const addStop = () => {
    if (selectedStops.length + restStops.length >= MAX_ROUTE_LOCATIONS - 2) return;
    const next = routePlaces.find((place) =>
      place.id !== originId
      && place.id !== destinationId
      && !stops.includes(place.name),
    );
    if (next) {
      setStops((current) => [...current, next.name]);
      clearRoute();
    }
  };

  const calculateRoute = async () => {
    if (!origin || !destination || origin.id === destination.id) {
      setRouteError("請選擇不同的起點和目的地。");
      return;
    }

    setRouting(true);
    setRoutingStatus("正在計算步行路線…");
    setRoute(null);
    setRestStops([]);
    setRouteError("");
    setRestStopMessage("");
    setMapView("facilities");
    let hasCalculatedBaseRoute = false;
    try {
      const initialRoute = await requestWalkingRoute(baseWaypoints);
      setRoute(initialRoute);
      hasCalculatedBaseRoute = true;

      if (initialRoute.durationSeconds < MIN_REST_STOP_DURATION_SECONDS) {
        setRestStopMessage("預估步行未達 30 分鐘，暫不自動安排休息點。");
        return;
      }
      if (
        initialRoute.distanceMeters > MAX_REST_STOP_ROUTE_DISTANCE_METERS
        || initialRoute.durationSeconds > MAX_REST_STOP_ROUTE_DURATION_SECONDS
      ) {
        setRestStopMessage("AI 休息點目前僅支援 200 公里或 24 小時內的路線，已保留基本路線。");
        return;
      }
      const maxRestStops = Math.min(
        MAX_AI_REST_STOPS,
        MAX_ROUTE_LOCATIONS - baseWaypoints.length,
      );
      if (maxRestStops === 0) {
        setRestStopMessage("目前路線已達停留點上限，無法再加入 AI 休息點。");
        return;
      }

      setRoutingStatus("正在尋找沿線涼適點…");
      const recommendations = await requestRestStopRecommendations(
        initialRoute,
        baseWaypoints,
        maxRestStops,
        excludedRestStopIds,
      );
      if (recommendations.length === 0) {
        setRestStopMessage("沿線附近沒有合適的涼適點資料，已保留原路線。");
        return;
      }

      setRoutingStatus("正在加入休息點並重新規劃路線…");
      const finalStops = orderStopsAlongRoute(
        initialRoute.coordinates,
        [...selectedStops, ...recommendations],
      );
      const finalRoute = await requestWalkingRoute(
        origin && destination ? [origin, ...finalStops, destination] : baseWaypoints,
      );
      setRestStops(recommendations);
      setRoute(finalRoute);
      setRestStopMessage(`AI 已加入 ${recommendations.length} 個沿線休息點。`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "計算步行路線時發生錯誤。";
      if (hasCalculatedBaseRoute) {
        setRestStopMessage("AI 休息點推薦暫時無法使用，基本路線仍可使用。");
      }
      setRouteError(
        hasCalculatedBaseRoute
          ? `基本路線已計算，但無法完成 AI 休息點推薦：${message}`
          : message,
      );
    } finally {
      setRouting(false);
      setRoutingStatus("");
    }
  };

  const removeRestStop = (id: string) => {
    setRestStops((current) => current.filter((stop) => stop.id !== id));
    setExcludedRestStopIds((current) => current.includes(id) ? current : [...current, id]);
    setRoute(null);
    setRouteError("");
    setRestStopMessage("已移除休息點；重新計算路線後，AI 不會再次推薦此地點。");
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="mobile-menu" aria-label="Open menu"><Menu size={22} /></button>
        <a className="brand" href="#" aria-label="Cooler Way to Move home">
          <span className="brand-mark"><Sun size={23} strokeWidth={2.4} /></span>
          <span className="brand-name">
            <strong>Cooler Way</strong>
            <small>to Move &amp; Fun</small>
          </span>
        </a>

        <nav className="main-nav" aria-label="Main navigation">
          <a className="nav-active" href="#">Plan</a>
          <a href="#">Explore</a>
          <a href="#">My trips</a>
        </nav>

        <div className="header-actions">
          <button className="language-button"><Languages size={18} /><span>EN</span><ChevronDown size={14} /></button>
          <button className="profile-button" aria-label="Open profile"><CircleUserRound size={23} /></button>
        </div>
      </header>

      <section className="workspace">
        <aside className="planning-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Plan your walk</p>
              <h1>Where are we going?</h1>
            </div>
            <button className="icon-button" aria-label="Trip settings"><Settings2 size={18} /></button>
          </div>

          <div className="weather-card" aria-label="Current weather">
            <div className="weather-main">
              <span className="weather-location"><MapPin size={13} /> Tainan</span>
              <strong><CloudSun size={28} /> 32°C</strong>
              <small>Sunny · feels like 35°C</small>
            </div>
            <div className="weather-stats">
              <span><Droplets size={14} /> 58%</span>
              <span><Heart size={14} /> 86 bpm</span>
              <span><Footprints size={14} /> 4,320</span>
            </div>
          </div>

          <div className="route-presets" aria-label="Route preferences">
            <button className="route-preset active" type="button">
              <span className="preset-icon shade"><Sun size={16} /></span>
              <span><strong>Cooler route</strong><small>More shade</small></span>
            </button>
            <button className="route-preset" type="button">
              <span className="preset-icon fast"><Navigation size={16} /></span>
              <span><strong>Fastest</strong><small>Short route</small></span>
            </button>
          </div>

          <div className="route-form">
            <div className="location-row">
              <span className="route-dot start-dot" />
              <div className="location-field">
                <label>Starting point</label>
                <div>
                  <MapPin size={16} />
                  <select
                    value={originId}
                    onChange={(event) => {
                      setOriginId(event.target.value);
                      setMapPickTarget(null);
                      setFocusedLocation(
                        availablePlaces.find((place) => place.id === event.target.value) ?? null,
                      );
                      setStops((current) =>
                        current.filter((name) =>
                          routePlaces.find((place) => place.name === name)?.id !== event.target.value,
                        ),
                      );
                      clearRoute();
                    }}
                    aria-label="Starting point"
                  >
                    {availablePlaces.map((place) => (
                      <option key={place.id} value={place.id} disabled={place.id === destinationId}>
                        {place.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                className="map-pick-button"
                aria-label="在地圖選擇起點"
                onClick={() => {
                  setMapView("facilities");
                  setMapPickTarget("origin");
                }}
              >
                <MapPin size={16} />
              </button>
            </div>

            {stops.map((stop, index) => (
              <div className="location-row stop-row" key={stop}>
                <span className="route-dot stop-dot">{index + 1}</span>
                <div className="location-field">
                  <label>Stop {index + 1}</label>
                  <div>
                    <MapPin size={16} />
                    <select
                      value={stop}
                      onChange={(event) => {
                        setStops((current) =>
                          current.map((item, itemIndex) => itemIndex === index ? event.target.value : item),
                        );
                        clearRoute();
                      }}
                      aria-label={`Stop ${index + 1}`}
                    >
                      {routePlaces
                        .filter((place) => place.id !== originId && place.id !== destinationId)
                        .map((place) => (
                          <option key={place.id} value={place.name}>{place.name}</option>
                        ))}
                    </select>
                  </div>
                  <button
                    className="remove-stop"
                    aria-label={`Remove ${stop}`}
                    onClick={() => {
                      setStops((current) => current.filter((_, itemIndex) => itemIndex !== index));
                      clearRoute();
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}

            <div className="location-row">
              <span className="route-dot end-dot" />
              <div className="location-field">
                <label>Destination</label>
                <div>
                  <MapPin size={16} />
                  <select
                    value={destinationId}
                    onChange={(event) => {
                      setDestinationId(event.target.value);
                      setMapPickTarget(null);
                      setFocusedLocation(
                        availablePlaces.find((place) => place.id === event.target.value) ?? null,
                      );
                      setStops((current) =>
                        current.filter((name) =>
                          routePlaces.find((place) => place.name === name)?.id !== event.target.value,
                        ),
                      );
                      clearRoute();
                    }}
                    aria-label="Destination"
                  >
                    {availablePlaces.map((place) => (
                      <option key={place.id} value={place.id} disabled={place.id === originId}>
                        {place.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                className="map-pick-button"
                aria-label="在地圖選擇目的地"
                onClick={() => {
                  setMapView("facilities");
                  setMapPickTarget("destination");
                }}
              >
                <MapPin size={16} />
              </button>
            </div>

            <form className="place-search" onSubmit={searchForPlaces}>
              <label htmlFor="place-search-query">Search a Taiwan address or place</label>
              <div className="place-search-controls">
                <select
                  aria-label="套用搜尋結果至"
                  value={searchTarget}
                  onChange={(event) =>
                    setSearchTarget(event.target.value === "origin" ? "origin" : "destination")
                  }
                >
                  <option value="destination">目的地</option>
                  <option value="origin">起點</option>
                </select>
                <input
                  id="place-search-query"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="例如：台南安平古堡"
                  maxLength={200}
                />
                <button type="submit" aria-label="搜尋地點" disabled={searchingPlaces}>
                  <Search size={16} />
                </button>
              </div>
              <small className="place-search-attribution">
                搜尋文字會傳送至 OpenStreetMap；請勿輸入私人地址。©{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                  OpenStreetMap
                </a>
                {" · "}
                <a
                  href="https://operations.osmfoundation.org/policies/nominatim/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Nominatim 使用政策
                </a>
              </small>
              {searchingPlaces && <p className="place-search-status">正在搜尋台灣地點…</p>}
              {searchError && <p className="place-search-error" role="status">{searchError}</p>}
              {searchResults.length > 0 && (
                <ul className="place-search-results">
                  {searchResults.map((place) => (
                    <li key={place.id}>
                      <button type="button" onClick={() => selectSearchResult(place)}>
                        <strong>{place.name}</strong>
                        <small>{place.displayName}</small>
                        <span>設為{searchTarget === "origin" ? "起點" : "目的地"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </form>

            {selectedStops.length + restStops.length < MAX_ROUTE_LOCATIONS - 2 && (
              <button className="add-stop" onClick={addStop}><Plus size={16} /> Add a stop</button>
            )}
          </div>

          <div className="departure-row">
            <button><Clock3 size={16} /><span>Leave now</span><ChevronDown size={14} /></button>
          </div>

          <div className="route-section">
            <div className="section-title">
              <h2>Walking route</h2>
              <span>{route ? `${route.maneuvers.length} steps` : "Ready to plan"}</span>
            </div>
            <p className="route-note">
              Routes use the pedestrian network. For live turn-by-turn guidance, open the route in Google Maps.
            </p>

            {route && (
              <>
                <div className="route-summary">
                  <div><strong>{formatDistance(route.distanceMeters)}</strong><small>Distance</small></div>
                  <div><strong>{formatDuration(route.durationSeconds)}</strong><small>Estimated walk</small></div>
                </div>
                <section className="rest-stop-panel" aria-label="AI rest stop recommendations">
                  <div className="rest-stop-heading">
                    <Sparkles size={15} />
                    <strong>AI 途中休息點</strong>
                    <span>步行 30 分鐘以上推薦</span>
                  </div>
                  {restStops.length > 0 ? (
                    <ul>
                      {restStops.map((stop) => (
                        <li key={stop.id}>
                          <div className="rest-stop-details">
                            <strong>{stop.name}</strong>
                            <small>{stop.facilityType}</small>
                            {stop.address && <small>{stop.address}</small>}
                            <small>
                              {stop.amenities.length > 0 ? stop.amenities.join(" · ") : "涼適點"}
                              {stop.openingHours && ` · ${stop.openingHours}`}
                            </small>
                            <p>{stop.reason}</p>
                            <small>距原路線約 {formatDistance(stop.distanceFromRouteMeters)}</small>
                          </div>
                          <button
                            type="button"
                            className="remove-rest-stop"
                            aria-label={`移除休息點 ${stop.name}`}
                            onClick={() => removeRestStop(stop.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="rest-stop-message">{restStopMessage}</p>
                  )}
                  <p className="rest-stop-disclaimer">
                    涼適點依資料庫資訊；超商座位、空調與營業狀態請現場確認。
                  </p>
                </section>
                <div className="route-directions">
                  <strong>Turn-by-turn directions</strong>
                  <ol>
                    {route.maneuvers.map((maneuver, index) => (
                      <li key={`${index}-${maneuver.instruction}`}>
                        <span className="step-number">{index + 1}</span>
                        <span>
                          <span>{maneuver.instruction}</span>
                          <small>{formatDistance(maneuver.distanceMeters)}</small>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            )}

            {routeError && <p className="route-error" role="alert">{routeError}</p>}
          </div>

          <div className="route-actions">
            <button className="route-calculate-button" onClick={calculateRoute} disabled={routing}>
              <Navigation size={17} />
              {routing ? routingStatus : route ? "Recalculate route" : "Find walking route"}
            </button>
            {route && (
              <a
                className="start-button"
                href={getGoogleMapsDirectionsUrl(waypoints)}
                target="_blank"
                rel="noreferrer"
              >
                <Navigation size={18} fill="currentColor" /> Start navigation in Google Maps
              </a>
            )}
          </div>
        </aside>

        <MapView
          routeCoordinates={route?.coordinates ?? null}
          routeStops={restStops}
          origin={origin}
          destination={destination}
          focusedLocation={focusedLocation}
          mapPickTarget={mapPickTarget}
          onMapLocationPick={selectMapLocation}
          onCancelMapPick={() => setMapPickTarget(null)}
          mapView={mapView}
          onMapViewChange={setMapView}
        />
      </section>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button type="button" className="active"><House size={20} /><span>Home</span></button>
        <button type="button"><MapPin size={20} /><span>Map</span></button>
        <button type="button"><CircleUserRound size={20} /><span>Profile</span></button>
      </nav>
    </main>
  );
}
