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

const { match } = fixtures[0];
for (const [names, expectedClass, reference] of [
  [['Kaisa', "Kai'Sa", 'Kai’Sa'], 'Marksman', 'Ashe'],
  [['LeeSin', 'Lee Sin'], 'Diver', 'Elise'],
  [['Zoe'], 'Burst', 'Neeko'],
  [['Ahri', 'Twisted Fate'], 'Burst', 'Neeko'],
  [['Heimerdinger', 'Taliyah'], 'Battlemage', 'Swain'],
  [['Ivern'], 'Enchanter', 'Nami'],
  [['Kayle', 'Gangplank'], 'Marksman', 'Ashe'],
  [['Cho’Gath', 'Nunu & Willump'], 'Vanguard', 'Leona'],
  [['Wukong', 'MonkeyKing', 'Rek’Sai'], 'Diver', 'Elise'],
  [['K’Sante', 'Bel’Veth'], 'Skirmisher', 'Sylas'],
  [['Poppy'], 'Warden', 'Braum'],
  [['Nocturne', 'Kha’Zix'], 'Assassin', 'Pyke'],
]) {
  const compare = champion => calculateSupportComparison({
    ...match, enemySupportStats: { ...match.enemySupportStats, champion },
  });
  const expectedWeights = compare(reference).metrics.map(metric => metric.enemyWeight);
  for (const champion of names) {
    const result = compare(champion);
    assert.equal(result.enemyClass, expectedClass, champion);
    assert(Number.isFinite(result.score), champion);
    assert.deepEqual(result.metrics.map(metric => metric.enemyWeight), expectedWeights, champion);
  }
}

for (const champion of ['Sett', 'Volibear', 'DrMundo', 'Dr. Mundo', 'Garen', 'Nasus',
  'Trundle', 'Mordekaiser', 'Shyvana', 'Aatrox', 'Darius', 'Illaoi', 'Udyr', 'Urgot', 'Yorick']) {
  const result = calculateSupportComparison({
    ...match, enemySupportStats: { ...match.enemySupportStats, champion },
  });
  assert.equal(result.enemyClass, 'Juggernaut', champion);
  assert(Number.isFinite(result.score), champion);
  const weights = result.metrics.map(metric => metric.enemyWeight);
  assert.deepEqual(weights, [18, 0, 6, 0, 3, 5, 8, 5, 2, 4, 1, 1, 3, 3, 1, 2, 2, 11, 23, 2]);
  assert.equal(weights.reduce((total, weight) => total + weight, 0), 100);
}

console.log('Support Impact scoring and opponent class weights verified.');
