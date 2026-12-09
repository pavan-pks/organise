# ORGANISE (`organise.`)

> **AI-orchestrated event operations studio with deterministic guardrails, concurrency-safe ticketing, and isolated white-label attendee microsites.**

Organise turns a natural-language event brief into a conflict-free schedule (snapped to clean 15-minute intervals), an itemized INR budget within a strict rupee cap, a countdown prep checklist, and an isolated public registration microsite with scannable QR passes.

- **Prompt & Orchestration Docs**: [`PROMPTS.md`](./PROMPTS.md)
- **Test Suite**: `9` Vitest files, `70` passing tests (`npm test`)

---

## Architecture Overview

```text
  Organizer Brief (/dashboard)
         │
         ▼  POST /api/plan (SSE Stream)
  ┌──────────────────────────────────────────────────────────────┐
  │ 1. Mastermind (Groq · qwen/qwen3.8-27b)                      │
  │    Analyzes brief, venue capacity, existing bookings & cap   │
  └──────────────────────────┬───────────────────────────────────┘
                             ▼
  ┌──────────────────────────────────────────────────────────────┐
  │ 2. Workhorse (Gemini · gemini-3.8-flash)                     │
  │    Drafts 15-min aligned schedule, INR budget & microsite    │
  └──────────────────────────┬───────────────────────────────────┘
                             ▼
  ┌──────────────────────────────────────────────────────────────┐
  │ 3. Deterministic TS Guardrails + Devil's Advocate (120B)     │
  │    • sum(plannedAmount) <= totalBudget                       │
  │    • Zero schedule overlaps & strict [start, end] bounds     │
  │    • seatLimit <= venue.capacity & zero venue collisions     │
  │    • Bounded 2-iteration repair loop + safety-net repairs    │
  └──────────────────────────┬───────────────────────────────────┘
                             ▼
             Atomic Save to Neon PostgreSQL (Drizzle)
          ┌──────────────────┴──────────────────┐
          ▼                                     ▼
   Organizer Workspace                   White-Label Microsite
   /events/[id]                          /e/[slug]
   • Readiness & Checklist               • Zero Organise branding
   • Vertical Schedule Timeline          • Zero budgets or audit logs
   • Inline INR Spend Tracker            • Atomic FOR UPDATE RSVPs
   • Guest Approval & QR Check-In        • Printable QRCodeSVG Passes
```

---

## Key Engineering Highlights for Evaluators

1. **Multi-Agent Orchestration + Cross-Provider Failover ([`src/lib/agents.ts`](src/lib/agents.ts), [`src/lib/llm.ts`](src/lib/llm.ts))**
   - **Mastermind** sets category budget caps, risk hypotheses, and relevant microsite modules.
   - **Workhorse** generates the run-of-show (aligned to `:00`, `:15`, `:30`, `:45` boundaries), itemized INR budget, countdown checklist, and attendee-facing `publicModules`.
   - **Devil's Advocate** audits setup/cleanup buffers, per-head catering realism, and contingency reserves.
   - **Bounded 2-Iteration Repair Loop**: Flagged items are patched in Iteration 2 (`wasFixedByCritic = true`), backed by `enforceDeterministicRepairs` as a final mathematical guarantee.
   - **Automatic Cross-Provider Fallback**: [`src/lib/llm.ts`](src/lib/llm.ts) fails over between Groq and Gemini on `429` rate limits, `502`/`503`/`404`, timeouts, or malformed JSON, and falls back to a deterministic synthesizer when API keys are absent.

2. **Deterministic TypeScript Guardrails ([`src/lib/guardrails.ts`](src/lib/guardrails.ts))**
   - Enforces `sum(plannedAmount) <= totalBudget` in integer INR.
   - Enforces zero schedule overlaps, strict `[eventStart, eventEnd]` containment, `seatLimit <= venue.capacity`, and zero venue date/time collisions against existing reservations.
   - Snaps packed/repaired schedule slots to 15-minute boundaries whenever the event window allows.

3. **Concurrency-Safe Atomic RSVPs & Check-In ([`src/actions/rsvp.ts`](src/actions/rsvp.ts), [`src/actions/events.ts`](src/actions/events.ts))**
   - Public RSVPs and organizer guest approvals use a 2-statement `neon-http` transaction (`SELECT ... FOR UPDATE` followed by conditional `INSERT`/`UPDATE`) so PostgreSQL `READ COMMITTED` evaluates a fresh post-lock snapshot and prevents overbooking under concurrent requests.
   - Overflow registrations route cleanly to `WAITLISTED`; approved guests receive a unique `ORG-XXXXXXXX` pass rendered via `QRCodeSVG`.

