# Doorstep.

**Know the flat before you view it.** Paste a London rental listing (link, text or screenshot) and get, in about 10 seconds: real TfL commutes to the places you go, nearest stations, a price check, red flags (including deposits over the legal cap), and questions to ask at the viewing. Meanwhile the camera flies across photorealistic 3D London to the actual street.

## Setup (about 10 minutes)
1. Keys (see `.env.example`):
   - **Anthropic API key** (required)
   - **Google Cloud key** with **Map Tiles API** and **Geocoding API** enabled (billing on)
   - **TfL app key**: api-portal.tfl.gov.uk (free)
2. Run it:
   ```bash
   npm install
   cp .env.example .env.local   # fill in keys
   npm run dev                  # http://localhost:3000
   ```
3. Deploy: push to GitHub → Vercel → add the env vars.

No database: your places and checked flats are saved in your own browser.

## How it works
`POST /api/analyze`
1. **Read:** a link is fetched server-side (Rightmove's embedded page data gives exact location, price and photo; other sites go through generic extraction). Pasted text and screenshots go straight to Claude, which reads images too. If a site blocks the server, the user is asked to paste the text or a screenshot.
2. **Extract:** Claude returns structured fields and never invents values.
3. **Locate:** exact coordinates from Rightmove → full postcode (postcodes.io) → Google geocoding → outcode centre (shown as approximate).
4. **Commute:** TfL journeys to each saved place, arriving 8:45 on the next weekday, plus the nearest stations.
5. **Analyse:** Claude scores the flat, checks the price (estimate), and flags red flags such as the Tenant Fees Act deposit cap, missing bills/EPC/council tax and agent euphemisms. It also writes the viewing questions.

## Files
- `app/page.jsx`: whole UI (places, listing input, history, report card)
- `app/api/analyze/route.js`: pipeline and Claude prompts. **Tune the prompts here.**
- `lib/server/*`: listing fetch, geocoding, TfL, Claude helper
- `components/PhotoCityMap.jsx`: Google 3D tiles and camera · `components/mapLayers.js`: arcs and beacon

## Demo script (90 seconds)
1. "Everyone here has wasted a Saturday viewing a flat that was obviously wrong."
2. Places are already saved (Uni, Work, Partner).
3. Ask a judge for a Rightmove link, or use **Try a sample listing**. Paste it, then **Check this flat**.
4. Arcs fly from your places to the flat, and the camera dives to the street.
5. Read out the score, the commute times, then the deposit red flag ("7 weeks, legal max is 5"), then **Copy** the viewing questions.
6. Show the "Flats you've checked" list. That's why you'd use it twenty times during a flat hunt.
