# ORGANISE (`organise.`) — Documented AI Prompts & Orchestration Specification

> **Tagline**: Three AI minds. Zero event chaos.

This document records the exact role-separated system prompts, structured user prompt payloads, JSON schema contracts, deterministic TypeScript guardrails, and cross-provider fallback logic implemented in `src/lib/agents.ts`, `src/lib/llm.ts`, `src/lib/schemas.ts`, and `src/lib/guardrails.ts`.

---

## 1. Hybrid Multi-Agent Pipeline Overview

`POST /api/plan` streams real-time Server-Sent Events (SSE) across a bounded **2-iteration** (`MAX_AGENT_ITERATIONS = 2`) orchestration loop in `src/lib/agents.ts`:

1. **Pre-Flight Deterministic Validation** (`runDeterministicGuardrails`)
   - Validates `seatLimit <= venue.capacity` and checks for overlapping events at the selected venue before calling any LLM (aborts with HTTP `400` or `409` if impossible).
2. **Agent 1 — Mastermind (Lead Strategist)**
   - Primary Provider/Model: **Groq** (`qwen/qwen3.8-27b` via `GROQ_MASTERMIND_MODEL`)
   - Cross-Provider Fallback: **Gemini** (`gemini-3.5-flash-lite` via `GEMINI_FALLBACK_MODEL`)
3. **Agent 2 — Workhorse (Operations Planner & Patcher)**
   - Primary Provider/Model: **Gemini** (`gemini-3.8-flash` via `GEMINI_WORKHORSE_MODEL`)
   - Cross-Provider Fallback: **Groq** (`qwen/qwen3.8-27b` via `GROQ_FALLBACK_MODEL`)
4. **Deterministic TypeScript Guardrails** (`runDeterministicGuardrails`)
   - Pure synchronous TypeScript checks for budget sum (`<= totalBudget`), negative budgets, invalid/out-of-window schedule timestamps, pairwise schedule overlaps, venue capacity, and venue date/time collisions.
5. **Agent 3 — Devil's Advocate (Senior Risk Auditor)**
   - Primary Provider/Model: **Groq** (`openai/gpt-oss-120b` via `GROQ_CRITIC_MODEL`)
   - Cross-Provider Fallback: **Gemini** (`gemini-3.5-flash-lite` via `GEMINI_FALLBACK_MODEL`)
6. **Loop Gate & Safety Net**
   - If `guardrailReport.passed && critic.verdict === "APPROVED"` (with zero `CRITICAL` findings), the loop exits cleanly on Iteration 1.
   - Otherwise, if `iteration < 2`, violations and critic findings are routed back to Workhorse for **Iteration 2 (`REVISION_PATCH`)**, marking every modified or newly added schedule/budget item with `wasFixedByCritic = true`.
   - After Iteration 2, `enforceDeterministicRepairs` guarantees zero budget overruns or schedule overlaps ever reach PostgreSQL.

Every LLM call in `src/lib/llm.ts` uses structured JSON mode (`response_format: { type: "json_object" }` on Groq; `responseMimeType: "application/json"` on Gemini), a 20-second `AbortSignal.timeout`, automatic failover on HTTP `429`/`502`/`503`/`404`/timeout/JSON/Zod failure, and a local deterministic synthesizer fallback when both external providers are unavailable.

---

## 2. Exact Agent System Prompts (`src/lib/agents.ts`)

### 2.1 Agent 1 — Mastermind (`MASTERMIND_SYSTEM_PROMPT`)

```text
You are Mastermind, the Lead Event Strategist for Organise.
Analyze the organizer's prompt, venue capacity and amenities, existing venue bookings, budget cap (in INR), and event window.
Return strict JSON matching the MastermindOutput schema:
- summary: concise strategic execution overview
- budgetCaps: array of { category, maxAmount } where sum(maxAmount) <= totalBudget
- recommendedModuleKeys: array of public microsite section types suited to the eventType (e.g., prize_pool, tracks for hackathons; dress_code, menu for parties; prerequisites, learning_outcomes, speaker_bio for workshops)
- executionSubtasks: concrete operational workstreams
- riskHypotheses: key logistical risks to watch out for
```

#### User Prompt Payload (Mastermind)

Sent as serialized JSON containing:

