# Scoring Model

Every lead is scored **0–100** from three weighted dimensions. The same model
runs in three places, kept in sync by tests:

| Surface | Where |
|---|---|
| Browser GUI | `gui/scoring.js` (shared, tested) |
| n8n fallback | "Parse AI Output / Rule Fallback" Code node |
| LLM prompt | System prompt in the "AI Score Lead (LLM)" node |

## Weights

| Dimension | Max | What it measures |
|---|---:|---|
| Buying intent | 40 | Language signals in the lead message: buying/pricing/demo/implementation/decision/pain-point/scope/evaluation keywords, named company, business email domain, message detail. Casual-browsing and student/research language subtract points. |
| Budget fit | 30 | Stated budget bands: ≥ $50k → 30, $20–50k → 26, $10–20k → 22, $5–10k → 17, $2–5k → 12, < $2k → 7, unstated → 8 (qualify on first call). |
| Urgency | 30 | Timeline: immediate/this week → 30, this month → 26, this quarter → 20, 3–6 months → 12, exploring/no timeline → 5, unstated → 8. |

## Tiers and routing

| Tier | Score | Routing |
|---|---:|---|
| **HOT** | ≥ 75 | Immediate sales alert (Slack/Telegram) + CRM opportunity + follow-up task due now |
| **WARM** | 45–74 | Nurture email sequence (personalised email today, demo invite in 3 days, re-score on engagement) |
| **COLD** | < 45 | Long-term monthly nurture + memory store, re-qualify in 60–90 days |

## Structured output schema

Both the LLM and the rule-based engine return exactly this shape
(see `examples/scored-response.json`):

```json
{
  "score": 92,
  "tier": "HOT",
  "intent": "high",
  "budget_fit": "high",
  "urgency": "high",
  "subscores": { "intent": 40, "budget": 26, "urgency": 26 },
  "reasoning": ["+9 intent: asks about pricing/proposal", "..."],
  "next_action": "Immediate sales alert: call within 15 minutes...",
  "follow_up_message": "Hi Sara, thanks for reaching out...",
  "scored_by": "ai | rule-based | rule-based-fallback"
}
```

`intent` / `budget_fit` / `urgency` are `high` (≥ 75% of the dimension max),
`medium` (≥ 45%) or `low`.

## Why a rule-based fallback?

LLM calls fail: rate limits, invalid JSON, provider outages. A dropped lead is
worse than a rule-scored lead, so the workflow validates the AI output against
this schema and falls back to the deterministic model when anything is off.
`scored_by` always tells you which path produced the score — no silent
degradation. The fallback is verified to match the GUI engine score-for-score
on the sample leads.

## Tuning

Weights and thresholds live in one place per surface (`WEIGHTS`/`THRESHOLDS`
in `gui/scoring.js`, mirrored in the workflow Code node and LLM prompt).
Adjust budget bands to your average deal size first — that is the dimension
most sensitive to market. Re-run `node tests/scoring.test.js` after any change.
