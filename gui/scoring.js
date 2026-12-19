/**
 * AI Lead Qualification — shared scoring engine.
 *
 * Used by gui/index.html in the browser and by tests/scoring.test.js in Node.
 * The n8n workflow (workflow/ai-lead-qualification.n8n.json) embeds the same
 * rule-based logic as its fallback path when the LLM call fails or returns
 * invalid structured output. Keep the weights/thresholds in sync:
 *   intent 40 · budget fit 30 · urgency 30 · HOT >= 75 · WARM 45-74 · COLD < 45
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LeadScoring = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WEIGHTS = { intent: 40, budget: 30, urgency: 30 };
  const THRESHOLDS = { hot: 75, warm: 45 };

  // Buying-intent signals: [pattern, points, label]
  const INTENT_SIGNALS = [
    [/\b(buy|purchase|sign (a )?contract|procurement|vendor selection)\b/i, 12, 'explicit buying language'],
    [/\b(pricing|price|quote|quotation|cost|proposal)\b/i, 9, 'asks about pricing/proposal'],
    [/\b(demo|trial|pilot|proof of concept|poc)\b/i, 8, 'requests demo/trial/pilot'],
    [/\b(implement|deploy|roll ?out|integrate|integration|migrate)\b/i, 7, 'implementation/integration intent'],
    [/\b(decision|approve|approval|budget approved|sign[- ]off)\b/i, 7, 'decision process mentioned'],
    [/\b(pain|problem|struggling|manual|slow|losing|bottleneck|overwhelmed)\b/i, 5, 'describes a concrete pain point'],
    [/\b(team|department|company[- ]wide|across|scale|scaling)\b/i, 4, 'team/company-wide scope'],
    [/\b(compare|comparing|alternative|competitor|evaluating|evaluation)\b/i, 4, 'actively evaluating options'],
    [/\b(just (looking|browsing|curious)|maybe someday|no rush|research only)\b/i, -10, 'casual browsing language'],
    [/\b(student|homework|assignment|thesis|school project)\b/i, -14, 'non-commercial context'],
  ];

  function parseBudget(budget) {
    if (budget === null || budget === undefined || budget === '') return null;
    if (typeof budget === 'number') return Number.isFinite(budget) ? budget : null;
    const text = String(budget).toLowerCase().replace(/,/g, '');
    const match = text.match(/(\d+(?:\.\d+)?)\s*(k|m|thousand|million)?/);
    if (!match) return null;
    let value = parseFloat(match[1]);
    if (match[2] === 'k' || match[2] === 'thousand') value *= 1000;
    if (match[2] === 'm' || match[2] === 'million') value *= 1000000;
    return value;
  }

  function scoreIntent(lead) {
    const text = [lead.message, lead.need, lead.notes, lead.subject]
      .filter(Boolean).join(' ');
    let score = 6; // baseline: submitted a lead form at all
    const reasons = [];
    for (const [pattern, points, label] of INTENT_SIGNALS) {
      if (pattern.test(text)) {
        score += points;
        reasons.push((points >= 0 ? '+' : '') + points + ' intent: ' + label);
      }
    }
    if (lead.company) { score += 3; reasons.push('+3 intent: named company'); }
    if (lead.email && !/@(gmail|yahoo|hotmail|outlook|icloud)\./i.test(lead.email)) {
      score += 3; reasons.push('+3 intent: business email domain');
    }
    if (text.trim().length >= 140) { score += 3; reasons.push('+3 intent: detailed requirement message'); }
    return { score: clamp(score, 0, WEIGHTS.intent), reasons };
  }

  function scoreBudget(lead) {
    const budget = parseBudget(lead.budget);
    if (budget === null) {
      return { score: 8, label: 'unknown', reasons: ['+8 budget: not stated yet (qualify on first call)'] };
    }
    const bands = [
      [50000, 30, 'enterprise budget (>= $50k)'],
      [20000, 26, 'strong budget ($20k-$50k)'],
      [10000, 22, 'healthy budget ($10k-$20k)'],
      [5000, 17, 'mid budget ($5k-$10k)'],
      [2000, 12, 'small budget ($2k-$5k)'],
      [1, 7, 'minimal budget (< $2k)'],
    ];
    for (const [min, score, label] of bands) {
      if (budget >= min) return { score, label, reasons: ['+' + score + ' budget: ' + label] };
    }
    return { score: 2, label: 'no budget', reasons: ['+2 budget: stated as zero/none'] };
  }

  function scoreUrgency(lead) {
    const text = String(lead.timeline || lead.urgency || '').toLowerCase();
    const bands = [
      [/(immediate|asap|urgent|this week|right away|now)/, 30, 'immediate timeline'],
      [/(this month|30 days|2 weeks|few weeks|by end of month)/, 26, 'within ~30 days'],
      [/(this quarter|q[1-4]|60 days|90 days|2 months|3 months)/, 20, 'within this quarter'],
      [/(6 months|half year|later this year|next quarter)/, 12, '3-6 month horizon'],
      [/(exploring|research|no timeline|someday|next year|unknown)/, 5, 'no defined timeline'],
    ];
    for (const [pattern, score, label] of bands) {
      if (pattern.test(text)) return { score, label, reasons: ['+' + score + ' urgency: ' + label] };
    }
    if (!text) return { score: 8, label: 'unknown', reasons: ['+8 urgency: timeline not stated'] };
    return { score: 14, label: 'stated timeline', reasons: ['+14 urgency: timeline stated ("' + lead.timeline + '")'] };
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function tierFor(score) {
    if (score >= THRESHOLDS.hot) return 'HOT';
    if (score >= THRESHOLDS.warm) return 'WARM';
    return 'COLD';
  }

  function labelFor(subScore, max) {
    const ratio = subScore / max;
    if (ratio >= 0.75) return 'high';
    if (ratio >= 0.45) return 'medium';
    return 'low';
  }

  function nextActionFor(tier) {
    if (tier === 'HOT') return 'Immediate sales alert: call within 15 minutes, send proposal slot, create CRM opportunity.';
    if (tier === 'WARM') return 'Start nurture sequence: personalised email today, demo invite in 3 days, re-score on engagement.';
    return 'Long-term nurture: add to monthly newsletter and memory store; re-qualify in 60-90 days.';
  }

  function followUpMessage(lead, tier) {
    const first = String(lead.name || 'there').trim().split(/\s+/)[0];
    const company = lead.company ? ' at ' + lead.company : '';
    if (tier === 'HOT') {
      return 'Hi ' + first + ', thanks for reaching out' + company + '. Based on your timeline and requirements, ' +
        'I can share a tailored proposal and a short demo this week. Would tomorrow morning work for a 20-minute call?';
    }
    if (tier === 'WARM') {
      return 'Hi ' + first + ', thanks for your interest' + company + '. I put together a short overview of how teams ' +
        'like yours solve this, plus pricing guidance. Want me to send it over, or book a quick demo?';
    }
    return 'Hi ' + first + ', thanks for getting in touch' + company + '. I will keep you posted with practical ' +
      'resources on this topic, and whenever the timing is right we can pick it up from there.';
  }

  /**
   * Score one lead.
   * @param {object} lead {name, company, email, budget, timeline, message, source}
   * @returns structured result matching docs/scoring-model.md schema.
   */
  function scoreLead(lead) {
    lead = lead || {};
    const intent = scoreIntent(lead);
    const budget = scoreBudget(lead);
    const urgency = scoreUrgency(lead);
    const score = clamp(Math.round(intent.score + budget.score + urgency.score), 0, 100);
    const tier = tierFor(score);
    return {
      score,
      tier,
      intent: labelFor(intent.score, WEIGHTS.intent),
      budget_fit: labelFor(budget.score, WEIGHTS.budget),
      urgency: labelFor(urgency.score, WEIGHTS.urgency),
      subscores: { intent: intent.score, budget: budget.score, urgency: urgency.score },
      reasoning: intent.reasons.concat(budget.reasons, urgency.reasons),
      next_action: nextActionFor(tier),
      follow_up_message: followUpMessage(lead, tier),
      scored_by: 'rule-based',
    };
  }

  /** Validate an LLM structured-output object; returns it normalised or null. */
  function validateAiScore(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const score = Number(obj.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) return null;
    const tier = ['HOT', 'WARM', 'COLD'].includes(obj.tier) ? obj.tier : tierFor(score);
    const pick = (v) => (['high', 'medium', 'low'].includes(v) ? v : 'medium');
    return {
      score: Math.round(score),
      tier,
      intent: pick(obj.intent),
      budget_fit: pick(obj.budget_fit),
      urgency: pick(obj.urgency),
      subscores: obj.subscores && typeof obj.subscores === 'object' ? obj.subscores : null,
      reasoning: Array.isArray(obj.reasoning) ? obj.reasoning.map(String)
        : [String(obj.reasoning || 'AI-scored lead')],
      next_action: String(obj.next_action || nextActionFor(tier)),
      follow_up_message: String(obj.follow_up_message || ''),
      scored_by: 'ai',
    };
  }

  return { WEIGHTS, THRESHOLDS, parseBudget, tierFor, scoreLead, validateAiScore };
});