```json
{
  "prompt": "<organizer event brief>",
  "title": "<optional custom title or null>",
  "eventType": "hackathon | party | workshop | conference | other",
  "eventWindow": {
    "startTime": "2026-12-15T03:30:00.000Z",
    "endTime": "2026-12-15T15:30:00.000Z"
  },
  "totalBudgetInr": 75000,
  "seatLimit": 120,
  "requireApproval": true,
  "venue": {
    "id": 1,
    "name": "Main Innovation Auditorium",
    "address": "Block A, Tech Park Campus, Bengaluru",
    "capacity": 250,
    "amenities": ["4K Laser Projector", "Fiber Wi-Fi"]
  },
  "existingVenueBookingsCount": 0
}
```

---

### 2.2 Agent 2 — Workhorse (`WORKHORSE_SYSTEM_PROMPT`)

```text
You are Workhorse, the Precision Event Operations Planner for Organise.
Convert Mastermind's strategy (and any revision findings on Iteration 2) into an executable plan in strict JSON matching WorkhorseOutputSchema.
Hard rules:
1. Every scheduleItems[].startTime and endTime MUST be a valid ISO 8601 datetime with timezone offset (e.g., "2026-12-15T09:00:00Z" or "+05:30") strictly within [eventStart, eventEnd], with startTime < endTime and ZERO overlapping intervals. Align all session start and end times to clean 15-minute boundaries (:00, :15, :30, :45) whenever possible, and include setup and cleanup/teardown buffers.
2. Every budgetItems[].plannedAmount MUST be a non-negative integer in INR, and sum(plannedAmount) MUST be <= totalBudget. Include a contingency reserve when totalBudget > 0.
3. On revision iterations, fix all flagged guardrail violations and critic findings, and set wasFixedByCritic: true on every modified or newly added schedule/budget item.
4. Populate publicModules with attendee-facing content only (never include internal budget figures).
```

#### User Prompt Payloads (Workhorse)

- **Iteration 1 (`INITIAL_DRAFT`)**:
  ```json
  {
    "mode": "INITIAL_DRAFT",
    "request": {
      "prompt": "<organizer event brief>",
      "title": "<optional title or null>",
      "eventType": "hackathon",
      "eventStart": "<ISO 8601>",
      "eventEnd": "<ISO 8601>",
      "totalBudgetInr": 75000,
      "seatLimit": 120,
      "requireApproval": true,
      "venue": { "...": "..." }
    },
    "mastermindStrategy": {
      "summary": "...",
      "budgetCaps": [],
      "recommendedModuleKeys": [],
      "executionSubtasks": [],
      "riskHypotheses": []
    }
  }
  ```

- **Iteration 2 (`REVISION_PATCH`)**:
  ```json
  {
    "mode": "REVISION_PATCH",
    "eventStart": "<ISO 8601>",
    "eventEnd": "<ISO 8601>",
    "totalBudgetInr": 75000,
    "seatLimit": 120,
    "previousDraft": { "...": "WorkhorseOutput from Iteration 1" },
    "guardrailViolations": [
      { "code": "BUDGET_EXCEEDED", "target": "budget", "message": "...", "delta": 5000 }
    ],
    "criticFindings": [
      {
        "severity": "CRITICAL | WARNING",
        "target": "schedule | budget | checklist | capacity | general",
        "targetKey": "sch_setup",
        "issue": "...",
        "fixInstruction": "..."
      }
    ]
  }
  ```

---

### 2.3 Agent 3 — Devil's Advocate (`CRITIC_SYSTEM_PROMPT`)

```text
You are Devil's Advocate, the Senior Event Risk Auditor for Organise.
Audit the Workhorse draft against the organizer's prompt, venue capacity, budget cap, and deterministic guardrail report.
Return strict JSON matching DevilsAdvocateOutputSchema:
- verdict: "APPROVED" if the plan is realistic, includes setup/cleanup buffers, has sensible per-head catering/AV/contingency allocations, and has zero critical flaws; otherwise "NEEDS_REVISION".
- riskFindings: array of { severity: "CRITICAL" | "WARNING", target: "schedule" | "budget" | "checklist" | "capacity" | "general", targetKey?, issue, fixInstruction }.
- overallNotes: concise audit summary.
```

#### User Prompt Payload (Devil's Advocate)

```json
{
  "iteration": 1,
  "request": {
    "prompt": "<organizer event brief>",
    "eventType": "hackathon",
    "totalBudgetInr": 75000,
    "seatLimit": 120,
    "venue": { "...": "..." },
    "eventStart": "<ISO 8601>",
    "eventEnd": "<ISO 8601>"
  },
  "guardrailReport": {
    "passed": true,
    "plannedTotal": 75000,
    "remainingBudget": 0,
    "violations": []
  },
  "workhorseDraft": { "...": "Normalized WorkhorseOutput" }
}
```

