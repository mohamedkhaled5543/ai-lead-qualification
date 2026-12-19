'use strict';
/**
 * Scoring engine tests. Run: node tests/scoring.test.js
 * No dependencies — plain Node assertions.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { scoreLead, tierFor, parseBudget, validateAiScore, THRESHOLDS } =
  require(path.join(__dirname, '..', 'gui', 'scoring.js'));

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

const samples = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'examples', 'sample-leads.json'), 'utf8'));
const byName = Object.fromEntries(samples.map((l) => [l.name, scoreLead(l)]));

check('enterprise urgent buyer is HOT', () => {
  assert.strictEqual(byName['Mona ElDin'].tier, 'HOT');
  assert.ok(byName['Mona ElDin'].score >= THRESHOLDS.hot);
});

check('approved-budget demo request is HOT', () => {
  assert.strictEqual(byName['Sara Mahmoud'].tier, 'HOT');
});

check('mid-budget quarterly evaluator is WARM or HOT, never COLD', () => {
  assert.notStrictEqual(byName['Omar Adel'].tier, 'COLD');
});

check('small-budget 6-month comparer is not HOT', () => {
  assert.notStrictEqual(byName['Lina Samy'].tier, 'HOT');
});

check('casual browser with no budget/timeline is COLD', () => {
  assert.strictEqual(byName['Karim Nasser'].tier, 'COLD');
});

check('student research lead is COLD', () => {
  assert.strictEqual(byName['Youssef Ali'].tier, 'COLD');
});

check('every sample returns the full structured schema', () => {
  for (const result of Object.values(byName)) {
    assert.ok(Number.isInteger(result.score) && result.score >= 0 && result.score <= 100);
    assert.ok(['HOT', 'WARM', 'COLD'].includes(result.tier));
    for (const k of ['intent', 'budget_fit', 'urgency']) {
      assert.ok(['high', 'medium', 'low'].includes(result[k]), k);
    }
    assert.ok(Array.isArray(result.reasoning) && result.reasoning.length >= 3);
    assert.ok(result.next_action.length > 10);
    assert.ok(result.follow_up_message.length > 20);
    const subtotal = result.subscores.intent + result.subscores.budget + result.subscores.urgency;
    assert.strictEqual(result.score, Math.min(100, subtotal));
  }
});

check('tier thresholds are exact', () => {
  assert.strictEqual(tierFor(75), 'HOT');
  assert.strictEqual(tierFor(74), 'WARM');
  assert.strictEqual(tierFor(45), 'WARM');
  assert.strictEqual(tierFor(44), 'COLD');
});

check('budget parsing handles k/m/commas/strings', () => {
  assert.strictEqual(parseBudget('$45,000'), 45000);
  assert.strictEqual(parseBudget('20k'), 20000);
  assert.strictEqual(parseBudget('1.5m'), 1500000);
  assert.strictEqual(parseBudget(''), null);
  assert.strictEqual(parseBudget(null), null);
});

check('empty lead still scores safely as COLD', () => {
  const r = scoreLead({});
  assert.strictEqual(r.tier, 'COLD');
  assert.ok(r.score < THRESHOLDS.warm);
});

check('validateAiScore accepts valid AI output and rejects garbage', () => {
  const ok = validateAiScore({
    score: 88, tier: 'HOT', intent: 'high', budget_fit: 'high', urgency: 'high',
    reasoning: ['strong signals'], next_action: 'call now', follow_up_message: 'hi',
  });
  assert.strictEqual(ok.tier, 'HOT');
  assert.strictEqual(ok.scored_by, 'ai');
  assert.strictEqual(validateAiScore(null), null);
  assert.strictEqual(validateAiScore({ score: 'banana' }), null);
  assert.strictEqual(validateAiScore({ score: 140 }), null);
  const fixedTier = validateAiScore({ score: 30, tier: 'SUPERHOT' });
  assert.strictEqual(fixedTier.tier, 'COLD');
});

console.log('\nAll ' + passed + ' scoring tests passed.');
for (const [name, r] of Object.entries(byName)) {
  console.log(' ', name.padEnd(14), String(r.score).padStart(3), r.tier);
}
