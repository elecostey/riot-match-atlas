// Shows each match with its items, runes, team portraits, and lobby rank.
// Handles match pages and sorting, and connects the Insight filters to the dashboard.
// Uses breakdown.js for each match's Support Impact score and details.
import { createChampionFilter, championsForFilter } from '../match-filters/match-filters.js';
import { compositionTypes } from '../match-filters/team-composition.js';
import { matchupLineup, buildColorClass } from '../performance/performance.js';
import { makeSupportImpactCell } from '../support-impact/breakdown.js';

export function createMatchHistory({
  state, filters, int, duration, visibleRankLabel, makeItemIcon, makeChampionPortrait, makeRuneRow,
  onMatchupChange, onHistoryChange, onPerformanceChange,
}) {
  const byId = id => document.getElementById(id);

  const matchList = byId('match-list');
  const victoryFilter = byId('victory-filter');
  const lobbyRankFilter = byId('lobby-rank-filter');
  const clearFiltersButton = byId('clear-insight-filters');
  const defeatFilter = byId('defeat-filter');
  const previousMatchesButton = byId('previous-matches');
  const nextMatchesButton = byId('next-matches');
  const historyPageSize = 20;
  const supportSortButton = byId('support-sort');
  const lobbyRankSortButton = byId('lobby-rank-sort');
  let hasLobbyRanks = false;
  let historyPage = 0;
  let historySort = null;
  let showAllChips = false;
  let matchRows = new Map();

  const shortDate = value => value ? new Intl.DateTimeFormat(undefined, {month:'short',day:'numeric',year:'numeric'}).format(new Date(value)) : 'Unknown';

  function makeCell(parent, klass, primary, secondary) {
    const col = document.createElement('div');
    const heading = document.createElement('div');
    heading.className = `metric-main ${klass}`;
    heading.textContent = primary;
    col.appendChild(heading);
    if (secondary !== undefined) {
      const desc = document.createElement('div');
      desc.className = 'metric-sub';
      desc.textContent = secondary;
      col.appendChild(desc);
    }
    parent.appendChild(col);
    return col;
  }

  function makeMatchupGroup(name, champions, patch) {
    const group = document.createElement('div');
    group.className = 'matchup-team';
    const label = document.createElement('span');
    label.className = 'matchup-team-label';
    label.textContent = name;
    const portraits = document.createElement('div');
    portraits.className = 'matchup-team-portraits';
    for (const [role, champion] of champions) {
      const portrait = makeChampionPortrait(champion, patch);
      portrait.title = role ? `${role}: ${champion || 'Unknown'}` : champion;
      portrait.setAttribute('aria-label', portrait.title);
      portraits.appendChild(portrait);
    }
    group.append(label, portraits);
    return group;
  }

  function makeRow(m) {
    const row = document.createElement('article');
    row.className = `match-row ${m.remake ? 'remake' : m.win ? 'win' : 'loss'}`;
    row.title = m.matchId;

    const patch = /^\d+\.\d+(?=\.|$)/.exec(m.gameVersion || '')?.[0];
    const outcome = document.createElement('div');
    outcome.className = 'result-label';
    outcome.textContent = m.remake ? 'REMAKE' : m.win ? 'VICTORY' : 'DEFEAT';
    const buildCell = document.createElement('div');
    buildCell.appendChild(outcome);
    row.appendChild(buildCell);

    const ratio = (m.kills + m.assists) / Math.max(m.deaths, 1);
    makeCell(row, '', `${m.kills} / ${m.deaths} / ${m.assists}`, `${ratio.toFixed(2)} KDA`);
    const matchup = document.createElement('div');
    matchup.className = 'matchup-portraits';
    matchup.append(
      makeMatchupGroup('Allies', matchupLineup(m.allyChampions, m.allyAdc, m.champion), patch),
      makeMatchupGroup('Enemies', matchupLineup(m.enemyChampions, m.opponentAdc, m.opposingSupport), patch),
    );
    const matchupCell = document.createElement('div');
    matchupCell.appendChild(matchup);
    row.appendChild(matchupCell);
    let comparisonPanel;
    if (m.remake) {
      makeCell(row, '', '\u2014');
    } else {
      const impact = makeSupportImpactCell(m, state.supportScores.get(m), () => state.complete);
      row.appendChild(impact.impactCell);
      comparisonPanel = impact.comparisonPanel;
    }
    const snapshot = !m.importedLobbyRank && !m.lobbyRank?.historical ? m.lobbyRank : null;
    const rankLabel = m.importedLobbyRank || (snapshot ? visibleRankLabel(snapshot) : '—');
    const rankCell = hasLobbyRanks ? makeCell(row, 'lobby-rank-cell', rankLabel) : null;
    if (rankCell && snapshot?.tier) {
      rankCell.title = `${snapshot.rankedPlayers} of ${snapshot.players} players ranked in Solo/Duo at sync. Captured ${new Date(snapshot.capturedAt).toLocaleString()}.`;
      if (Number.isFinite(snapshot.captureDelayMs)) {
        const minutes = Math.floor(snapshot.captureDelayMs / 60000);
        const elapsed = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
          : minutes > 0 ? `${minutes}m` : '<1m';
        rankCell.title += ` Captured ${elapsed} after the match.`;
      }
    }
    makeCell(row, 'date-cell', shortDate(m.timestamp), duration(m.duration));

    const items = document.createElement('div');
    items.className = 'match-items';
    const orderedItems = m.items.map((id, slot) => ({
      id,
      name: m.itemNames[slot] || `Item #${id}`,
      time: m.itemCompletionMs?.[slot],
    })).filter(item => item.id && item.id !== 3364);
    orderedItems.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    for (const item of orderedItems) {
      items.appendChild(makeItemIcon(item.id, item.name, patch, item.time));
    }
    if (items.childElementCount) buildCell.appendChild(items);
    const type = m.buildType;

    if (type) {
      const build = document.createElement('div');
      build.className = `match-build ${buildColorClass(type)}`;
      build.textContent = `${type} build`;
      buildCell.appendChild(build);
    }
    if (m.perks) {
      const runes = makeRuneRow(m.perks, patch);
      if (runes.childElementCount) buildCell.appendChild(runes);
    }

    if (comparisonPanel) row.appendChild(comparisonPanel);
    return row;
  }

  const championFilters = [
    ['ally-team', 'allyChampions'],
    ['ally-adc', 'allyAdc'],
    ['enemy-team', 'enemyChampions'],
    ['opponent-adc', 'opponentAdc'],
    ['opponent', 'opposingSupport'],
  ].map(([id, field]) => createChampionFilter(id, field, {
    choices: () => state.matches.flatMap(match => championsForFilter(match, field)),
    onSelect: onMatchupChange,
  }));

  const compositionControls = ['enemy', 'ally'].map(side => {
    const heading = side === 'enemy' ? 'Enemy composition' : 'Ally composition';
    const summary = byId(side + '-composition-label');
    const options = byId(side + '-composition-options');
    const inputs = compositionTypes.map(type => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = type;
      label.append(input, type);
      options.append(label);
      input.addEventListener('change', onMatchupChange);
      return input;
    });
    return { side, heading, summary, inputs };
  });
  const selectedCompositions = () => Object.fromEntries(compositionControls.map(({ side, inputs }) =>
    [side, inputs.filter(input => input.checked).map(input => input.value)]));
  const clearCompositions = () => {
    for (const { inputs } of compositionControls) {
      for (const input of inputs) input.checked = false;
    }
  };

  function renderRows(visibleMatches, hasPerformanceFilters) {
    const hasCompletedMatches = state.matches.some(match => !match.remake);
    const visible = visibleMatches.length;
    const filtering = Boolean(filters.buildType || filters.matchupIds || hasPerformanceFilters
      || !victoryFilter.checked || !defeatFilter.checked);
    historyPage = Math.min(historyPage, Math.max(0, Math.ceil(visible / historyPageSize) - 1));
    const offset = historyPage * historyPageSize;
    const page = sortHistoryMatches(visibleMatches).slice(offset, offset + historyPageSize);
    const rows = new Map(page.map(match => [match, matchRows.get(match) ?? makeRow(match)]));
    if (page.some((match, index) => matchList.children[index] !== rows.get(match))
        || page.length !== matchList.childElementCount) {
      matchList.replaceChildren(...rows.values());
    }
    matchRows = rows;
    byId('history-pages').hidden = visible <= historyPageSize;
    previousMatchesButton.disabled = offset === 0;
    nextMatchesButton.disabled = offset + page.length >= visible;
    byId('pagination-label').textContent = visible
      ? `${int(offset + 1)}–${int(offset + page.length)} of ${int(visible)} matches` : '';
    byId('empty-state').hidden = filtering || hasCompletedMatches || !state.complete;
    byId('history-filter-empty').hidden = !filtering || visible > 0 || state.loading;
  }

  function lobbyRankSortValue(match) {
    const snapshot = match.lobbyRank;
    const label = match.importedLobbyRank || (snapshot && !snapshot.historical ? visibleRankLabel(snapshot) : '');
    const [tier, division] = label.trim().toLowerCase().split(/\s+/);
    const index = ['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond',
      'master', 'grandmaster', 'challenger'].indexOf(tier);
    if (index < 0) return null;
    const number = Number(division) || { i: 1, ii: 2, iii: 3, iv: 4 }[division] || 4;
    return index * 4 + (index < 7 ? 4 - number : 0);
  }

  const dateSortColumn = [byId('played-sort'), 'Played', match => match.timestamp ?? null];
  const defaultHistorySort = { column: dateSortColumn, direction: 1 };
  const historySortColumns = [
    [supportSortButton, 'Support Impact', match => state.supportScores.get(match)],
    [lobbyRankSortButton, 'Lobby Rank', lobbyRankSortValue],
    dateSortColumn,
  ];

  function sortHistoryMatches(matches) {
    const { column, direction } = historySort ?? defaultHistorySort;
    if (column) {
      const [, , value] = column;
      matches.sort((a, b) => {
        const first = value(a);
        const second = value(b);
        if (first == null) return second == null ? 0 : 1;
        if (second == null) return -1;
        return direction * (second - first);
      });
    }
    return matches;
  }

  function applyHistorySort() {
    const { column, direction } = historySort ?? defaultHistorySort;
    for (const entry of historySortColumns) {
      const [button, label] = entry;
      const order = entry === column ? direction : 0;
      button.firstElementChild.textContent = order === 1 ? '\u2193' : order === -1 ? '\u2191' : '\u2195';
      button.setAttribute('aria-label', entry === dateSortColumn
        ? `Sort by date, ${order === 1 ? 'oldest' : 'newest'} first`
        : order === 1 ? `${label} sorted highest first. Sort lowest first`
        : order === -1 ? `${label} sorted lowest first. Restore match order` : `Sort ${label} highest first`);
    }
  }

  for (const column of historySortColumns) {
    column[0].addEventListener('click', () => {
      const current = historySort ?? defaultHistorySort;
      const previous = current.column === column ? current.direction : 0;
      historySort = previous === -1 ? null : { column, direction: previous === 1 ? -1 : 1 };
      applyHistorySort();
      historyPage = 0;
      onHistoryChange();
    });
  }

  victoryFilter.addEventListener('change', onHistoryChange);
  lobbyRankFilter.addEventListener('change', onMatchupChange);
  defeatFilter.addEventListener('change', onHistoryChange);

  function addFilterClearButton(input, label, clear) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'insight-filter-clear';
    button.textContent = '\u00d7';
    button.setAttribute('aria-label', 'Clear ' + label);
    button.hidden = true;
    button.addEventListener('click', clear);
    input.parentElement.append(button);
    return button;
  }

  const rankClearButton = addFilterClearButton(lobbyRankFilter, 'lobby rank', () => {
    lobbyRankFilter.value = '';
    onMatchupChange();
  });
  const championClearButtons = championFilters.map(filter =>
    addFilterClearButton(filter.input, filter.input.labels[0].textContent, () => filter.clear()));

  clearFiltersButton.addEventListener('click', () => {
    filters.buildType = null;
    filters.itemKey = null;
    filters.secondaryKeys.clear();
    lobbyRankFilter.value = '';
    victoryFilter.checked = true;
    defeatFilter.checked = true;
    championFilters.forEach(filter => filter.clear(false));
    clearCompositions();
    showAllChips = false;
    onMatchupChange();
  });

  function renderActiveFilters(itemRecord, secondaryRecords) {
    const toolbar = byId('active-history-filters');
    const chips = [];
    const addChip = (description, clear) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'history-filter-chip';
      button.setAttribute('aria-label', 'Clear ' + description);
      const close = document.createElement('span');
      close.setAttribute('aria-hidden', 'true');
      close.textContent = '×';
      button.append(description, close);
      button.addEventListener('click', clear);
      chips.push(button);
    };
    if (filters.buildType) addChip('Build: ' + filters.buildType, () => {
      filters.buildType = null;
      onMatchupChange();
    });
    for (const record of [itemRecord, ...secondaryRecords]) {
      if (!record) continue;
      const category = record.perks ? 'runes' : record.category;
      const categoryLabel = {
        'full-build': 'Full Build', 'three-core': '3 Items', core: '2 Items', 'first-item': 'First Item',
        items: 'Items', boots: 'Boots', support: 'Support Items', runes: 'Runes', keystones: 'Keystones',
        'enemy-composition': record.name,
      }[category];
      addChip(categoryLabel, () => {
        if (record === itemRecord) filters.itemKey = null;
        else filters.secondaryKeys.delete(category);
        onPerformanceChange(record === itemRecord);
      });
    }
    championFilters.forEach((filter, index) => {
      filter.input.classList.toggle('has-selection', Boolean(filter.selected));
      championClearButtons[index].hidden = !filter.selected;
    });
    rankClearButton.hidden = !lobbyRankFilter.value;
    const selections = selectedCompositions();
    for (const { side, heading, summary } of compositionControls) {
      const count = selections[side].length;
      summary.textContent = count ? heading + ' (' + count + ')' : heading;
      summary.classList.toggle('has-selection', count > 0);
    }
    const hasMoreFilters = Boolean(selections.enemy.length || selections.ally.length || lobbyRankFilter.value || championFilters.some(filter => filter.selected)
      || !victoryFilter.checked || !defeatFilter.checked);
    clearFiltersButton.hidden = chips.length === 0 && !hasMoreFilters;
    if (chips.length <= 3) showAllChips = false;
    toolbar.replaceChildren(...(showAllChips ? chips : chips.slice(0, 3)));
    if (chips.length === 0) toolbar.textContent = hasMoreFilters ? 'No build or table selections' : 'All games';
    if (chips.length > 3) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'history-filter-chip insight-chip-toggle';
      toggle.textContent = showAllChips ? 'Show fewer' : `+${chips.length - 3} more`;
      toggle.setAttribute('aria-expanded', String(showAllChips));
      toggle.addEventListener('click', () => {
        showAllChips = !showAllChips;
        renderActiveFilters(itemRecord, secondaryRecords);
        toolbar.lastElementChild.focus();
      });
      toolbar.append(toggle);
    }
  }

  function changeHistoryPage(delta) {
    historyPage += delta;
    onHistoryChange();
    byId('match-history-scroll').scrollTop = 0;
  }

  previousMatchesButton.addEventListener('click', () => changeHistoryPage(-1));
  nextMatchesButton.addEventListener('click', () => changeHistoryPage(1));

  function refresh() {
    hasLobbyRanks = state.matches.some(match => lobbyRankSortValue(match) !== null);
    lobbyRankFilter.disabled = !hasLobbyRanks;
    lobbyRankSortButton.hidden = !hasLobbyRanks;
    if (!hasLobbyRanks) {
      lobbyRankFilter.value = '';
      if (historySort?.column[0] === lobbyRankSortButton) {
        historySort = null;
        applyHistorySort();
      }
    }
    updateSortControls();
    for (const filter of championFilters) filter.refresh();
  }

  function updateSortControls() {
    supportSortButton.disabled = state.loading || !state.complete || state.supportScores.size === 0;
    lobbyRankSortButton.disabled = !hasLobbyRanks || state.loading || !state.complete;
  }

  return {
    championFilters,
    get compositionSelections() { return selectedCompositions(); },
    get rank() { return lobbyRankFilter.value; },
    get rankLabel() { return lobbyRankFilter.selectedOptions[0]?.textContent; },
    get showVictories() { return victoryFilter.checked; },
    get showDefeats() { return defeatFilter.checked; },
    resetPage() { historyPage = 0; },
    resetAccountFilters() {
      clearCompositions();
      lobbyRankFilter.value = '';
      victoryFilter.checked = true;
      defeatFilter.checked = true;
      for (const filter of championFilters) {
        if (filter.input.value) filter.clear();
      }
      historyPage = 0;
      historySort = null;
      applyHistorySort();
    },
    refresh,
    renderRows,
    renderActiveFilters,
    updateSortControls,
  };
}