---

## 3. JSON Output Contract & Normalization Rules (`src/lib/schemas.ts`)

1. **JSON Extraction (`extractJsonString` in `src/lib/llm.ts`)**:
   - Strips `<think>...</think>` blocks emitted by reasoning models, removes ` ```json ` markdown fences, and slices the outermost `{ ... }` JSON object before parsing.
2. **Schedule Timestamp Normalization (`normalizeWorkhorseScheduleTimes`)**:
   - Runs prior to `WorkhorseOutputSchema.safeParse`. Deterministically resolves `"HH:mm"` or timezone-naive ISO strings against `eventStart`'s calendar date and timezone offset (handling overnight multi-day events), while leaving unparseable strings untouched so Zod rejects malformed outputs cleanly.
3. **8 Dynamic White-Label Microsite Sections (`PublicSectionSchema`)**:
   - `prize_pool` (`title`, `totalPrize`, `prizes[]`)
   - `tracks` (`title`, `tracks[]`)
   - `dress_code` (`title`, `code`, `notes`)
   - `menu` (`title`, `items[]`)
   - `prerequisites` (`title`, `items[]`)
   - `learning_outcomes` (`title`, `items[]`)
   - `speaker_bio` (`title`, `speakers[]`)
   - `highlights` (`title`, `items[]`)
4. **Custom RSVP Questions & FAQ (`PublicModulesSchema`)**:
   - Up to 5 `customQuestions` (`key`, `label`, `placeholder?`, `required`), `faq[]` (`question`, `answer`), and hex `accentColor` (`/^#[0-9a-fA-F]{6}$/`).

---

## 4. Deterministic Guardrail Checks (`src/lib/guardrails.ts`)

`runDeterministicGuardrails` enforces four hard invariants in pure TypeScript:

| Check | Violation Code(s) | Exact Condition |
| :--- | :--- | :--- |
| **Budget Cap** | `NEGATIVE_BUDGET`, `BUDGET_EXCEEDED` | All `plannedAmount` values finite `>= 0`; `sum(plannedAmount) <= totalBudget` |
| **Schedule Bounds & Overlaps** | `INVALID_TIME_RANGE`, `OUTSIDE_EVENT_WINDOW`, `SCHEDULE_OVERLAP` | Valid `Date` parse; `start < end`; `[start, end] ⊆ [eventStart, eventEnd]`; zero pairwise overlaps (`a.start < b.end && b.start < a.end`) |
| **Venue Capacity** | `CAPACITY_EXCEEDED` | `1 <= seatLimit <= venue.capacity` |
| **Venue Date/Time Collision** | `VENUE_COLLISION` | Zero overlap (`eventStart < existing.endTime && existing.startTime < eventEnd`) against organizer's existing events at that venue |

If any budget or schedule violation persists after Iteration 2, `enforceDeterministicRepairs` clamps negative amounts, proportionally scales budget items to fit `totalBudget`, clamps/packs schedule intervals into `[eventStart, eventEnd]` without overlaps, and marks modified items with `wasFixedByCritic = true`.

---

## 5. System Architecture & Build Prompt Summary

Organise was architected around the following core engineering specification:

- **Stack**: Next.js 15 App Router (TypeScript, Tailwind CSS v4), Neon Serverless PostgreSQL (`@neondatabase/serverless` HTTP driver) + Drizzle ORM, `groq-sdk`, `@google/genai`, `zod`, `nanoid`, `lucide-react`, `sonner`, and `qrcode.react`.
- **Two Strictly Isolated Route Groups**:
  - `(platform)/`: Authenticated organizer studio (`/`, `/dashboard`, `/venues`, `/events/[id]`) with `PlatformNavbar`, SSE War Room stream (`POST /api/plan`), 4-tab event workspace (Audit & Checklist, Schedule, Budget with inline actual spend, Guest approval & QR check-in), 1-click Demo Organizer Login, and 3 Demo Presets (`College AI Hackathon`, `50-Guest Birthday Party`, `1-Day Web Workshop`).
  - `(public-event)/e/[slug]`: Strictly isolated white-label attendee microsite using explicit Drizzle column projection (`id`, `slug`, `title`, `eventType`, `startTime`, `endTime`, `seatLimit`, `requireApproval`, `publicModules`, `venue.name`, `venue.address`, public `scheduleItems` without `wasFixedByCritic`, and `APPROVED` count). Zero platform navbars, zero `"Organise"` branding, and zero internal budgets, checklists, or audit logs.