4. **Strict White-Label Microsite Isolation ([`src/app/(public-event)/e/[slug]/page.tsx`](src/app/(public-event)/e/[slug]/page.tsx))**
   - Public attendee pages live in a separate route group `(public-event)` with zero platform navigation, zero Organise branding, and zero exposure of internal budgets, checklists, or audit logs (verified by [`tests/white-label.test.ts`](tests/white-label.test.ts)).
   - `generateMetadata` outputs only the event's own title and tagline.

5. **Clean SaaS Frontend & Workspace ([`src/app/(platform)/`](src/app/(platform)/))**
   - **Landing Page (`/`)**: SaaS value proposition with 1-click **"Open sample workspace"** demo access and email auth (no internal model/database jargon exposed to end users).
   - **Dashboard (`/dashboard`)**: Collapsible event planner with 3 sample templates, event cards, and a sticky monthly **Events Calendar** ([`src/components/platform/events-calendar.tsx`](src/components/platform/events-calendar.tsx)).
   - **Event Workspace (`/events/[id]`)**: 4-tab studio featuring Plan Readiness & Checklist, a vertical **Schedule Timeline**, an inline **Budget** actual-spend tracker, and **Guests** approval + QR check-in.
   - **Venues (`/venues`)**: CRUD manager for reusable spaces, capacities, and amenities.

---

## 5-Minute Evaluator Walkthrough

1. Open `/` and click **"Open sample workspace"**.
   - Idempotently seeds `demo@organise.app`, **3 venues** (`Main Innovation Auditorium`, `Skyline Rooftop Lounge`, `Lab 302 Workshop Studio`), and **1 starter event** (`AI Builders Summit 2026`).
2. On `/dashboard`, click a template (**College AI Hackathon**, **50-Guest Birthday Party**, or **1-Day Web Workshop**) and click **"Generate event plan"** to watch the real-time SSE verification pipeline stream.
3. Inspect the **Events Calendar** on the right side of `/dashboard` to browse scheduled events by date.
4. Open an event workspace (`/events/[id]`) to review:
   - **Overview & Readiness**: verification checks and interactive prep checklist.
   - **Schedule**: chronological vertical timeline with `:00` / `:15` / `:30` / `:45` intervals.
   - **Budget**: category breakdown and inline actual-spend tracking.
   - **Guests**: approve/waitlist submissions and check in guests via ticket code.
5. Click **"Open guest page"** (`/e/[slug]`) in a new/incognito tab, submit an RSVP, and generate a printable QR Event Pass.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 15 (App Router, Server Actions, SSE Route Handler), React 19, TypeScript |
| **Styling & UI** | Tailwind CSS v4, `Space Grotesk`, `DM Sans`, `JetBrains Mono`, `lucide-react`, `sonner`, `qrcode.react` |
| **Database & ORM** | Neon Serverless PostgreSQL (`@neondatabase/serverless`), Drizzle ORM (`drizzle-orm`, `drizzle-kit`) |
| **AI & Validation** | Groq (`groq-sdk`), Google Gemini (`@google/genai`), Zod (`zod`) |
| **Testing** | Vitest (`vitest`) |

---

## Local Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` (or `.env`) and fill in your credentials:

```bash
cp .env.example .env.local
```

Required variables:

```env
DATABASE_URL="postgresql://user:password@ep-example.us-east-2.aws.neon.tech/organise?sslmode=require"
AUTH_SECRET="replace-with-32-plus-char-random-secret"
GEMINI_API_KEY="your-gemini-api-key"
GROQ_API_KEY="your-groq-api-key"
```

Optional model overrides (defaults shown):

```env
GROQ_MASTERMIND_MODEL="qwen/qwen3.8-27b"
GEMINI_WORKHORSE_MODEL="gemini-3.8-flash"
GEMINI_FALLBACK_MODEL="gemini-3.5-flash-lite"
GROQ_CRITIC_MODEL="openai/gpt-oss-120b"
```

### 3. Push Database Schema & Run Dev Server

```bash
npm run db:push
npm run dev
```

Open `http://localhost:3000`.

---

## Verification Commands

```bash
npm run typecheck   # TypeScript check (tsc --noEmit)
npm run lint        # ESLint / Next.js lint check
npm test            # Vitest suite (9 files, 70 tests)
npm run build       # Production Next.js build
```
