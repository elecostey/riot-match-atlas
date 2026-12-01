// Loads saved matches, labels each build, and calculates Support Impact.
// Handles Update and shares filter changes with the summary cards,
// Performance panels, and Match History.
import { int, duration, makeItemIcon, makeChampionPortrait, makeRuneRow, runeCatalog } from '../../shared/league-ui.js';
import { createMatchFilterState, selectMatchupMatches, selectHistoryMatches } from '../match-filters/match-filters.js';
import { createMatchHistory } from '../match-history/match-history.js';
import { buildTypes, buildType } from '../performance/performance.js';
import { createPerformanceView } from '../performance/performance-view.js';
import { calculateSupportComparison } from '../support-impact/scoring.js';
import { supportAverage, visibleRankLabel, renderOverviewStats, loadSoloRank } from './overview.js';

export function initializeDashboard() {
  const byId = id => document.getElementById(id);
  const results = byId('results');
  const notice = byId('notice');
  const resumeButton = byId('resume-btn');
  const updateButton = byId('update-btn');
  const setupPanel = byId('account-setup');
  const setupForm = byId('setup-form');
  const setupFields = byId('setup-account-fields');
  const setupPlatform = byId('setup-platform');
  const setupSubmit = byId('setup-submit');
  const setupStatus = byId('setup-status');
  let setupPoll;

  function showSetup(status) {
    clearTimeout(setupPoll);
    setupPanel.hidden = status.ready;
    results.hidden = !status.ready;
    updateButton.hidden = !status.ready;
    if (status.ready) return;

    if (!setupPlatform.childElementCount) {
      for (const platform of status.platforms) {
        const option = document.createElement('option');
        option.value = option.textContent = platform;
        setupPlatform.appendChild(option);
      }
      setupPlatform.value = status.platform;
    }
    const running = status.phase === 'starting' || status.phase === 'importing';
    setupFields.hidden = status.configured;
    setupSubmit.disabled = running || !status.keyConfigured;
    setupSubmit.textContent = running ? 'Importing...' : status.configured ? 'Continue import' : 'Import matches';
    setupStatus.textContent = status.error || (!status.keyConfigured
      ? 'Set RIOT_API_KEY in .env and restart the server.'
      : status.phase === 'starting' ? 'Checking your Riot account...'
        : status.phase === 'importing' ? `${status.checked} games checked · ${status.saved} Senna matches saved this run`
          : 'Imports ranked Solo/Duo games played as Senna support this season.');
    if (running) setupPoll = setTimeout(pollSetup, 1500);
  }

  async function pollSetup() {
    try {
      const response = await fetch('/api/setup');
      if (!response.ok) throw new Error();
      const status = await response.json();
      if (status.ready) {
        if (!await load()) throw new Error();
      } else showSetup(status);
    } catch {
      setupStatus.textContent = 'Waiting for the local server...';
      setupPoll = setTimeout(pollSetup, 3000);
    }
  }

  setupForm.addEventListener('submit', async event => {
    event.preventDefault();
    setupSubmit.disabled = true;
    try {
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Match-Atlas': 'setup' },
        body: JSON.stringify({ riotId: byId('setup-riot-id').value, platform: setupPlatform.value }),
      });
      const status = await response.json();
      if (!response.ok) throw new Error(status.error);
      if (status.ready) await load();
      else showSetup(status);
    } catch (error) {
      setupStatus.textContent = error.message || 'Could not start the import.';
      setupSubmit.disabled = false;
    }
  });

  const state = {
    matches: [],
    loading: false, updating: false, complete: false, supportScores: new Map(), supportComparisons: new Map()
  };

  function setNotice(message, type = 'info') {
    notice.textContent = message;
    notice.className = `notice ${type}`;
    notice.hidden = !message;
  }

  function setLoading(loading) {
    state.loading = loading;
    updateButton.disabled = loading || state.updating;
    matchHistory.updateSortControls();
    resumeButton.hidden = loading || state.updating || state.complete;
  }


  const filters = createMatchFilterState();
  const performanceView = createPerformanceView({
    state, filters, int, makeItemIcon, makeChampionPortrait, makeRuneRow, runeCatalog, supportAverage,
    onHistoryChange: renderMatchHistory,
  });
  const matchHistory = createMatchHistory({
    state, filters, int, duration, visibleRankLabel, makeItemIcon, makeChampionPortrait, makeRuneRow,
    onMatchupChange: updateHistoryFilter,
    onHistoryChange: renderMatchHistory,
    onPerformanceChange: performanceView.updatePerformanceSelection,
  });

  function updateHistoryFilter() {
    const hasHybrid = state.matches.some(match => match.buildType === 'Hybrid');
    if (state.complete && !hasHybrid) {
      if (filters.buildType === 'Hybrid') filters.buildType = null;
    }
    const availableBuildTypes = buildTypes.filter(type => type !== 'Hybrid' || hasHybrid);
    const { rank, rankLabel, championFilters } = matchHistory;
    const matchup = selectMatchupMatches(state.matches, championFilters, rank);
    filters.matchupIds = matchup.filtered ? new Set(matchup.matches.map(match => match.matchId)) : null;
    performanceView.renderBuildWinRates(matchup.matches.filter(match => !match.remake), availableBuildTypes, {
      hasChampionFilter: matchup.hasChampionFilter, rankLabel: rank ? rankLabel : '',
    });
    renderMatchHistory();
  }

  function renderMatchHistory() {
    const selected = filters.buildType;
    const { showVictories, showDefeats } = matchHistory;
    const { itemRecord, secondaryRecords } = performanceView.selectedRecords();
    const performanceRecords = [itemRecord, ...secondaryRecords].filter(Boolean);
    matchHistory.renderActiveFilters(itemRecord, secondaryRecords);
    const { overviewMatches, visibleMatches } = selectHistoryMatches(state.matches, {
      matchupIds: filters.matchupIds, buildType: selected, performanceRecords, showVictories, showDefeats,
    });
    renderOverviewStats(overviewMatches, visibleMatches, state);
    performanceView.updateEnemyMatches(overviewMatches);

    matchHistory.renderRows(visibleMatches, Boolean(performanceRecords.length));
  }

  function stats() {
    matchHistory.refresh();
    updateHistoryFilter();
  }

  async function load() {
    if (state.loading || state.updating) return;
    setLoading(true);
    setNotice('Reading saved matches...', 'loading');
    try {
      const response = await fetch('/api/matches?all=1');
      let payload;
      try { payload = await response.json(); }
      catch { throw new Error(`Server returned an unexpected response (HTTP ${response.status}).`); }
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      if (payload.hasMore) throw new Error('Restart the local server to load all saved matches.');
      if (payload.setup) {
        showSetup(payload.setup);
        if (!payload.setup.ready) {
          setNotice('');
          return false;
        }
      }
      if (!state.complete) void loadSoloRank();
      results.hidden = false;

      const scores = new Map();
      const comparisons = new Map();
      for (const match of payload.matches) {
        if (match.remake) continue;
        match.buildType = buildType(match.itemNames, match.perks);
        const comparison = calculateSupportComparison(match);
        scores.set(match, comparison.score);
        if (comparison.score !== null) comparisons.set(match, comparison.metrics);
      }
      state.matches = payload.matches;
      matchHistory.resetPage();
      state.supportScores = scores;
      state.supportComparisons = comparisons;
      state.complete = true;
      setNotice(`Loaded ${int(state.matches.length)} matches.`, 'success');
    } catch (error) {
      setNotice(`${error.message} ${state.matches.length ? 'Previously loaded games are still shown.' : ''}`, 'error');
      return false;
    } finally {
      setLoading(false);
      stats();
    }
    return true;
  }

  resumeButton.addEventListener('click', load);
  updateButton.addEventListener('click', async () => {
    if (state.loading || state.updating) return;
    state.updating = true;
    setLoading(false);
    updateButton.textContent = 'Updating...';
    setNotice('Checking the latest 100 Ranked Solo/Duo games...', 'loading');
    let update;
    try {
      const response = await fetch('/api/matches/refresh', {
        method: 'POST',
        headers: { 'X-Match-Atlas': 'refresh' },
      });
      update = await response.json();
      if (!response.ok) throw new Error(update.error || `HTTP ${response.status}`);
    } catch (error) {
      setNotice(error.message, 'error');
      return;
    } finally {
      state.updating = false;
      updateButton.textContent = 'Update';
      setLoading(false);
    }

    void loadSoloRank();
    if (await load()) {
      const added = update.saved === 1 ? '1 new Senna match' : `${update.saved} new Senna matches`;
      const unavailable = update.unavailable ? ` ${update.unavailable} matches unavailable.` : '';
      setNotice(`Update complete. ${added} saved.${unavailable}`, 'success');
    }
  });

  void load();
}
