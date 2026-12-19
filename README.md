# 🎯 AI Lead Qualification & Sales Automation

An end-to-end lead qualification system: an **n8n workflow** that scores every
incoming lead **HOT / WARM / COLD** by buying intent, budget fit and urgency —
using an LLM with structured JSON output and a deterministic rule-based
fallback — plus a **product-style dashboard GUI** running the exact same
scoring model in the browser.

Built by [Mohammed Khaled Hassan](https://github.com/mohamedkhaled5543) — AI
Engineer (Generative AI · LLMs · RAG · Agentic AI · AI Automation).

![LeadPulse AI dashboard](docs/screenshots/dashboard.png)

## The problem

Sales teams lose deals in the first hour: hot leads wait in an inbox next to
students and casual browsers, follow-up depends on who happens to check email,
and nobody can explain *why* a lead was prioritised. This system scores every
lead the moment it arrives, explains the score, routes the follow-up, and
remembers the history.

## Architecture

```mermaid
flowchart LR
    A[Lead source<br/>form / CRM / ads] -->|POST /webhook/lead| B[Webhook trigger]
    B --> C[Validate &amp; normalize]
    C --> D[LLM scoring<br/>structured JSON]
    D --> E{Valid AI output?}
    E -->|yes| F[Parse + validate schema]
    E -->|no / AI down| G[Rule-based fallback<br/>same weights]
    F --> H{Route by tier}
    G --> H
    H -->|HOT ≥ 75| I[Sales alert<br/>Slack / Telegram]
    I --> J[CRM opportunity<br/>+ follow-up task]
    H -->|WARM 45–74| K[Nurture email<br/>sequence queue]
    H -->|COLD &lt; 45| L[Long-term nurture]
    J --> M[(Lead memory<br/>lead_history)]
    K --> M
    L --> M
    M --> N[Scored response<br/>to caller]
    O[Dashboard GUI] -.->|optional POST new leads| B
    O -.->|same scoring model, offline| O
```

## Features

- **Structured AI scoring** — OpenAI-compatible chat completions call returns
  a strict JSON schema: `score`, `tier`, `intent`, `budget_fit`, `urgency`,
  `subscores`, `reasoning[]`, `next_action`, `follow_up_message`.
- **Never drops a lead** — if the LLM fails or returns invalid output, a
  rule-based engine with identical weights scores the lead instead, and
  `scored_by` records which path ran.
- **Tier routing** — HOT: instant sales alert + CRM opportunity + follow-up
  task. WARM: nurture sequence enrollment. COLD: long-term nurture with a
  60–90 day re-qualification window.
- **Lead memory** — every scored lead is stored with reasoning and history, so
  re-engagement can be re-scored in context.
- **Product GUI** (`gui/index.html`) — dark SaaS dashboard with KPI cards,
  tier donut + score distribution charts, searchable/filterable pipeline,
  lead detail view with full reasoning, add-lead form scored live, follow-up
  queue, CSV export, and optional webhook sync to n8n. Works fully offline;
  data persists in `localStorage`, seeded with 12 realistic demo leads.
- **One scoring model, three surfaces** — GUI, n8n fallback and LLM prompt
  share weights (intent 40 · budget 30 · urgency 30) and thresholds
  (HOT ≥ 75 · WARM 45–74 · COLD < 45), verified by tests.

## Scoring model

Full detail in [`docs/scoring-model.md`](docs/scoring-model.md). In short:
intent reads buying language in the message, budget fit uses stated-budget
bands, urgency reads the timeline. Every point is explained in `reasoning[]`.

## Run the GUI

No build step, no dependencies:

```bash
git clone https://github.com/mohamedkhaled5543/ai-lead-qualification.git
cd ai-lead-qualification/gui
python -m http.server 8000
# open http://localhost:8000
```

(Or simply open `gui/index.html` in a browser — keep `scoring.js` beside it.)
In **Settings**, paste your n8n webhook URL to also POST new GUI leads into
the automation; scoring keeps working offline if the webhook is unreachable.

## Import the n8n workflow

1. In n8n: **Workflows → Import from File** →
   `workflow/ai-lead-qualification.n8n.json`.
2. Set environment variables (see [`.env.example`](.env.example)):
   `OPENAI_API_KEY` (required for AI scoring), `SLACK_WEBHOOK_URL`,
   `CRM_API_URL` / `CRM_API_KEY`, `MEMORY_API_URL` / `MEMORY_API_KEY`,
   optionally `OPENAI_BASE_URL`, `OPENAI_MODEL`, `NURTURE_API_URL`.
3. Activate the workflow and POST a lead to the webhook:

```bash
curl -X POST https://your-n8n.example.com/webhook/lead \
  -H "Content-Type: application/json" \
  -d @examples/webhook-payload.json
```

The workflow ships with pinned sample data, so you can execute it manually in
n8n before wiring real endpoints. Alert/CRM/memory nodes are HTTP placeholders
with `continueOnError` — point them at Slack/Telegram, your CRM
(HubSpot/Pipedrive/Sheets) and a `lead_history` table (Postgres/Supabase), or
swap in native n8n nodes.

## Webhook contract

**Request** (`examples/webhook-payload.json`):

```json
{
  "name": "Sara Mahmoud",
  "company": "Nile Retail Group",
  "email": "sara.mahmoud@nileretail.com",
  "budget": 45000,
  "timeline": "this month",
  "source": "Website demo form",
  "message": "We need pricing and a proposal to implement..."
}
```

**Response** (`examples/scored-response.json`): `ok`, the normalised `lead`,
the full `qualification` object, the `routing` decision, and memory status.

## Tests

```bash
node tests/scoring.test.js
```

11 dependency-free tests: tier behaviour on sample leads, exact thresholds,
budget parsing, schema completeness, and AI-output validation. The n8n
fallback was additionally verified to match the GUI engine score-for-score.

## Project structure

```
├── workflow/ai-lead-qualification.n8n.json   Importable n8n workflow (16 nodes)
├── gui/
│   ├── index.html                            Dashboard GUI (offline, localStorage)
│   └── scoring.js                            Shared scoring engine (browser + Node)
├── docs/scoring-model.md                     Weights, tiers, schema, tuning
├── examples/                                 Sample leads, webhook payload, scored response
├── tests/scoring.test.js                     Scoring engine tests
├── .env.example                              Environment placeholders (no real keys)
└── LICENSE                                   MIT
```

## Screenshots

### Dashboard — KPIs, tier distribution and score bands
![Dashboard](docs/screenshots/dashboard.png)

### Lead pipeline — search, tier filters and follow-up queue
![Lead pipeline](docs/screenshots/pipeline.png)

### Lead detail — structured reasoning, next action and follow-up message
![Lead detail](docs/screenshots/lead-detail.png)
> The GUI runs locally in seconds (see above) — KPI cards, tier charts,
> pipeline table, lead reasoning drawer and follow-up queue included.

## Honest scope

This is a portfolio-grade automation system with demo data. The GUI stores
leads in the browser only; production use should persist to the memory store
via the workflow. LLM scoring needs your own API key (any OpenAI-compatible
provider); without one, the rule-based engine handles scoring. CRM, alert and
memory integrations are documented HTTP placeholders, ready to point at real
endpoints — no fake "connected" claims.

## License

MIT — see [LICENSE](LICENSE).
