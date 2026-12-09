# ORGANISE (`organise.`)

> **Three AI minds. Zero event chaos.**

Organise is an AI-powered event operations studio built with Next.js App Router, Neon Serverless PostgreSQL, Drizzle ORM, and a **3-Agent War Room** backed by deterministic TypeScript guardrails and isolated white-label attendee microsites.

---

## Live Deployment

- **Live Project URL**: `https://organise-demo.vercel.app` *(replace with your deployed Vercel production URL before submission)*
- **Prompt & Orchestration Docs**: [`PROMPTS.md`](./PROMPTS.md)

---

## Key Capabilities

1. **3-Agent War Room (`POST /api/plan` SSE Stream)**
   - **Mastermind (Groq — `qwen/qwen3.8-27b`)**: Analyzes the organizer prompt, venue capacity/amenities, existing venue bookings, and INR budget ceiling to produce budget category caps, recommended microsite modules, and risk hypotheses.
   - **Workhorse (Gemini — `gemini-3.8-flash`)**: Generates the chronological schedule, itemized INR budget, countdown checklist, and attendee-facing dynamic microsite modules (`public_modules`).
   - **Deterministic TS Guardrails + Devil's Advocate (Groq — `openai/gpt-oss-120b`)**: Pure TypeScript checks verify zero budget overruns (`sum(plannedAmount) <= totalBudget`), zero schedule overlaps or out-of-window timestamps, `seatLimit <= venue.capacity`, and zero venue date/time collisions. The Critic audits setup/cleanup buffers, catering/AV realism, and contingency reserves.
   - **Bounded 2-Iteration Repair Loop**: Flagged items are patched by Workhorse in Iteration 2 (`wasFixedByCritic = true`), with `enforceDeterministicRepairs` as a final safety net.
   - **Automatic 429 / Transient Cross-Provider Fallback**: `src/lib/llm.ts` automatically fails over between Groq and Gemini on rate limits (`429`), `502`/`503`/`404`, timeouts, or malformed JSON, and falls back cleanly to a local deterministic synthesizer if both keys are absent.

2. **Strictly Isolated White-Label Microsites (`/e/[slug]`)**
   - Rendered inside `src/app/(public-event)/` with **zero** platform navigation, **zero** Organise branding, and **zero** exposure of budgets, checklists, or agent audit logs.
   - `generateMetadata` outputs the event's own title and tagline so `"Organise"` never leaks into public browser tabs.
   - Dynamically renders 8 domain-specific section types (`prize_pool`, `tracks`, `dress_code`, `menu`, `prerequisites`, `learning_outcomes`, `speaker_bio`, `highlights`), FAQ accordion, custom RSVP questions, live `tabular-nums` seat counter, and printable **`QRCodeSVG`** event passes (`ORG-XXXXXXXX`).

3. **Concurrency-Safe Atomic RSVP & Organizer Check-In**
   - Public RSVPs (`src/actions/rsvp.ts`) and organizer guest approvals (`src/actions/events.ts`) use a 2-statement `neon-http` transaction (`SELECT ... FOR UPDATE` followed by a conditional `INSERT`/`UPDATE`) so PostgreSQL `READ COMMITTED` evaluates a fresh post-lock snapshot and strictly prevents overbooking under concurrent submissions.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 15 (App Router, Server Actions, SSE Route Handler), React 19, TypeScript |
| **Styling & UI** | Tailwind CSS v4, `lucide-react`, `sonner`, `qrcode.react`, `tabular-nums` typography |
| **Database & ORM** | Neon Serverless PostgreSQL (`@neondatabase/serverless`), Drizzle ORM (`drizzle-orm`, `drizzle-kit`) |
| **AI Providers** | Groq (`groq-sdk`) + Google Gemini (`@google/genai`) + Zod (`zod`) |
| **Testing** | Vitest (`vitest`) |

---

## Quick Start for Judges (1-Click Demo Flow)

1. Open the landing page (`/`) and click **"Demo Organizer Login"**.
   - Idempotently seeds `demo@organise.app`, **3 reusable venues** (`Main Innovation Auditorium`, `Skyline Rooftop Lounge`, `Lab 302 Workshop Studio`), and **1 starter event** (`AI Builders Summit 2026`).
2. On `/dashboard`, click any of the **3 one-click Demo Presets**:
   - **College AI Hackathon** (`₹75,000`, `120` seats, approval required)
   - **50-Guest Birthday Party** (`₹45,000`, `50` seats, instant QR pass)
   - **1-Day Web Workshop** (`₹30,000`, `45` seats, instant QR pass)
3. Click **"Launch 3-Agent War Room"** to watch Mastermind, Workhorse, Deterministic Guardrails, and Devil's Advocate stream live via SSE.
4. Inspect the **4-Tab Event Workspace** (`/events/[id]`): **Audit & Readiness**, **Schedule**, **Budget** (inline actual spend tracking), and **Guests** (approve/waitlist + QR ticket check-in).
5. Open the **White-Label Public Microsite** (`/e/[slug]`) in a new or incognito window, submit an RSVP, and generate a scannable QR Event Pass.

---

## Local Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your credentials (never commit `.env.local`):

```bash
cp .env.example .env.local
```

Required variables in `.env.local`:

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
npm test            # Offline Vitest unit & integration suite
npm run build       # Production Next.js build (works cleanly without live DB/LLM keys)
```

---

## Documented Prompts

All system prompts (`MASTERMIND_SYSTEM_PROMPT`, `WORKHORSE_SYSTEM_PROMPT`, `CRITIC_SYSTEM_PROMPT`), JSON user payloads, schema contracts, normalization rules, and deterministic guardrail checks are documented in full in [`PROMPTS.md`](./PROMPTS.md).
