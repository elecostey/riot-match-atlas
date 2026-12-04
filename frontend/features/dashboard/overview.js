// Shows the Solo/Duo rank and LP from the rank endpoint.
// Updates the Matches, Win Rate, KDA, and Support Impact summary cards
// from the groups of matches chosen by the dashboard filters.
import { int } from '../../shared/league-ui.js';
import { summarizeMatches } from '../performance/performance.js';
import { formatSupportValue } from '../support-impact/breakdown.js';

const byId = id => document.getElementById(id);

function supportAverage(samples, index) {
  const values = samples.map(sample => sample[index]).filter(value => value != null);
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function renderOverviewStats(matches, visibleMatches, { complete, supportScores }) {
  const scores = visibleMatches.map(match => [supportScores.get(match)]);
  byId('stat-support-impact').textContent = formatSupportValue(
    complete ? supportAverage(scores, 0) : null, 1, '%'
  );
  const { games, wins, kda } = summarizeMatches(matches);
  byId('stat-matches').textContent = int(games);
  byId('stat-winrate').textContent = complete && games ? `${Math.round(wins / games * 100)}%` : '—';
  byId('stat-record').textContent = `${wins}W / ${games - wins}L`;
  byId('stat-kda').textContent = games ? kda.toFixed(2) : '—';
}

function visibleRankLabel({ tier, division }) {
  if (!tier) return '\u2014';
  const name = tier.charAt(0).toUpperCase() + tier.slice(1).toLowerCase();
  if (['Master', 'Grandmaster', 'Challenger'].includes(name)) return name;
  const number = { I: 1, II: 2, III: 3, IV: 4 }[division];
  return number ? `${name} ${number}` : name;
}

async function loadSoloRank(url = '/api/rank', isCurrent = () => true) {
  const rank = byId('stat-rank');
  const lp = byId('stat-rank-lp');
  const emblem = byId('stat-rank-emblem');
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Rank request failed');
    const data = await response.json();
    if (!isCurrent()) return;
    rank.textContent = data.ranked ? visibleRankLabel(data) : 'Unranked';
    lp.textContent = data.ranked ? `${int(data.lp)} LP` : '\u2014';
    const emblemTier = data.ranked ? data.tier.toLowerCase() : '';
    emblem.hidden = !/^(iron|bronze|silver|gold|platinum|emerald|diamond|master|grandmaster|challenger)$/.test(emblemTier);
    if (!emblem.hidden) emblem.src = `/rank-emblems/${emblemTier}.png`;
  } catch {
    if (!isCurrent()) return;
    rank.textContent = '\u2014';
    lp.textContent = 'Rank unavailable';
    emblem.hidden = true;
  }
}

export { supportAverage, visibleRankLabel, renderOverviewStats, loadSoloRank };
