// Shows the Support Impact circle in each match row.
// Clicking View details shows each support?s stats, weights, and points.
// Gets the numbers from scoring.js and formats them for display.
import { calculateSupportComparison, comparisonMetrics, comparisonCategories } from './scoring.js';


function formatSupportValue(value, decimals, unit, signed = false) {
  if (value == null) return '—';
  const rounded = Number(value.toFixed(decimals));
  return rounded.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }) + unit;
}

function makeSupportComparison({ score, metrics, sennaScore, enemyScore, enemyName, enemyClass }) {
  const table = document.createElement('table');
  const caption = document.createElement('caption');
  const scoreLabel = document.createElement('strong');
  scoreLabel.textContent = score === null ? 'Matchup Impact unavailable'
    : `Matchup Impact ${score}% | Senna ${sennaScore.toFixed(2)} vs. ${enemyName} ${enemyScore.toFixed(2)} (${enemyClass})`;
  const explanation = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'How the score works';
  explanation.append(summary,
    'Each weighted stat starts at half its weight. The matchup adjustment is added to that midpoint, with each stat capped between zero and its weight. ' +
    'Small combined totals have less influence for healing and shielding, damage totals, gold, experience, lane lead, crowd control time, vision score, and time dead. ' +
    'Roaming, ally saves, picks, kills, and KDA use the size of the gap and how one-sided it was. ' +
    'Support Impact is the Senna score rounded up to a whole percent and capped at 100%. ' +
    'Ties and missing comparisons keep the midpoint. The total is the sum of all weighted stats.'
  );
  caption.append(scoreLabel, explanation);
  table.appendChild(caption);
  const head = table.createTHead();
  const headings = head.insertRow();
  for (const label of ['Support stat', 'Senna', enemyName, 'Difference', 'Senna weight', 'Enemy weight', 'Senna pts', 'Enemy pts']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    headings.appendChild(cell);
  }
  for (const category of comparisonCategories) {
    const body = table.createTBody();
    const heading = body.insertRow();
    heading.className = 'support-category';
    const title = document.createElement('th');
    title.scope = 'rowgroup';
    title.colSpan = 8;
    title.textContent = category.label;
    heading.appendChild(title);
    for (const { index } of category.stats) {
      const [label, decimals, unit, actualDecimals, , lowerIsBetter] = comparisonMetrics[index];
      const { value, expected, weight, enemyWeight, points, enemyPoints } = metrics[index];
      const row = body.insertRow();
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = label;
      row.appendChild(name);
      row.insertCell().textContent = formatSupportValue(value, actualDecimals, unit);
      row.insertCell().textContent = formatSupportValue(expected, actualDecimals, unit);
      const difference = Number.isFinite(value) && Number.isFinite(expected) ? value - expected : null;
      const delta = row.insertCell();
      delta.textContent = formatSupportValue(difference, decimals, unit === '%' ? ' pp' : unit, true);
      if (difference) delta.className = (lowerIsBetter ? difference < 0 : difference > 0)
        ? 'build-rate-positive' : 'build-rate-negative';
      for (const statWeight of [weight, enemyWeight]) {
        row.insertCell().textContent = formatSupportValue(statWeight || null, 0, '%');
      }
      for (const [statWeight, contribution] of [[weight, points], [enemyWeight, enemyPoints]]) {
        const cell = row.insertCell();
        cell.textContent = formatSupportValue(statWeight ? statWeight / 2 + (contribution ?? 0) : null, 2, '');
        if (contribution) cell.className = contribution > 0 ? 'build-rate-positive' : 'build-rate-negative';
      }
    }
  }
  return table;
}

function makeSupportImpactCell(match, score, isComplete) {
  const impactCell = document.createElement('div');
  impactCell.className = 'match-support-impact';
  const scoreRing = document.createElement('div');
  scoreRing.className = 'support-score-ring';
  const scoreValue = document.createElement('span');

  const scoreColor = score == null ? '#303d50'
    : score >= 70 ? '#14d98b'
    : score >= 50 ? '#d5e84a'
    : score >= 30 ? '#f59742'
    : '#ef646d';
  scoreRing.style.setProperty('--score-fill', `${score ?? 0}%`);
  scoreRing.style.setProperty('--score-color', scoreColor);
  scoreValue.textContent = score == null ? '\u2014' : `${score}%`;
  scoreRing.setAttribute('aria-label', score == null ? 'Support score unavailable' : `Support score ${score} percent`);
  scoreRing.setAttribute('role', 'img');
  scoreRing.appendChild(scoreValue);
  const compare = document.createElement('button');
  compare.type = 'button';
  compare.className = 'support-compare-trigger';
  compare.textContent = 'View details';
  compare.setAttribute('aria-expanded', 'false');
  const comparisonPanel = document.createElement('div');
  comparisonPanel.id = `support-comparison-${match.matchId}`;
  comparisonPanel.className = 'support-comparison';
  comparisonPanel.hidden = true;
  compare.setAttribute('aria-controls', comparisonPanel.id);
  compare.addEventListener('click', () => {
    const open = comparisonPanel.hidden;
    comparisonPanel.hidden = !open;
    compare.setAttribute('aria-expanded', String(open));
    compare.textContent = open ? 'Hide details' : 'View details';
    if (!open) return;
    if (!isComplete()) {
      comparisonPanel.textContent = 'Matchup Impact is available after all matches load.';
      return;
    }
    if (!comparisonPanel.querySelector('table')) {
      comparisonPanel.replaceChildren(makeSupportComparison(calculateSupportComparison(match)));
    }
  });
  impactCell.append(scoreRing, compare);
  return { impactCell, comparisonPanel };
}

export { formatSupportValue, makeSupportImpactCell };
