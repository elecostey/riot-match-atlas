// Checks the Support Impact totals and points for each stat in example matches.
// Checks that points stay within their limits and missing opponents leave no score.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateSupportComparison } from '../frontend/features/support-impact/scoring.js';
const fixtures = JSON.parse(readFileSync(new URL('./support-impact-fixtures.json', import.meta.url), 'utf8'));

for (const { match, summary, points } of fixtures) {
  const { metrics, ...actual } = calculateSupportComparison(match);
  const { sennaScore, enemyScore, ...labels } = actual;
  const { sennaScore: expectedSenna, enemyScore: expectedEnemy, ...expectedLabels } = summary;
  assert.deepEqual(labels, expectedLabels, match.matchId);
  assert(Math.abs(sennaScore - expectedSenna) < 1e-10, match.matchId);
  assert(Math.abs(enemyScore - expectedEnemy) < 1e-10, match.matchId);
  assert.equal(metrics.length, points.length, match.matchId);
  for (const [index, metric] of metrics.entries()) {
    const expected = points[index];
    [metric.points, metric.enemyPoints].forEach((value, player) => {
      if (expected[player] === null) assert.equal(value, null, match.matchId);
      else assert(typeof value === 'number' && Math.abs(value - expected[player]) < 1e-10, match.matchId);
    });
  }
  for (const { weight, enemyWeight, points, enemyPoints } of metrics) {
    assert(Math.abs(points ?? 0) <= weight / 2, match.matchId);
    assert(Math.abs(enemyPoints ?? 0) <= enemyWeight / 2, match.matchId);
  }
  assert.equal(calculateSupportComparison({ ...match, enemySupportStats: null }).score, null);
  const unknownOpponent = { ...match.enemySupportStats, champion: 'Unknown' };
  assert.equal(calculateSupportComparison({ ...match, enemySupportStats: unknownOpponent }).score, null);
}

console.log('Support Impact scoring verified for Nami, Bard, and Gragas.');
