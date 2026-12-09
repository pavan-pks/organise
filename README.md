<div align="center">
  <img src="public/brand/logo-readme.png" alt="Organise Logo" width="72" height="72" />
  <h1>organise.</h1>
  <p><strong>AI-orchestrated event operations studio backed by deterministic TypeScript guardrails, concurrency-safe PostgreSQL ticketing, and white-label attendee microsites.</strong></p>

  <p>
    <a href="https://organise-delta.vercel.app/"><strong>Live App</strong></a> ·
    <a href="https://youtu.be/QQPL3Fy8sAk"><strong>Demo Video</strong></a> ·
    <a href="./PROMPTS.md"><strong>Prompt Specification</strong></a>
  </p>

  [![Next.js 15](https://img.shields.io/badge/Next.js-15-161615?style=flat-square)](./package.json)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.8-0F766E?style=flat-square)](./tsconfig.json)
  [![Drizzle ORM](https://img.shields.io/badge/Drizzle-Neon%20PostgreSQL-F5B700?style=flat-square)](./drizzle.config.ts)
  [![Vitest](https://img.shields.io/badge/Tests-70%20Passing-16A34A?style=flat-square)](./tests)
  [![CI](https://img.shields.io/badge/CI-GitHub%20Actions-161615?style=flat-square)](./.github/workflows/ci.yml)
  [![Prompts](https://img.shields.io/badge/Prompts-Documented-161615?style=flat-square)](./PROMPTS.md)
</div>

---

## Why Organise?

Generic AI planners generate static bullet lists that break the moment you try to run a real event:
- **Budgets overshoot** the organizer's actual ceiling.
- **Sessions overlap** or spill outside the venue booking window with awkward timestamps (`10:28`).
- **Venues get double-booked** across overlapping dates.
- **Simultaneous RSVPs oversell capacity** under concurrent traffic.
- **Public pages leak** internal budgets, vendor notes, or platform branding.

**Organise** solves every one of these failure modes by pairing a **3-role LLM orchestration loop** with **synchronous deterministic TypeScript guardrails**, **atomic PostgreSQL row locks**, and **route-isolated white-label microsites**.

---

## Product Showcase

| Landing & 1-Click Sample Workspace | Organizer Dashboard & Events Calendar |
| :---: | :---: |
| ![Landing Page](./public/screenshots/landing.png) | ![Dashboard & Calendar](./public/screenshots/dashboard.png) |
| **Chronological Schedule Timeline** | **White-Label Public Microsite (`/e/[slug]`)** |
| ![Schedule Timeline](./public/screenshots/schedule-timeline.png) | ![White-Label Microsite](./public/screenshots/public-microsite.png) |

---

## System Architecture

```text
  Organizer Brief (/dashboard)
         │
         ▼  POST /api/plan (Real-Time SSE Stream)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 0. Pre-Flight Gate (runDeterministicGuardrails)                     │
  │    • Aborts early (400/409) on seatLimit > capacity or venue clash  │
  └──────────────────────────────┬──────────────────────────────────────┘
                                 ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 1. Mastermind — Strategist (Groq · qwen/qwen3.8-27b)                │
  │    • Sets INR category budget caps, risk hypotheses & page modules  │
  └──────────────────────────────┬──────────────────────────────────────┘
                                 ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 2. Workhorse — Planner & Patcher (Gemini · gemini-3.8-flash)        │
  │    • Drafts 15-min aligned schedule (:00/:15/:30/:45), INR budget,  │
  │      countdown checklist & attendee-facing publicModules JSON       │
  └──────────────────────────────┬──────────────────────────────────────┘
                                 ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 3. Verification Gate (Deterministic TS + Devil's Advocate 120B)     │
  │    • TS Math: sum(plannedAmount) <= totalBudget                     │
  │    • TS Bounds: zero overlaps, strict [start, end], venue collision │
  │    • Critic: audits setup/cleanup buffers, catering & contingency   │
  │    • Bounded 2-Iteration Repair Loop + collectRepairDiffs safety net│
  └──────────────────────────────┬──────────────────────────────────────┘
                                 ▼
     TOCTOU Re-Check + Batched Persistence (Neon PostgreSQL / Drizzle)
          ┌──────────────────────┴──────────────────────┐
          ▼                                             ▼
   Organizer Studio                              White-Label Microsite
   /dashboard · /venues · /events/[id]           /e/[slug]
   • Monthly Events Calendar & Search            • Zero Organise branding
   • Vertical Schedule Timeline (CRUD)           • Zero budgets / audits
   • Inline INR Spend Tracker + Add Items        • Atomic FOR UPDATE RSVP
   • Checklist CRUD + Guest CSV & QR Check-In    • Printable QRCodeSVG Pass
```

---

## Engineering & Architecture

| Capability | Implementation | Source |
| :--- | :--- | :--- |
| **Hybrid Multi-Agent Loop** | Bounded 2-iteration loop (`Mastermind` → `Workhorse` → `Guardrails + Devil's Advocate`) streaming live SSE progress with structured Zod validation at every hop. | [`src/lib/agents.ts`](./src/lib/agents.ts), [`PROMPTS.md`](./PROMPTS.md) |
| **Cross-Provider Failover** | Automatic failover (`Groq ↔ Gemini`) on `429`, `502`/`503`/`404`, timeouts (`AbortSignal.timeout`), or malformed JSON/Zod errors, failing fast on non-retryable bugs, with an offline deterministic synthesizer fallback. | [`src/lib/llm.ts`](./src/lib/llm.ts) |
| **Deterministic Guardrails** | Pure TypeScript engine guaranteeing `sum(plannedAmount) <= totalBudget`, zero schedule overlaps, strict `[start, end]` containment, `seatLimit <= venue.capacity`, and 15-minute schedule snapping (`:00`, `:15`, `:30`, `:45`). | [`src/lib/guardrails.ts`](./src/lib/guardrails.ts) |
| **Concurrency-Safe RSVPs** | 2-statement `neon-http` transaction (`SELECT ... FOR UPDATE` + conditional `INSERT`/`UPDATE`) prevents overbooking under simultaneous signups and routes overflow to `WAITLIST`. | [`src/actions/rsvp.ts`](./src/actions/rsvp.ts), [`src/actions/events.ts`](./src/actions/events.ts) |
| **White-Label Isolation** | Dedicated `(public-event)` route group with zero platform navbar, zero Organise branding, zero internal budgets/audits, and isolated `generateMetadata`. | [`src/app/(public-event)/e/[slug]/page.tsx`](./src/app/(public-event)/e/[slug]/page.tsx) |
| **Full-Stack SaaS Workspace** | Search & filter events, sticky monthly Events Calendar, editable vertical Schedule Timeline, inline INR budget spend tracker, checklist CRUD, Guest CSV export, and QR check-in. | [`src/components/platform/`](./src/components/platform/) |
| **Clean SaaS Presentation** | Public and organizer UIs speak plain product language (zero leaked model names, SQL locks, or internal agent labels), while [`README.md`](./README.md) & [`PROMPTS.md`](./PROMPTS.md) document the full internals. | [`src/app/(platform)/page.tsx`](./src/app/(platform)/page.tsx) |

---

## Quick Start & Product Flow

1. **Sample Workspace (`/`)**
   - Click **"Open sample workspace"** on the landing page.
   - Idempotently seeds `demo@organise.app`, **3 reusable venues** (`Main Innovation Auditorium`, `Skyline Rooftop Lounge`, `Lab 302 Workshop Studio`), and a starter event (`AI Builders Summit 2026`).
2. **Generate a New Event (`/dashboard`)**
   - Click a preset (**College AI Hackathon**, **50-Guest Birthday Party**, or **1-Day Web Workshop**) or write your own brief, then click **"Generate event plan"**.
   - Watch the 5-stage verification pipeline stream live via SSE.
3. **Explore the Dashboard & Calendar (`/dashboard`)**
   - Use the **Events Calendar** on the right to inspect scheduled dates and jump to events.
   - Search by title/venue or filter by event type (`Hackathon`, `Workshop`, `Conference`, `Party`).
4. **Operate the Event Workspace (`/events/[id]`)**
   - **Overview & Readiness**: Review verification status, copy/open the public guest link, and toggle or add tasks to the prep checklist.
   - **Schedule**: Inspect the vertical chronological timeline (aligned to `:00` / `:15` / `:30` / `:45` intervals) and add or remove sessions.
   - **Budget**: Track planned vs. actual INR spend inline and add new expense line items.
   - **Guests**: Approve/waitlist RSVPs, check in attendees by `ORG-XXXXXXXX` ticket code, or export the guest list to CSV.
5. **Test White-Label Isolation & QR Passes (`/e/[slug]`)**
   - Open the public guest page in an incognito tab—verify zero Organise branding or budget exposure, submit an RSVP, and generate a scannable `QRCodeSVG` pass.

---

## Verification & Test Coverage

All checks run offline with zero external API keys required:

| Check | Command | Coverage |
| :--- | :--- | :--- |
| **TypeScript** | `npm run typecheck` | Strict `tsc --noEmit` across app, actions, DB schema, and tests |
| **Lint** | `npm run lint` | Next.js ESLint rules |
| **Unit & Integration** | `npm test` | **9 test files, 70 passing tests**: schemas, scrypt/HMAC auth, LLM 429/timeout failover, deterministic guardrails & repairs, 2-iteration agent loop, API/actions, 50-way concurrent RSVP race, challenger edge cases, and white-label isolation |
| **Production Build** | `npm run build` | Optimized Next.js 15 App Router production bundle |

<details>
<summary><strong>Test Suite Breakdown (9 files · 70 passing tests)</strong></summary>

- [`tests/agents.test.ts`](./tests/agents.test.ts) — Multi-agent 2-iteration repair loop & fallback paths
- [`tests/guardrails.test.ts`](./tests/guardrails.test.ts) — Budget cap, overlap, bounds, and deterministic repair math
- [`tests/llm-fallback.test.ts`](./tests/llm-fallback.test.ts) — `Groq ↔ Gemini` failover on `429`/`503`/timeout & strict `DISABLE_DETERMINISTIC_FALLBACK` mode
- [`tests/rsvp-concurrency.test.ts`](./tests/rsvp-concurrency.test.ts) — Atomic `SELECT ... FOR UPDATE` seat-cap enforcement
- [`tests/white-label.test.ts`](./tests/white-label.test.ts) — Zero Organise branding/budget leakage on `/e/[slug]`
- [`tests/challenger-regression.test.ts`](./tests/challenger-regression.test.ts) — Edge-case regressions (0-budget, 1-ms window, overnight IST shifts, nested SDK 429 shapes, 50 concurrent RSVPs)
- [`tests/api-and-actions.test.ts`](./tests/api-and-actions.test.ts), [`tests/auth-session.test.ts`](./tests/auth-session.test.ts), [`tests/schemas.test.ts`](./tests/schemas.test.ts)

</details>

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 15 (App Router, Server Actions, SSE Route Handler), React 19, TypeScript |
| **UI & Styling** | Tailwind CSS v4, `Space Grotesk`, `DM Sans`, `JetBrains Mono`, `lucide-react`, `sonner`, `qrcode.react` |
| **Database & ORM** | Neon Serverless PostgreSQL (`@neondatabase/serverless`), Drizzle ORM (`drizzle-orm`, `drizzle-kit`) |
| **AI & Validation** | Groq (`groq-sdk`), Google Gemini (`@google/genai`), Zod (`zod`) |
| **Testing** | Vitest (`vitest`) |

---

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill in DATABASE_URL, AUTH_SECRET, GEMINI_API_KEY, and GROQ_API_KEY

# 3. Push schema to Neon & start dev server
npm run db:push
npm run dev
```

Open `http://localhost:3000`.

---

## Prompt & Brand Assets

- **Runtime & Build Prompts**: [`PROMPTS.md`](./PROMPTS.md)
- **Brand Kit & Icons**: [`public/brand/`](./public/brand/)
