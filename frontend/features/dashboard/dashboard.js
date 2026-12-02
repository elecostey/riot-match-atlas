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

const serverLabels = {
  EUW1: 'Europe West (EUW)',
  EUN1: 'Europe Nordic & East (EUNE)',
  NA1: 'North America (NA)',
  LA1: 'Latin America North (LAN)',
  LA2: 'Latin America South (LAS)',
  BR1: 'Brazil (BR)',
  OC1: 'Oceania (OCE)',
  KR: 'Korea (KR)',
  JP1: 'Japan (JP)',
  TR1: 'Türkiye (TR)',
  RU: 'Russia (RU)',
  ME1: 'Middle East (ME)',
  PH2: 'Philippines (PH)',
  SG2: 'Southeast Asia (SEA)',
  TH2: 'Thailand (TH)',
  TW2: 'Taiwan (TW)',
  VN2: 'Vietnam (VN)',
};

export function initializeDashboard() {
  const byId = id => document.getElementById(id);
  const results = byId('results');
  const notice = byId('notice');
  const resumeButton = byId('resume-btn');
  const updateButton = byId('update-btn');
  const backfillButton = byId('backfill-btn');
  const setupPanel = byId('account-setup');
  const setupForm = byId('setup-form');
  const setupFields = byId('setup-account-fields');
  const setupPlatform = byId('setup-platform');
  const setupSubmit = byId('setup-submit');
  const setupStatus = byId('setup-status');
  const accountName = byId('account-name');
  const accountPicker = byId('account-picker');
  const addAccount = byId('add-account');
  const signOut = byId('sign-out');
  const cancelAccount = byId('cancel-account');
  const pageUrl = new URL(location.href);
  const featuredName = {
    '/featured/divine': 'Divine#real7',
    '/featured/preview': 'DodgeIfNoSenna#5955',
  }[pageUrl.pathname];
  const featured = Boolean(featuredName);
  if (featured) {
    updateButton.hidden = true;
    accountName.textContent = `${featuredName} · EU West`;
    accountName.hidden = false;
    byId('results-heading').textContent = `${featuredName} · Senna support`;
    const navigation = document.querySelector('.topbar .page-nav');
    const signInLink = document.createElement('a');
    signInLink.href = '/sign-in';
    signInLink.textContent = 'Sign in';
    navigation.replaceChildren(signInLink);
  }
  const accountId = pageUrl.searchParams.get('account') || 'default';
  const accountQuery = accountId === 'default' ? '' : `account=${encodeURIComponent(accountId)}`;
  const scopedUrl = url => accountQuery ? `${url}${url.includes('?') ? '&' : '?'}${accountQuery}` : url;
  let currentSetup;
  let adding = false;
  let lookedUpName = false;
  let setupPoll;
  let backfillPoll;

  function switchAccount(id) {
    if (id === 'default') pageUrl.searchParams.delete('account');
    else pageUrl.searchParams.set('account', id);
    location.href = pageUrl.href;
  }

  function renderAccounts(status) {
    const accounts = status.accounts ?? [];
    accountName.hidden = accounts.length !== 1;
    accountPicker.hidden = accounts.length < 2;
    addAccount.hidden = accounts.length === 0;
    signOut.hidden = !status.authenticated;
    accountName.textContent = accounts[0]?.name ?? '';
    accountPicker.replaceChildren(...accounts.map(account => {
      const option = document.createElement('option');
      option.value = account.id;
      option.textContent = `${account.name} · ${serverLabels[account.platform] ?? account.platform}`;
      return option;
    }));
    accountPicker.value = status.accountId;

    if (status.nameLookupNeeded && status.keyConfigured && !lookedUpName) {
      lookedUpName = true;
      void fetch(scopedUrl('/api/account-name')).then(async response => {
        if (response.ok) renderAccounts(await response.json());
      }).catch(() => {});
    }
  }

  accountPicker.addEventListener('change', () => switchAccount(accountPicker.value));
  signOut.addEventListener('click', async () => {
    signOut.disabled = true;
    try {
      const response = await fetch('/api/sign-out', {
        method: 'POST', headers: { 'X-Match-Atlas': 'auth' },
      });
      if (!response.ok) throw new Error('Could not sign out. Try again.');
      location.replace('/sign-in');
    } catch (error) {
      setNotice(error.message, 'error');
    } finally {
      signOut.disabled = false;
    }
  });
  addAccount.addEventListener('click', () => {
    adding = true;
    byId('setup-riot-id').value = '';
    showSetup(currentSetup);
    byId('setup-riot-id').focus();
  });
  cancelAccount.addEventListener('click', () => {
    adding = false;
    showSetup(currentSetup);
  });

  function showSetup(status) {
    clearTimeout(setupPoll);
    currentSetup = status;
    renderAccounts(status);
    setupPanel.hidden = status.ready && !adding;
    results.hidden = !status.ready || adding;
    updateButton.hidden = !status.ready || adding;
    backfillButton.hidden = !status.ready || adding || !status.keyConfigured;
    cancelAccount.hidden = !adding;
    byId('setup-heading').textContent = adding ? 'Add a Riot account' : 'Import your Senna matches';
    if (setupPanel.hidden) return;

    if (!setupPlatform.childElementCount) {
      for (const platform of status.platforms) {
        const option = document.createElement('option');
        option.value = platform;
        option.textContent = serverLabels[platform] ?? platform;
        setupPlatform.appendChild(option);
      }
      setupPlatform.value = status.platform;
    }
    const running = !adding && (status.phase === 'starting' || status.phase === 'importing');
    const configured = !adding && status.configured;
    setupFields.hidden = configured;
    setupSubmit.disabled = running || !status.keyConfigured;
    setupSubmit.textContent = running ? 'Importing...' : configured ? 'Continue import' : 'Import matches';
    setupStatus.textContent = (!adding && status.error) || (!status.keyConfigured
      ? 'Set RIOT_API_KEY in .env and restart the server.'
      : running && status.phase === 'starting' ? 'Checking your Riot account...'
        : running ? `${status.checked} games checked · ${status.saved} Senna matches saved this run`
          : '');
    setupStatus.hidden = !setupStatus.textContent;
    setupStatus.classList.toggle('setup-error', Boolean(!adding && status.error));
    if (running) setupPoll = setTimeout(pollSetup, 1500);
  }

  async function pollSetup() {
    try {
      const response = await fetch(scopedUrl('/api/setup'));
      if (!response.ok) throw new Error();
      const status = await response.json();
      if (status.ready) {
        if (!await load()) throw new Error();
      } else showSetup(status);
    } catch {
      setupStatus.textContent = 'Waiting for the local server...';
      setupStatus.hidden = false;
      setupPoll = setTimeout(pollSetup, 3000);
    }
  }

  setupForm.addEventListener('submit', async event => {
    event.preventDefault();
    setupSubmit.disabled = true;
    cancelAccount.disabled = true;
    setupStatus.textContent = 'Checking your Riot account...';
    setupStatus.hidden = false;
    setupStatus.classList.toggle('setup-error', false);
    try {
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Match-Atlas': 'setup' },
        body: JSON.stringify({
          riotId: byId('setup-riot-id').value, platform: setupPlatform.value,
          account: pageUrl.searchParams.get('account'), add: adding,
        }),
      });
      const status = await response.json();
      if (!response.ok) throw new Error(status.error);
      if (status.accountId !== accountId) switchAccount(status.accountId);
      else if (status.ready) await load();
      else showSetup(status);
    } catch (error) {
      setupStatus.textContent = error.message || 'Could not start the import.';
      setupStatus.classList.toggle('setup-error', true);
      setupSubmit.disabled = false;
    } finally {
      cancelAccount.disabled = false;
    }
  });

  const state = {
    matches: [],
    loading: false, updating: false, backfilling: false, complete: false,
    supportScores: new Map(), supportComparisons: new Map()
  };

  function setNotice(message, type = 'info') {
    notice.textContent = message;
    notice.className = `notice ${type}`;
    notice.hidden = !message;
  }

  function setLoading(loading) {
    state.loading = loading;
    backfillButton.disabled = updateButton.disabled = loading || state.updating || state.backfilling;
    matchHistory.updateSortControls();
    resumeButton.hidden = loading || state.updating || state.complete;
  }

  function showBackfill(status) {
    clearTimeout(backfillPoll);
    state.backfilling = status.phase === 'starting' || status.phase === 'importing';
    backfillButton.textContent = state.backfilling ? 'Backfilling…' : 'Backfill season';
    setLoading(state.loading);
    if (state.backfilling) {
      setNotice(`Backfill: ${int(status.checked)} games checked · ${int(status.saved)} new Senna matches saved.`, 'loading');
      backfillPoll = setTimeout(pollBackfill, 2000);
    } else if (status.phase === 'complete') {
      setNotice(`Backfill complete. ${int(status.saved)} new Senna matches saved.`, 'success');
    } else if (status.phase === 'error') {
      setNotice(status.error, 'error');
    }
  }

  async function pollBackfill() {
    try {
      const response = await fetch(scopedUrl('/api/setup'));
      const status = await response.json();
      if (!response.ok) throw new Error(status.error);
      if (status.phase === 'complete' || status.phase === 'error') {
        showBackfill(status);
        await load();
      }
      else if (status.backfill) showBackfill(status);
      else {
        showBackfill({ phase: 'error', error: 'Backfill interrupted. Run it again to continue from saved matches.' });
      }
    } catch {
      setNotice('Waiting for the server to report backfill progress…', 'loading');
      backfillPoll = setTimeout(pollBackfill, 4000);
    }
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
      const response = await fetch(featured ? `/api${pageUrl.pathname}` : scopedUrl('/api/matches?all=1'));
      if (response.status === 401) {
        location.replace('/sign-in');
        return false;
      }
      let payload;
      try { payload = await response.json(); }
      catch { throw new Error(`Server returned an unexpected response (HTTP ${response.status}).`); }
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      if (payload.hasMore) throw new Error('Restart the local server to load all saved matches.');
      if (!featured && payload.seasonYear) {
        byId('results-heading').textContent = `Senna support ranked season ${payload.seasonYear}`;
      }
      if (payload.setup) {
        if (payload.setup.authenticated && payload.setup.accountId !== accountId) {
          switchAccount(payload.setup.accountId);
          return false;
        }
        showSetup(payload.setup);
        if (!payload.setup.ready) {
          setNotice('');
          return false;
        }
      }
      if (featured) byId('stat-rank').closest('.rank-card').hidden = true;
      else if (!state.complete) void loadSoloRank(scopedUrl('/api/rank'));
      results.hidden = adding;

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
      if (payload.setup?.backfill) showBackfill(payload.setup);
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
  backfillButton.addEventListener('click', async () => {
    if (state.loading || state.updating || state.backfilling) return;
    state.backfilling = true;
    setLoading(false);
    try {
      const response = await fetch(scopedUrl('/api/matches/backfill'), {
        method: 'POST',
        headers: { 'X-Match-Atlas': 'backfill' },
      });
      const status = await response.json();
      if (!response.ok) throw new Error(status.error);
      showBackfill(status);
      if (!state.backfilling) await load();
    } catch (error) {
      showBackfill({ phase: 'error', error: error.message });
    }
  });
  updateButton.addEventListener('click', async () => {
    if (state.loading || state.updating || state.backfilling) return;
    state.updating = true;
    setLoading(false);
    updateButton.textContent = 'Updating...';
    setNotice('Checking the latest 100 Ranked Solo/Duo games...', 'loading');
    let update;
    try {
      const response = await fetch(scopedUrl('/api/matches/refresh'), {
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

    void loadSoloRank(scopedUrl('/api/rank'));
    if (await load()) {
      const added = update.saved === 1 ? '1 new Senna match' : `${update.saved} new Senna matches`;
      const unavailable = update.unavailable ? ` ${update.unavailable} matches unavailable.` : '';
      setNotice(`Update complete. ${added} saved.${unavailable}`, 'success');
    }
  });

  void load();
}
