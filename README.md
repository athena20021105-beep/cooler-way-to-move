# ☀️ Cooler Way to Move & Fun

### An AI-Powered Personalized Outdoor Lifestyle Assistant for Tainan

**Move Smarter, Stay Cooler, Explore More.**

![Status](https://img.shields.io/badge/Status-In%20Development-orange)
![Next.js](https://img.shields.io/badge/Next.js-Framework-black)
![TypeScript](https://img.shields.io/badge/TypeScript-Language-blue)
![Location](https://img.shields.io/badge/Location-Tainan-green)

## 🌿 Project Overview

**Cooler Way to Move & Fun** is an AI-powered outdoor lifestyle assistant designed to help people enjoy outdoor activities in Tainan while minimizing discomfort and potential risks associated with excessive heat and direct sunlight.

Unlike conventional navigation applications that primarily prioritize distance and travel time, this project considers environmental comfort, individual needs, and activity goals when recommending walking routes and outdoor activities.

By integrating weather information, shade mapping, urban navigation data, public facilities, and personal preferences, the application aims to make outdoor experiences more comfortable, informed, and enjoyable.

> The shortest route is not necessarily the most comfortable route.

The homepage will center on a **weather-adaptive map**. It will use current conditions and forecasts to prioritize relevant places to rest or replenish resources, helping people decide where to pause and what support is nearby before or during an outdoor trip.

## 🎯 Background & Motivation

Tainan's hot climate presents several challenges for outdoor mobility and urban exploration:

- **Heat and sun exposure:** High temperatures and prolonged exposure to direct sunlight can discourage outdoor activities.
- **Limitations of conventional navigation:** The shortest or fastest route may lack shade, drinking-water facilities, and resting opportunities.
- **Fragmented environmental information:** Information about shaded areas, public facilities, weather, and attractions is distributed across different platforms.
- **Individual differences:** People have different physical conditions, schedules, activity goals, and environmental preferences.

This project explores how environmental data and personalized recommendations can support better outdoor decision-making.

## 💡 Core Design Concept

The application connects three fundamental elements:

| Dimension | Key Question |
|---|---|
| Environment | What are the current and expected outdoor conditions? |
| Individual | What does this particular user need and prefer? |
| Activity | What is the user planning to do, and when? |

By connecting these elements, the system aims to recommend not only **where** people should go, but also **when** and **how** they might move around the city more comfortably.

## Project Objectives

- Improve outdoor mobility through environmentally informed route recommendations.
- Encourage active and healthier lifestyles.
- Provide personalized outdoor activity and general wellness suggestions.
- Enhance urban exploration and the discovery of local attractions.
- Integrate fragmented environmental and geographical information into an accessible platform.
- Create opportunities for location-based engagement with local businesses.

## 👥 Target Users

- Local residents who regularly walk, commute, or exercise outdoors.
- International students living in Tainan.
- Domestic and international tourists.
- Older adults and individuals who prefer convenient resting opportunities.
- People who want to maintain an active lifestyle while being mindful of environmental conditions.

## ✨ Key Features

### Primary Homepage Experience — Weather-Adaptive Map

The map is the main homepage experience, connecting live and forecast weather with nearby places and facilities. As conditions change, the map will prioritize the information most useful to the user, such as:

- On hot or sunny days: shaded routes, cooling spaces, indoor places, and nearby drinking-water facilities.
- When rain is expected: sheltered places to pause and weather-aware alternatives for continuing the trip.
- When a break or basic resource is needed: nearby resting spots, public toilets, convenience stores, and other relevant facilities.

Recommendations will consider location, weather conditions, time, and user preferences. The homepage will make it easy to see why a place is suggested and to explore nearby alternatives; it is intended to support decisions, not guarantee that a location is open or available.

### 1. Smart Route Recommendations

The proposed navigation system evaluates walking routes based on:

- Walking distance and estimated travel time.
- Potential shade coverage.
- Direct sunlight exposure.
- Access to drinking-water facilities.
- Access to public toilets.
- Resting opportunities.
- Nearby attractions.
- Weather conditions and user preferences.

Users will be able to compare different route options:

| Route Type | Priority |
|---|---|
| Fastest Route | Minimize estimated walking time |
| Shaded Route | Reduce direct sunlight exposure |
| Comfort Route | Balance shade, distance, and access to facilities |
| Personalized Route | Reflect individual needs and activity preferences |

The navigation MVP calculates pedestrian routes between the available Tainan landmarks or custom endpoints chosen by searching Taiwan places or clicking the map. It draws the route on the map and displays distance, estimated walking time, and turn-by-turn instructions. Place searches are user-triggered (not autocomplete), pass the entered query to OpenStreetMap Nominatim, and are limited to one upstream request per second with a 24-hour in-memory cache. Do not search for private or confidential addresses. For walks estimated at 30 minutes or longer and no more than 200 km or 24 hours, the server filters Tainan cooling facilities and 7-ELEVEN locations near the route, then asks OpenAI to recommend up to two rest stops; rest-stop data currently covers Tainan only. The app recalculates the route with those stops; users can remove them and recalculate. Convenience-store seating, air conditioning, and opening status are not guaranteed. Google Maps receives the same itinerary as waypoints but calculates its own route. Live location tracking is not provided by the app.

The weather panel retrieves the Central Weather Administration's 36-hour county forecast for Tainan and displays forecast periods, temperature ranges, and precipitation probability. This does not yet include current observations or drive route recommendations. Configure `CWA_API_KEY` on the server to enable live forecasts; when the key is not configured, the panel clearly labels its sample forecast as simulated and not live.

### 2. Interactive Environmental Map

The map is designed to integrate multiple environmental and urban information layers:

- Time-dependent shade coverage.
- An embedded ShadeMap reference view for the selected Tainan location and time; switch back to the facility map to see the project's own layers.
- A date- and time-selectable solar-shadow estimate over the street map. The prototype retrieves mapped building footprints and individually mapped trees for the visible neighborhood from OpenStreetMap via Overpass, computes the sun's position for Tainan, and projects approximate shadows onto the map. It uses tagged heights where available, estimates building height from floor count when possible, and otherwise uses defaults (9 m buildings, 6 m trees, and 2 m tree-canopy radius). It does not model terrain, roof shapes, canopy transparency, or unmapped objects and is not a verified shade measurement. Attribution: © OpenStreetMap contributors.
- An embedded [ShadeMap Tainan reference view](https://shademap.app/@22.99259,120.20507,15z,1797909318913t,0b,0p,0m) for comparison.
- Drinking-water facilities.
- Public toilets loaded from `public/fac_p_07.csv`.
- Cooling and resting points loaded from `public/Preview_Data.csv`.
- Tainan 7-ELEVEN locations used as optional rest and replenishment candidates from `public/tainan-7-eleven.csv`.
- Cooling and resting spaces.
- Convenience stores.
- Smoking areas.
- Bubble tea shops.
- Temples.
- Tourist attractions.

Users will be able to toggle map layers according to their needs.

### 3. Weather Information

The proposed weather module includes:

- Current temperature.
- Apparent temperature.
- Weather conditions.
- Precipitation probability.
- Weather forecasts.
- High-temperature warnings.

Weather information will drive the homepage map's priorities and recommendations, not just appear as a standalone forecast. Current and expected conditions will help determine which map layers and nearby places to emphasize, including shade, sheltered or cooling spaces, drinking water, and other useful facilities. Recommendations will refresh as the weather or planned activity time changes.

### 4. AI-Powered Lifestyle Recommendations

The planned AI recommendation system will combine user preferences, activity goals, and environmental conditions to provide:

- Suggested times for outdoor activities.
- Hydration reminders.
- Rest and break recommendations.
- Activity intensity suggestions.
- Personalized outdoor activity planning.
- General wellness information.
- Alternative recommendations when environmental conditions change.

These recommendations are intended as general wellness guidance, not medical diagnosis or treatment.

### 5. Personalized User Profile

Potential user inputs include:

| Category | Information |
|---|---|
| Health considerations | Physical limitations and optional health information |
| Activity schedule | Planned activities, preferred time, and duration |
| Demographics | Age and optional profile details |
| Hydration | Typical or logged water intake |
| Nutrition | Food preferences and relevant nutrition information |
| Sleep | Average sleeping hours |
| Physical activity | Step count and activity history |
| Wearable data | Optional heart rate and activity indicators |
| Personal interests | Hobbies and preferred activities |
| Emergency contact | Optional emergency contact information |

Sensitive information should be optional, collected only when necessary, and protected through appropriate privacy and security measures.

### 6. Community Feedback & Urban Exploration

Future features may include:

- Location ratings.
- User-submitted photos.
- Comments and reviews.
- Feedback on route comfort.
- Community-reported environmental conditions.
- Discovery of nearby attractions and local businesses.

### 7. Multilingual Interface

The application is intended to support:

- Traditional Chinese (繁體中文)
- English

The visual design aims to be youthful, playful, colorful, accessible, and friendly to international visitors.

## 🔄 Proposed User Journey

```mermaid
flowchart TD
    A[Open Weather-Adaptive Map] --> B[View Weather and Prioritized Nearby Places]
    B --> C[Choose a Place to Rest or Replenish Resources]
    C --> D[Plan Activity, Destination, and Departure Time]
    D --> E[Retrieve Weather and Geographic Data]
    E --> F[Evaluate Routes and Nearby Options]
    F --> G[Review Recommendations and Alternatives]
    G --> H[Outdoor Activity]
    H --> I[Optional User Feedback]
    I --> J[Future Recommendation Improvement]
```

## 🧠 Proposed System Architecture

```mermaid
flowchart TD
    subgraph Input
        A[User Profile and Preferences]
        B[Weather and Temperature]
        C[Walking Road Network]
        D[Shade Information]
        E[Public Facilities]
        F[Attractions and Local Businesses]
    end

    subgraph Processing
        G[Data Integration]
        H[Environmental Analysis]
        I[Route Evaluation]
        J[AI Personalization]
    end

    subgraph Output
        K[Smart Route Recommendations]
        L[Personalized Lifestyle Advice]
        M[Interactive Environmental Map]
        N[Urban Exploration Suggestions]
    end

    A --> G
    B --> G
    C --> G
    D --> G
    E --> G
    F --> G

    G --> H
    H --> I
    A --> J
    I --> J

    I --> K
    J --> K
    J --> L
    G --> M
    J --> N
```

## 🗺️ Route Recommendation Method

The initial prototype will explore a multi-criteria routing approach instead of relying solely on shortest-distance navigation.

Each road segment may be evaluated using the following attributes:

- Segment length.
- Estimated walking time.
- Potential shade coverage.
- Distance to drinking-water facilities.
- Distance to public toilets.
- Availability of resting opportunities.

A proposed weighted route cost is:

```math
C_e = L_e[1 + \alpha(1-S_e) + \beta W_e + \gamma T_e]
```

Where:

| Variable | Description |
|---|---|
| C | Estimated route segment cost |
| L | Road segment length |
| S | Estimated shade coverage ratio |
| W | Water accessibility penalty |
| T | Toilet accessibility penalty |
| α | Shade preference weight |
| β | Water accessibility weight |
| γ | Toilet accessibility weight |

The system will explore shortest-path algorithms such as Dijkstra's algorithm or A* to identify routes with lower overall costs.

A maximum acceptable detour may also be considered to prevent unnecessarily long routes.

This formula is an initial design hypothesis and has not yet been validated as a measure of thermal comfort or user satisfaction.

The initial routing engine is algorithm-based. AI-powered personalization and lifestyle advice are planned as additional system components.

## 📊 Proposed Data Sources

| Data Category | Potential Source | Intended Use |
|---|---|---|
| Base map | OpenStreetMap | Geographic visualization |
| Walking road network | OpenStreetMap / OSMnx | Custom route computation |
| Pedestrian routing | Valhalla public routing service / OpenStreetMap | Walking route geometry, distance, ETA, and maneuver instructions |
| Live navigation | Google Maps | External turn-by-turn navigation |
| Shade coverage | ShadeMap | Time-dependent shade information |
| Cooling spaces | Taiwan Ministry of Environment | Cooling and resting facilities |
| Drinking-water facilities | Taiwan Cool Map / Government Open Data | Hydration opportunities |
| Public toilets | `public/fac_p_07.csv` | Public toilet locations and details |
| Weather | Central Weather Administration | Current and forecast conditions |
| Temperature | Central Weather Administration | Environmental analysis |
| Tourist attractions | Travel Tainan | Urban exploration |
| Temples | Taiwan temple mapping resources | Cultural exploration |
| Bubble tea shops | SipSpot | Local points of interest |
| Convenience stores | To be determined | Resting and hydration opportunities |
| Smoking areas | To be determined | Environmental information |
| User feedback | User-generated data | Future recommendation improvement |

### Reference Links

- [OpenStreetMap](https://www.openstreetmap.org/)
- [Google Maps Platform](https://developers.google.com/maps)
- [ShadeMap](https://shademap.app/)
- [ShadeMap Tainan reference view](https://shademap.app/@22.99259,120.20507,15z,1797909318913t,0b,0p,0m)
- [Taiwan Cool Map](https://taiwancoolmap.moenv.gov.tw/CoolMap/zh-TW/Cool_GIS)
- [Ministry of Environment Open Data](https://data.moenv.gov.tw/)
- [Taiwan Government Open Data](https://data.gov.tw/)
- [Tainan Public Toilet Map](https://clean.tnepb.gov.tw/Map_toilet.aspx)
- [Public Toilet Map](https://toilets.littlechin.tw/)
- [Central Weather Administration](https://www.cwa.gov.tw/V8/C/)
- [CWA Open Data Platform](https://opendata.cwa.gov.tw/)
- [Travel Tainan](https://www.twtainan.net/zh-tw/)
- [SipSpot](https://sipspot.wisplu.com.tw/)
- [Taiwan Temple Map](https://god.novice.tw/map)

Data availability, API access, geographic coverage, update frequency, accuracy, and licensing must be verified before integration.

## 🛠️ Planned Technology Stack

### Frontend

| Technology | Purpose |
|---|---|
| Next.js | Web application framework |
| React | Interactive user interface |
| TypeScript | Application development |
| Tailwind CSS | Responsive interface styling |
| MapLibre GL JS | Interactive map visualization |
| Lucide | Interface icons |

### Backend & Routing

| Technology | Purpose |
|---|---|
| Node.js | Server-side application logic |
| Next.js Route Handlers | API endpoints |
| Valhalla | Pedestrian route calculation |
| Turf.js | Geospatial analysis |
| ngraph.path | Candidate pathfinding library |
| AI / LLM API | Future personalized recommendations |

### Geospatial Data Processing

| Technology | Purpose |
|---|---|
| Python | Offline data preprocessing |
| OSMnx | Walking road network extraction |
| GeoPandas | Geographic data processing |
| Rasterio | Raster-based shade analysis |
| QGIS | Geographic data inspection and preparation |
| GeoJSON | Geographic feature storage |

### Deployment

| Technology | Purpose |
|---|---|
| GitHub | Version control |
| Vercel | Web application hosting |

## 📁 Proposed Project Structure

```text
cooler-way-to-move/
├── README.md
└── cooler-way-to-move/
    ├── app/
    │   ├── api/
    │   │   ├── route/
    │   │   ├── weather/
    │   │   └── geocode/
    │   ├── page.tsx
    │   ├── layout.tsx
    │   └── globals.css
    ├── components/
    │   ├── MapView.tsx
    │   ├── SearchPanel.tsx
    │   ├── RouteCard.tsx
    │   ├── TimeSlider.tsx
    │   ├── LayerControl.tsx
    │   └── WeatherPanel.tsx
    ├── lib/
    │   ├── routing.ts
    │   ├── graph.ts
    │   ├── shade.ts
    │   └── facilities.ts
    ├── public/
    │   └── data/
    │       ├── roads.json
    │       ├── facilities.geojson
    │       └── shadows/
    ├── scripts/
    │   ├── prepare_roads.py
    │   ├── prepare_facilities.py
    │   └── prepare_shade.py
    ├── .env.local
    ├── .gitignore
    └── package.json
```

This structure represents the planned architecture and will evolve during development.

## 🚀 Getting Started

### Prerequisites

- Node.js LTS
- npm
- Git

### Installation

Clone the repository:

```bash
git clone https://github.com/athena20021105-beep/cooler-way-to-move.git
```

Install the Next.js application dependencies from the repository root:

```bash
npm --prefix cooler-way-to-move install
```

Start the development server from the repository root:

```bash
npm run dev
```

You can also run commands directly from the Next.js application directory:

```bash
cd cooler-way-to-move
npm run dev
```

Open http://localhost:3000 in your browser.

### Environment Variables

External API integrations may require API keys.

Create a `.env` or `.env.local` file in the Next.js application directory when needed.

Configuration:

```env
OPENAI_API_KEY=
CWA_API_KEY=
SHADEMAP_API_KEY=
GEOCODING_SEARCH_URL=https://nominatim.openstreetmap.org/search
```

The OpenAI key is used only by the server-side rest-stop recommendation endpoint. Do not prefix it with `NEXT_PUBLIC_`.
`CWA_API_KEY` is required for the server-side Tainan weather forecast endpoint; obtain it from the Central Weather Administration Open Data Platform. Do not expose it through a `NEXT_PUBLIC_` variable.
`GEOCODING_SEARCH_URL` can point to a compatible search provider if Nominatim is unavailable or must be replaced. The app identifies itself in requests, caches exact queries in process memory, and spaces upstream requests at least one second apart; deployments with multiple app instances need shared rate limiting and caching to stay within the public service policy. Search results and the map require OpenStreetMap attribution.

Never commit private API keys or sensitive user information to GitHub.

### Deployment

The application is intended to be deployed using Vercel.

| Setting | Value |
|---|---|
| Framework Preset | Next.js |
| Root Directory | cooler-way-to-move |
| Build Command | Default |
| Install Command | Default |

## 🌐 Live Demo

**Coming soon — currently under development.**

The initial demonstration will focus on pedestrian navigation within a selected area of Tainan.

## 📋 Development Roadmap

### Phase 1 — Project Foundation

- [x] Define project concept and objectives.
- [x] Identify potential data sources.
- [x] Establish GitHub repository.
- [x] Initialize Next.js project.
- [ ] Integrate interactive base map.
- [ ] Complete initial Vercel deployment.

### Phase 2 — Environmental Map

- [ ] Import drinking-water facility data.
- [x] Import public toilet data.
- [x] Add cooling and resting spaces.
- [ ] Integrate shade information.
- [x] Integrate 36-hour weather forecast information.
- [x] Implement map layer controls.
- [ ] Build the weather-adaptive homepage map with prioritized rest and resource recommendations.

### Phase 3 — Smart Navigation MVP

- [ ] Prepare walking road network.
- [x] Implement origin and destination selection.
- [x] Implement pedestrian route calculation and turn-by-turn instructions.
- [ ] Calculate road-level shade coverage.
- [ ] Evaluate access to water and toilet facilities.
- [ ] Implement shaded route recommendations.
- [ ] Implement comfort route recommendations.
- [ ] Compare route alternatives.
- [ ] Add departure time selection.

### Phase 4 — Personalized Experience

- [ ] Develop user preference settings.
- [ ] Introduce AI-powered lifestyle recommendations.
- [ ] Add hydration and resting reminders.
- [ ] Support Traditional Chinese and English.
- [ ] Improve responsive mobile interface.
- [ ] Conduct usability and field testing.

### Phase 5 — Future Development

- [ ] Integrate optional wearable-device data.
- [ ] Develop community ratings and feedback.
- [ ] Introduce attraction recommendations.
- [ ] Explore local business partnerships.
- [ ] Improve adaptive recommendations.
- [ ] Expand geographic coverage.

## 🎨 Design Direction

The intended visual identity is:

- Youthful and energetic.
- Playful and colorful.
- International-user-friendly.
- Accessible and intuitive.
- Inspired by outdoor exploration and urban lifestyles.

The interface should make environmental information easy to understand without overwhelming users with technical data.

## 🤝 Potential Business Model

The project may create opportunities for collaboration with local businesses and tourism-related organizations.

Potential partners include:

- Cafes and beverage shops.
- Restaurants.
- Convenience stores.
- Shopping areas.
- Tourist attractions.
- Indoor recreational facilities.

Potential revenue models include location-based promotion, sponsored listings, in-app advertising, local business partnerships, and promotional campaigns.

Sponsored content must be clearly identified and must not compromise the relevance, safety, or neutrality of route recommendations.

## ⚠️ Limitations & Responsible Design

### Shade Accuracy

Shade changes according to the date, time, sun position, building height, and tree canopy. Estimated shade coverage may differ from actual street-level conditions.

Covered walkways, arcades, and temporary shading structures may require additional field verification.

### Route Optimization

A route with maximum shade is not necessarily the most practical or comfortable. Distance, accessibility, facility opening hours, and individual preferences must also be considered.

### Data Reliability

External data may be incomplete, outdated, or unavailable. Data coverage, API restrictions, and licensing requirements must be evaluated before public deployment.

### Health & Safety

This application is not a medical device and does not provide medical diagnosis or treatment.

Route recommendations and lifestyle suggestions cannot guarantee protection against heat-related illness. Users should consider official weather warnings and their own physical conditions.

### Privacy

Personal health information, wearable-device data, location history, and emergency contacts should be optional and collected only when necessary.

Future personalization features must prioritize informed consent, data minimization, and appropriate security measures.

## 🔭 Project Vision

Cooler Way to Move & Fun envisions a more human-centered approach to urban mobility.

The central innovation is not simply a shaded walking map, but a system that understands the relationship between people, their activities, and the urban environment — and translates that understanding into actionable recommendations.

**Move Smarter. Stay Cooler. Explore More.**

---

Developed as an experimental urban mobility and outdoor lifestyle design project in Tainan, Taiwan.
