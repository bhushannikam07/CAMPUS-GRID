# CampusGrid — Smart Campus Space, Energy & Maintenance Optimization

## Chosen Vertical
**Campus Environment** (Institutional Automation, Academic Space Scheduling, Campus Utilities & Sustainability Analytics)

---

## Identified Problem
Modern university campuses lose significant operational budget and energy every semester due to fragmented scheduling and reactive facilities management:
1. **Classroom Capacity Mismatch**: Small seminars (20–35 students) are frequently scheduled in 90–160 seat lecture halls, resulting in low seat utilization while heating, cooling, and lighting entire oversized spaces.
2. **Fragmented Thermal Zone Activation**: Scattered class placements keep multiple independent HVAC zones conditioned simultaneously during the same time block instead of consolidating compatible classes into shared active zones.
3. **Reactive Facilities Triage**: Campus maintenance teams track HVAC, electrical, lab ventilation, and AV alerts manually without an objective severity/class-impact priority score, leading to preventable class disruptions.

---

## Proposed Solution
**CampusGrid** is a full-stack, intelligent campus operations platform that unites deterministic scheduling optimization, rule-based risk triage, and Gemini AI engineering diagnostics:
- **Space & Thermal Consolidation Engine**: Automatically matches course enrollments and equipment requirements to right-sized rooms while consolidating classes into shared HVAC zones so idle zones can enter Eco-Standby mode.
- **24-Hour Electrical Load Forecasting**: Quantifies baseline vs. optimized power draw (`kW`), daily energy savings (`kWh/day`), cost savings (`$/day`), and avoided emissions (`kg CO2e/day`).
- **Predictive Maintenance Priority Queue**: Computes a transparent `0–100` priority score from thermal drift, electrical anomaly percentage, upcoming impacted class hours, and asset criticality.
- **Server-Side AI Diagnostics & Executive Briefs**: Uses Google Gemini (`gemini-4-hydrogen`) via server-side API routes with structured JSON schemas to produce step-by-step technician inspection plans and executive operational briefings.

---

## Approach & Algorithmic Logic

### 1. Greedy Best-Fit + Thermal Zone Consolidation (`optimizeCampusSchedule`)
For each academic time slot (`08:00-10:00`, `10:00-12:00`, `13:00-15:00`, `15:00-17:00`):
1. Sessions are sorted by equipment specificity descending, then enrollment descending (`O(S log S)`).
2. Candidate rooms must be unoccupied in that slot, satisfy `room.capacity >= session.enrolledStudents`, and contain every required equipment item (`WetLab`, `ComputeCluster`, `Projector`, `SmartBoard`, `LectureCapture`).
3. Each candidate room is scored by minimizing the weighted objective:
   $$\text{Cost}(r) = 0.55 \times \left(\frac{r.\text{capacity} - \text{enrolled}}{r.\text{capacity}}\right) + 0.45 \times \mathbb{I}[\text{zone}(r) \notin \text{ActiveZones}]$$
4. Eliminated `(hvacZone, timeSlot)` pairs transition to Eco-Standby, reducing zone HVAC/lighting draw by `ecoStandbyReductionFactor` (default `78%`) over the 2-hour block.

### 2. Predictive Maintenance Priority Scoring (`computeMaintenancePriority`)
Each telemetry reading computes a bounded `0–100` urgency score:
- **Thermal Drift (`0–30 pts`)**: $\min(1, |\Delta T| / 8) \times 30$
- **Power Anomaly (`0–30 pts`)**: $\min(1, |\Delta P\%| / 40) \times 30$
- **Class Impact (`0–25 pts`)**: $\min(1, \text{impactedHours}_{24h} / 12) \times 25$
- **Asset Criticality (`0–15 pts`)**: $(\text{weight}_{1..5} / 5) \times 15$
- **Severity Classification**: `Critical` ($\ge 70$), `Warning` ($40\text{–}69$), `Nominal` ($< 40$).

---

## Technology Stack
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, custom accessible SVG telemetry charts
- **Backend**: Node.js, Express 4, Zod runtime validation, TypeScript (`tsx`)
- **AI Engine**: `@google/genai` (`gemini-4-hydrogen`) with strict server-side API key isolation and structured `responseSchema` JSON outputs
- **Testing**: Node built-in test runner (`node:test` + `node:assert/strict`) executing unit and HTTP integration suites

---

## Security, Efficiency & Accessibility
- **Security**: `GEMINI_API_KEY` stays strictly on the server; all inputs are sanitized and validated with `zod`; Express disables `x-powered-by`, enforces `64kb` JSON payload caps, sets `X-Content-Type-Options: nosniff` and `Cache-Control: no-store` on `/api/*`, and enforces a sliding-window rate limiter on `/api/ai/*`.
- **Efficiency**: Optimization executes in `< 2ms` with zero heavy charting dependencies; AI calls trigger only on explicit user demand with exponential backoff retries.
- **Accessibility**: WCAG AA contrast, keyboard-navigable SVG chart points, `aria-live="polite"` status announcements, skip-to-content link, `focus-visible` outlines, `prefers-reduced-motion` support, and explicit text labels alongside all semantic colors.

---

## Working Methodology & Assumptions
1. Campus schedules operate across four standardized 2-hour daily blocks (`08:00` to `17:00`).
2. Rooms within the same `hvacZone` share a centralized air-handling loop; placing an entire zone in Eco-Standby saves `78%` (configurable via UI slider) of that zone's baseline kW draw during idle blocks.
3. Grid emissions intensity defaults to `0.41 kg CO2e/kWh` and electricity tariff defaults to `$0.16/kWh` (adjustable in the Space Optimizer view).
4. `GEMINI_API_KEY` is configured as a server-side secret environment variable for live AI diagnostics and executive briefs; deterministic optimization, load forecasting, and risk scoring operate without external API dependencies.

---

## Running & Testing Locally
```bash
# Install dependencies
npm install

# Run automated unit & API integration tests
npm test

# Type-check codebase
npm run lint

# Start full-stack dev server on port 3000
npm run dev

# Build production bundle
npm run build
```

---

## Deploying to Vercel
1. Connect the public GitHub repository to Vercel (default **Vite** build command `npm run build`, output directory `dist`).
2. `vercel.json` and `api/index.ts` automatically route `/api/*` endpoints through the Express serverless adapter, while `localStorage` persistence keeps schedule edits and maintenance tickets synchronized across reloads.
3. Add `GEMINI_API_KEY` in **Vercel Project Settings → Environment Variables** to enable live AI root-cause diagnosis and executive decision briefs.