- **Concurrency-Safe Seat-Capped RSVP (`src/actions/rsvp.ts`)**:
  - Uses a 2-statement `neon-http` transaction (`SELECT ... FROM events WHERE slug = $1 FOR UPDATE` followed by conditional `INSERT INTO registrations ... SELECT ...`) so PostgreSQL `READ COMMITTED` evaluates a fresh post-lock snapshot and strictly prevents overbooking under concurrent requests, returning an idempotent `QRCodeSVG` Event Pass (`ORG-XXXXXXXX`).

---

## 6. Project Build & Refinement Prompts

In addition to the runtime LLM system prompts above, these are the key engineering and product prompts used to build, audit, and refine **Organise**:

1. **Core Architecture & Multi-Agent Specification**
   > Build Organise on Next.js 15 App Router, Neon Serverless PostgreSQL + Drizzle ORM, and a 3-agent orchestration loop (`Mastermind` on Groq, `Workhorse` on Gemini, `Devil's Advocate` on Groq) with deterministic TypeScript guardrails (`sum(plannedAmount) <= totalBudget`, zero schedule overlaps, venue capacity & collision checks), cross-provider `429`/timeout failover, `SELECT ... FOR UPDATE` atomic RSVPs, and strictly isolated white-label `/e/[slug]` microsites.
2. **SaaS Positioning & Frontend Redesign**
   > Review every frontend page (`/`, `/dashboard`, `/venues`, `/events/[id]`) and remove all internal engineering jargon (model names, provider labels, SQL locks, iteration counts) from user-facing SaaS copy. Keep technical internals documented in `README.md` and `PROMPTS.md` while presenting a clean, minimal SaaS interface.
3. **Schedule Timeline, Dashboard Calendar & Minimal UI**
   > Convert the Schedule tab into a vertical chronological timeline, add an interactive monthly Events Calendar on the right side of `/dashboard`, collapse unnecessary planner telemetry when idle, and keep the visual system minimal with warm paper surfaces, `1px` hairline borders, and tabular figures.
4. **Clean Schedule Intervals**
   > Align generated and deterministically repaired schedule block timings to clean 15-minute boundaries (`:00`, `:15`, `:30`, `:45`) whenever the event window allows, avoiding arbitrary minute splits like `10:28`.
5. **12-Layer Agent Architecture Audit & Hardening**
   > Audit the LLM wrapper, fallback loop, and persistence layers: fail fast on non-retryable errors in `isRetryableOrFallbackError`, surface offline fallback usage in the UI, batch child-table inserts in `persistEvent`, and record structured before/after repair diffs (`collectRepairDiffs`).
6. **Dynamic SaaS Workspace Capabilities**
   > Upgrade the workspace from read-only AI output to a full daily-use SaaS: add live search and event-type filtering on `/dashboard`, inline session add/remove on the Schedule timeline, new expense line-item creation on Budget, new task creation on the Checklist, and one-click Guest List CSV export.

---

## 7. Concrete Multi-Agent & Repair Trace Example

When an organizer submits a brief (`"1-Day Web Workshop for 45 attendees within ₹30,000"`):

1. **Mastermind Output (`qwen/qwen3.8-27b`)**:
   - Sets category caps summing to `₹30,000` (`Venue & AV: ₹9,000`, `Catering: ₹12,000`, `Materials: ₹4,500`, `Contingency: ₹4,500`) and selects microsite modules (`prerequisites`, `learning_outcomes`, `speaker_bio`).
2. **Workhorse Iteration 1 (`gemini-3.8-flash`)**:
   - Generates a chronological schedule (`:00 / :15 / :30 / :45`), itemized INR budget, countdown checklist, and `publicModules`.
3. **Deterministic Guardrails + Devil's Advocate (`openai/gpt-oss-120b`)**:
   - If Iteration 1 has e.g. `sum(plannedAmount) = ₹32,000 > ₹30,000` (`BUDGET_EXCEEDED`) or a missing teardown buffer (`WARNING`), Iteration 2 (`REVISION_PATCH`) routes the exact violations back to Workhorse.
4. **Iteration 2 + Safety Net (`enforceDeterministicRepairs` + `collectRepairDiffs`)**:
   - Modified items are flagged `wasFixedByCritic = true`, `sum(plannedAmount) <= 30,000` is mathematically guaranteed, and any remaining boundary issues are snapped to 15-minute intervals before atomic persistence.
