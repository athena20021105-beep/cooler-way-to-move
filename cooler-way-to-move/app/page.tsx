"use client";

import { useState } from "react";
import {
  ChevronDown,
  CircleUserRound,
  Clock3,
  Languages,
  MapPin,
  Menu,
  Navigation,
  Plus,
  Settings2,
  Sun,
  Trash2,
  Umbrella,
  Waves,
} from "lucide-react";
import MapView from "@/components/MapView";

type RouteMode = "fastest" | "shaded" | "comfort";

const stopOptions = [
  "Chihkan Tower",
  "Tainan Art Museum",
  "Lin Department Store",
];

export default function Home() {
  const [routeMode, setRouteMode] = useState<RouteMode>("shaded");
  const [stops, setStops] = useState(["Chihkan Tower"]);

  const addStop = () => {
    const next = stopOptions.find((stop) => !stops.includes(stop));
    if (next) setStops((current) => [...current, next]);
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

          <div className="route-form">
            <div className="location-row">
              <span className="route-dot start-dot" />
              <div className="location-field">
                <label>Starting point</label>
                <div><MapPin size={16} /><input value="Tainan Station" readOnly /></div>
              </div>
            </div>

            {stops.map((stop, index) => (
              <div className="location-row stop-row" key={stop}>
                <span className="route-dot stop-dot">{index + 1}</span>
                <div className="location-field">
                  <label>Stop {index + 1}</label>
                  <div>
                    <MapPin size={16} />
                    <input
                      value={stop}
                      onChange={(event) => setStops((current) =>
                        current.map((item, itemIndex) => itemIndex === index ? event.target.value : item)
                      )}
                    />
                  </div>
                  <button
                    className="remove-stop"
                    aria-label={`Remove ${stop}`}
                    onClick={() => setStops((current) => current.filter((_, itemIndex) => itemIndex !== index))}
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
                <div><MapPin size={16} /><input value="Hayashi Department Store" readOnly /></div>
              </div>
            </div>

            {stops.length < stopOptions.length && (
              <button className="add-stop" onClick={addStop}><Plus size={16} /> Add a stop</button>
            )}
          </div>

          <div className="departure-row">
            <button><Clock3 size={16} /><span>Leave now</span><ChevronDown size={14} /></button>
          </div>

          <div className="route-section">
            <div className="section-title">
              <h2>Route preview</h2>
              <span>3 options</span>
            </div>
            <p className="route-note">Route times are examples. A routing service is not connected yet.</p>

            <button className={`route-card ${routeMode === "fastest" ? "selected" : ""}`} onClick={() => setRouteMode("fastest")}>
              <span className="route-icon fastest"><Navigation size={19} /></span>
              <span className="route-card-copy">
                <strong>Fastest route</strong>
                <small>Lowest walking time</small>
              </span>
              <span className="route-card-meta"><strong>18 min</strong><small>1.2 km</small></span>
            </button>

            <button className={`route-card ${routeMode === "shaded" ? "selected" : ""}`} onClick={() => setRouteMode("shaded")}>
              <span className="route-icon shaded"><Umbrella size={19} /></span>
              <span className="route-card-copy">
                <strong>Shaded route</strong>
                <small>78% shade coverage</small>
              </span>
              <span className="route-card-meta"><strong>24 min</strong><small>1.6 km</small></span>
              <span className="recommended">Recommended</span>
            </button>

            <button className={`route-card ${routeMode === "comfort" ? "selected" : ""}`} onClick={() => setRouteMode("comfort")}>
              <span className="route-icon comfort"><Waves size={19} /></span>
              <span className="route-card-copy">
                <strong>Comfort route</strong>
                <small>Shade + facilities</small>
              </span>
              <span className="route-card-meta"><strong>27 min</strong><small>1.8 km</small></span>
            </button>
          </div>

          <button className="start-button" disabled title="Connect a walking route service to enable navigation">
            <Navigation size={18} fill="currentColor" /> Routing service not connected
          </button>
        </aside>

        <MapView />
      </section>
    </main>
  );
}
