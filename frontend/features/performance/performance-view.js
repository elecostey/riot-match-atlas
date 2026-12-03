// Shows the build cards and the item, rune, and champion stats tables.
// Uses performance.js for the numbers. Handles tabs, filters, and sorting.
// Picking an item row narrows the options in the right-hand panel.
// Tells app.js when a selection changes so the summary and match list update.
import { championKey, createChampionFilter } from '../match-filters/match-filters.js';
import { formatSupportValue } from '../support-impact/breakdown.js';
import { setRuneIcon } from '../../shared/league-ui.js';
import {
    buildColorClass, buildDescriptions, comparePerformanceWithSupportImpact, coreItemCounts,
    buildItemRecords, primaryKeystone, buildRuneRecords, enemyPerformanceRecords, averageRecordSupportImpact,
    restrictPerformanceRecords, sortBuildItemRecords, nextBuildSort, buildPointDrivers, selectBuildPointDrivers,
    buildWinRateRecords,
} from './performance.js';

export function createPerformanceView({
  state, filters, int, makeItemIcon, makeChampionPortrait, makeRuneRow, runeCatalog, supportAverage,
  onHistoryChange,
}) {
  const byId = id => document.getElementById(id);

  const itemCatalogs = new Map();
  let buildBreakdownVersion = 0;

  function itemCatalog(patch) {
    if (!itemCatalogs.has(patch)) {
      const request = fetch(`https://ddragon.leagueoflegends.com/cdn/${patch}.1/data/en_US/item.json`)
        .then(response => response.ok ? response.json() : null)
        .then(payload => payload?.data ?? null)
        .catch(() => null);
      itemCatalogs.set(patch, request);
    }
    return itemCatalogs.get(patch);
  }

  function buildStatRows(records, addLabel, secondary = false) {
    return records.map(record => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      const label = document.createElement('span');
      label.className = 'build-item-name';
      addLabel(label, record);
      if (record.combinationKey) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'combination-match-filter';
        button.dataset.combinationKey = record.combinationKey;
        const secondaryCategory = secondary ? record.category ?? 'runes' : '';
        button.dataset.secondaryCategory = secondaryCategory;
        button.setAttribute('aria-controls', 'match-list');
        button.setAttribute('aria-pressed', String(isPerformanceRecordSelected(record.combinationKey, secondaryCategory)));
        button.title = 'Filter Match History to this row';
        button.appendChild(label);
        name.appendChild(button);
        row.classList.add('combination-row');
        row.addEventListener('click', () => {
          const key = record.combinationKey;
          const selected = isPerformanceRecordSelected(key, secondaryCategory);
          if (!secondaryCategory) filters.itemKey = selected ? null : key;
          else if (selected) filters.secondaryKeys.delete(secondaryCategory);
          else filters.secondaryKeys.set(secondaryCategory, key);
          updatePerformanceSelection(!secondaryCategory);
        });
      } else {
        name.appendChild(label);
      }
      const games = document.createElement('td');
      games.textContent = int(record.games);
      const rate = document.createElement('td');
      rate.className = record.wins * 2 >= record.games ? 'build-rate-positive' : 'build-rate-negative';
      rate.textContent = `${(100 * record.wins / record.games).toFixed(1)}%`;
      row.append(name, games, rate);
      if (record.combinationKey) {
        const impact = document.createElement('td');
        const average = averageRecordSupportImpact(record);
        impact.textContent = formatSupportValue(average, 1, '%');
        row.appendChild(impact);
      }
      return row;
    });
  }

  const itemCategoryButtons = [...document.querySelectorAll('[data-item-category]')];
  const includedItemFilter = byId('build-item-contains');
  const includedItemPicker = createChampionFilter('build-item-contains', null, {
    choices: () => currentItemCategoryRecords().flatMap(record => record.core?.map(item => item.name) ?? []),
    matchChoice: (name, query) => championKey(name).includes(query),
    blurOnClear: true,
    onSelect: renderBuildItemCategory,
  });
  const secondaryCategoryButtons = [...document.querySelectorAll('[data-secondary-category]')];
  const runeKeystoneFilter = byId('rune-keystone-filter');
  const championPerformanceSort = byId('champion-performance-sort');
  let activeSecondaryCategory = 'runes';
  let enemyPerformanceMatches = [];
  let activeItemCategory = 'full-build';
  let currentBuildItems = [];
  const buildItemSortButtons = byId('build-items-table').querySelectorAll('[data-build-item-sort]');
  const runeSortButtons = byId('build-runes-table').querySelectorAll('[data-build-item-sort]');
  let currentRuneRecords = { runes: [], keystones: [] };
  let runeSort = null;
  let buildItemSort = null;

  for (const button of buildItemSortButtons) {
    button.addEventListener('click', () => {
      buildItemSort = nextBuildSort(buildItemSort, button.dataset.buildItemSort);
      renderBuildItemCategory();
    });
  }
  for (const button of runeSortButtons) {
    button.addEventListener('click', () => {
      runeSort = nextBuildSort(runeSort, button.dataset.buildItemSort);
      renderSecondaryPerformance();
    });
  }
  let itemDataUnavailable = false;
  let corePurchaseDataPending = false;
  let loadingBuildItems = false;

  function isPerformanceRecordSelected(key, secondaryCategory) {
    return key === (secondaryCategory ? filters.secondaryKeys.get(secondaryCategory) : filters.itemKey);
  }

  function updatePerformanceSelection(itemSelectionChanged = false) {
    if (itemSelectionChanged) renderSecondaryPerformance();
    for (const button of byId('build-items').querySelectorAll('.combination-match-filter')) {
      button.setAttribute('aria-pressed', String(isPerformanceRecordSelected(
        button.dataset.combinationKey, button.dataset.secondaryCategory)));
    }
    onHistoryChange();
  }

  function currentItemCategoryRecords() {
    return currentBuildItems.filter(item => item.category === activeItemCategory);
  }

  function selectedBuildRecord() {
    const key = filters.itemKey;
    if (!key) return null;
    return currentBuildItems.find(record => record.combinationKey === key);
  }

  function currentSecondaryRecords() {
    const records = currentRuneRecords[activeSecondaryCategory]
      ?? currentBuildItems.filter(item => item.category === activeSecondaryCategory);
    const itemRecord = selectedBuildRecord();
    if (!itemRecord) return records;

    return restrictPerformanceRecords(records, itemRecord, state.matches, state.supportScores);
  }

  function findSecondaryRecord(category, key) {
    const records = currentRuneRecords[category] ?? currentBuildItems;
    return records.find(record => record.combinationKey === key && (record.category ?? 'runes') === category);
  }

  function updateBuildSortHeaders(buttons, sort) {
    for (const button of buttons) {
      const active = sort?.key === button.dataset.buildItemSort;
      const arrow = button.firstElementChild;
      arrow.textContent = active ? (sort.direction === -1 ? '↓' : '↑') : '↕';
      if (active) button.parentElement.setAttribute('aria-sort', sort.direction === -1 ? 'descending' : 'ascending');
      else button.parentElement.removeAttribute('aria-sort');
    }
  }

  function renderBuildItemCategory() {
    updateBuildSortHeaders(buildItemSortButtons, buildItemSort);
    const records = currentItemCategoryRecords();
    const itemStatus = byId('build-items-empty');
    const fullBuild = activeItemCategory === 'full-build';
    const firstItem = activeItemCategory === 'first-item';
    const coreCount = coreItemCounts[activeItemCategory];
    const core = Boolean(coreCount);
    includedItemFilter.hidden = !(coreCount >= 2);
    const includedName = includedItemFilter.hidden ? '' : includedItemPicker.selected;
    includedItemPicker.input.title = includedName;
    if (!includedItemFilter.hidden) includedItemPicker.refresh();
    const items = sortBuildItemRecords(includedName
      ? records.filter(({ core }) => core.some(({ name }) => name === includedName)) : records, buildItemSort);
    const unavailable = core ? corePurchaseDataPending : itemDataUnavailable;
    byId('build-item-column').textContent = fullBuild ? 'Completed build order'
      : firstItem ? 'First item' : coreCount === 3 ? 'First / Second / Third item'
      : core ? 'First item / Second item' : 'Item';
    const loading = loadingBuildItems;
    itemStatus.hidden = !loading && items.length > 0 && !unavailable;
    itemStatus.textContent = loading ? 'Loading item data...'
      : core && corePurchaseDataPending ? 'Core purchase order is missing for some matches. Run python sync_matches.py timelines to fill it in.'
      : unavailable ? 'Some patch item data is unavailable.'
      : includedName ? 'No builds include the selected item.'
      : fullBuild ? 'No matches with four completed core purchases.'
      : firstItem ? 'No matches with a completed core purchase.'
      : coreCount === 3 ? 'No matches with three completed core purchases.'
      : core ? 'No matches with two completed core purchases.' : 'No items in this category.';
    byId('build-items-table').hidden = items.length === 0;
    const rows = buildStatRows(items, (label, item) => {
      if (firstItem) {
        label.append(makeItemIcon(item.core[0].id, item.name, item.patch), document.createTextNode(item.name));
        return;
      }
      if (!item.core) {
        label.append(makeItemIcon(item.id, item.name, item.patch), document.createTextNode(item.name));
        return;
      }
      label.classList.add('core-item-pair');
      const pair = document.createElement('span');
      pair.className = 'core-purchase-icons';
      for (const [index, purchase] of item.core.entries()) {
        if (index > 0) {
          const arrow = document.createElement('span');
          arrow.className = 'core-item-arrow';
          arrow.textContent = '→';
          arrow.setAttribute('aria-label', 'then');
          pair.appendChild(arrow);
        }
        pair.appendChild(makeItemIcon(purchase.id, purchase.name, item.patch));
      }
      label.appendChild(pair);
    });
    byId('build-item-rows').replaceChildren(...rows);
  }

  for (const button of itemCategoryButtons) {
    button.addEventListener('click', () => {
      activeItemCategory = button.dataset.itemCategory;
      for (const option of itemCategoryButtons) option.setAttribute('aria-pressed', String(option === button));
      renderBuildItemCategory();
      onHistoryChange();
    });
  }

  for (const button of secondaryCategoryButtons) {
    button.addEventListener('click', () => {
      if (activeSecondaryCategory === button.dataset.secondaryCategory) return;
      activeSecondaryCategory = button.dataset.secondaryCategory;
      runeSort = null;
      renderSecondaryPerformance();
      onHistoryChange();
    });
  }

  function renderBuildItems(matches, build) {
    const version = ++buildBreakdownVersion;
    const panel = byId('build-items');
    panel.hidden = !state.complete;
    if (panel.hidden) return;

    byId('build-items-heading').textContent = build ? `Item performance on ${build}` : 'Item performance across all builds';
    currentBuildItems = [];
    currentRuneRecords = buildRuneRecords(matches, state.supportScores);
    for (const category of Object.keys(currentRuneRecords)) {
      if (!findSecondaryRecord(category, filters.secondaryKeys.get(category))) filters.secondaryKeys.delete(category);
    }
    itemDataUnavailable = false;
    corePurchaseDataPending = matches.some(match => !Object.hasOwn(match, 'completedItemPurchases'));
    loadingBuildItems = matches.length > 0;
    renderBuildItemCategory();
    const patches = new Set(matches.map(match => match.gameVersion?.split('.').slice(0, 2).join('.')).filter(Boolean));
    void Promise.all([...patches].map(async patch => [patch, await itemCatalog(patch)])).then(entries => {
      if (version !== buildBreakdownVersion) return;
      currentBuildItems = buildItemRecords(matches, new Map(entries), state.supportScores);
      itemDataUnavailable = matches.length > 0 && (!entries.length || entries.some(([, catalog]) => !catalog));
      loadingBuildItems = false;
      if (filters.itemKey && !selectedBuildRecord()) {
        filters.itemKey = null;
      }
      for (const [category, key] of filters.secondaryKeys) {
        if (!findSecondaryRecord(category, key)) filters.secondaryKeys.delete(category);
      }
      renderBuildItemCategory();
      renderSecondaryPerformance();
      onHistoryChange();
    });

    renderSecondaryPerformance();
  }

  runeKeystoneFilter.addEventListener('change', renderSecondaryPerformance);
  championPerformanceSort.addEventListener('change', () => {
    runeSort = null;
    renderSecondaryPerformance();
  });

  function renderSecondaryPerformance() {
    const runes = activeSecondaryCategory === 'runes';
    const keystones = activeSecondaryCategory === 'keystones';
    const champions = activeSecondaryCategory === 'champions';
    const label = champions ? 'Champion' : keystones ? 'Keystone' : activeSecondaryCategory === 'boots' ? 'Boots' : 'Support Items';
    for (const button of secondaryCategoryButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.secondaryCategory === activeSecondaryCategory));
    }
    byId('secondary-performance-heading').textContent = champions ? 'Win rate vs. enemy champions' : runes ? 'Rune page performance'
      : keystones ? 'Keystone performance' : activeSecondaryCategory === 'boots' ? 'Boot performance' : 'Support item performance';
    byId('secondary-performance-column').textContent = runes ? 'Rune page' : label;
    updateBuildSortHeaders(runeSortButtons, runeSort);
    byId('build-runes-table').querySelector('[data-build-item-sort="impact"]').parentElement.hidden = champions;
    championPerformanceSort.hidden = !champions;
    const availableRecords = champions
      ? enemyPerformanceRecords(enemyPerformanceMatches, championPerformanceSort.value)
      : currentSecondaryRecords();
    runeKeystoneFilter.hidden = !runes;
    const keystoneId = record => String(primaryKeystone(record.perks));
    const selectedKeystone = runeKeystoneFilter.value;
    if (runes) {
      const keystoneOptions = new Map(currentRuneRecords.runes.map(record => [keystoneId(record), record.patch]));
      const previousLabel = runeKeystoneFilter.selectedOptions[0]?.textContent;
      const options = [...keystoneOptions].map(([id, patch]) => {
        const option = new Option(id === selectedKeystone ? previousLabel : `Rune #${id}`, id);
        runeCatalog(patch).then(catalog => { option.textContent = catalog.get(Number(id))?.name ?? option.textContent; });
        return option;
      });
      if (selectedKeystone && !keystoneOptions.has(selectedKeystone)) options.push(new Option(previousLabel, selectedKeystone));
      runeKeystoneFilter.replaceChildren(new Option('All keystones', ''), ...options);
      runeKeystoneFilter.value = selectedKeystone;
    }
    const records = sortBuildItemRecords(runes && selectedKeystone
      ? availableRecords.filter(record => keystoneId(record) === selectedKeystone) : availableRecords, runeSort);
    const status = byId('build-runes-empty');
    const showsItemData = !runes && !keystones && !champions;
    const loading = showsItemData && loadingBuildItems;
    status.hidden = !loading && records.length > 0 && (!showsItemData || !itemDataUnavailable);
    status.textContent = loading ? 'Loading item data...'
      : showsItemData && itemDataUnavailable ? 'Some patch item data is unavailable.'
      : runes && selectedKeystone ? 'No rune pages with the selected keystone.'
      : champions ? 'No enemy champion data for this view.'
      : selectedBuildRecord() && records.length === 0 ? 'No results for the selected item filter.'
      : runes ? 'No complete rune pages for these matches.'
      : keystones ? 'No keystone data for these matches.' : 'No items in this category.';
    byId('build-runes-table').hidden = records.length === 0;
    const rows = buildStatRows(records, (label, record) => {
      if (champions) label.append(makeChampionPortrait(record.name, record.patch), document.createTextNode(record.name));
      else if (runes) label.appendChild(makeRuneRow(record.perks, record.patch));
      else if (keystones) {
        const icon = document.createElement('span');
        icon.className = 'rune-icon rune-keystone';
        icon.setAttribute('role', 'img');
        const name = document.createTextNode(`Rune #${record.id}`);
        setRuneIcon(icon, name.textContent);
        label.append(icon, name);
        runeCatalog(record.patch).then(catalog => {
          const info = catalog.get(record.id);
          if (!info) return;
          name.textContent = info.name;
          setRuneIcon(icon, info.name, info.icon);
        });
      }
      else label.append(makeItemIcon(record.id, record.name, record.patch), document.createTextNode(record.name));
    }, true);
    byId('build-rune-rows').replaceChildren(...rows);
  }

  function overallSupportImpact() {
    const scores = Array.from(state.supportScores.values(), score => [score]);
    return state.complete ? supportAverage(scores, 0) : null;
  }

  function renderBuildWinRates(matches, availableBuildTypes, { hasChampionFilter, rankLabel }) {
    byId('build-heading').textContent = hasChampionFilter ? 'Win rate by build for selected matchup'
      : rankLabel ? 'Win rate by build · ' + rankLabel : 'Win rate by build';
    const baseline = overallSupportImpact();
    const records = buildWinRateRecords(matches, availableBuildTypes, state.supportScores);
    const best = state.complete ? [...records]
      .filter(([, record]) => record.games > 0)
      .sort(([, a], [, b]) => comparePerformanceWithSupportImpact(a, b))[0]?.[0] : null;
    const activeBuild = filters.buildType;
    const driversByBuild = new Map(state.complete ? [...records]
      .filter(([, record]) => record.games > 0)
      .map(([type, record]) => [type, buildPointDrivers(record.matches, state.supportComparisons)]) : []);
    const comparedBuilds = [...driversByBuild.values()];
    const sharedStrengths = new Set(comparedBuilds.length < 2 ? [] : comparedBuilds[0]
      .filter(({ label }) => comparedBuilds.every(drivers => drivers.some(driver =>
        driver.label === label && driver.favorableDifference > 0)))
      .map(({ label }) => label));

    const cards = [];
    for (const [type, record] of records) {
      const { wins, games } = record;
      const card = document.createElement('article');
      card.className = 'build-rate-card';
      const label = document.createElement('h4');
      label.className = buildColorClass(type);
      const trigger = document.createElement('button');
      trigger.className = 'build-items-trigger';
      trigger.type = 'button';
      const buildName = document.createElement('span');
      buildName.className = 'build-card-name';
      buildName.textContent = type;
      trigger.appendChild(buildName);
      const tooltip = document.createElement('span');
      tooltip.className = 'build-card-tooltip';
      tooltip.id = `build-description-${buildColorClass(type)}`;
      tooltip.setAttribute('role', 'tooltip');
      tooltip.textContent = buildDescriptions[type];
      trigger.setAttribute('aria-describedby', tooltip.id);
      trigger.disabled = !state.complete || (games === 0 && activeBuild !== type);
      trigger.setAttribute('aria-controls', 'build-items match-list');
      trigger.setAttribute('aria-pressed', String(activeBuild === type));
      trigger.addEventListener('click', () => {
        const open = filters.buildType !== type;
        filters.buildType = open ? type : null;
        for (const button of byId('build-win-rates').querySelectorAll('.build-items-trigger')) {
          button.setAttribute('aria-pressed', String(open && button === trigger));
        }
        renderBuildItems(open ? records.get(type).matches : matches, open ? type : null);
        onHistoryChange();
      });
      label.appendChild(trigger);
      label.appendChild(tooltip);
      const rate = document.createElement('div');
      rate.className = 'build-rate-value';
      if (state.complete && games) rate.classList.add(wins * 2 >= games ? 'build-rate-positive' : 'build-rate-negative');
      rate.textContent = state.complete && games ? `${(wins / games * 100).toFixed(1)}%` : '—';
      const count = document.createElement('div');
      count.className = 'stat-foot';
      count.textContent = games ? `${int(games)} played` : 'No games';
      const footer = document.createElement('div');
      footer.className = 'build-rate-footer';
      footer.appendChild(count);
      if (type === best) {
        const badge = document.createElement('span');
        badge.className = 'build-award';
        badge.title = 'Best build by win rate and games played. Support Impact breaks exact win-record ties.';
        badge.setAttribute('role', 'img');
        badge.setAttribute('aria-label', badge.title);
        footer.appendChild(badge);
      }
      const impact = document.createElement('dl');
      impact.className = 'build-support-stats';
      impact.title = 'Difference from your average Support Impact across all saved games.';
      const impactLabel = document.createElement('dt');
      impactLabel.textContent = 'Support Impact';
      const impactValue = document.createElement('dd');
      const average = averageRecordSupportImpact(record);
      const difference = average == null || baseline == null ? null : Number((average - baseline).toFixed(1));
      impactValue.textContent = formatSupportValue(difference, 1, '%', true);
      if (difference) impactValue.className = difference > 0 ? 'build-rate-positive' : 'build-rate-negative';
      impact.append(impactLabel, impactValue);
      card.append(label, rate, footer, impact);
      const drivers = selectBuildPointDrivers(driversByBuild.get(type) ?? [], sharedStrengths);
      if (drivers.length) {
        const pointsList = document.createElement('dl');
        pointsList.className = 'build-support-stats build-point-drivers';
        pointsList.title = 'Stats ranked by average score contribution. Values show the percentage difference relative to the enemy support average.';
        for (const { label, difference, points } of drivers) {
          const term = document.createElement('dt');
          term.textContent = label;
          const value = document.createElement('dd');
          value.className = points > 0 ? 'build-rate-positive' : 'build-rate-negative';
          value.textContent = formatSupportValue(difference, 1, '%', true);
          pointsList.append(term, value);
        }
        card.appendChild(pointsList);
      }
      cards.push(card);
    }
    byId('build-win-rates').replaceChildren(...cards);
    renderBuildItems(records.get(activeBuild)?.matches ?? matches, activeBuild);
  }

  function selectedRecords() {
    const itemRecord = selectedBuildRecord();
    const secondaryRecords = [...filters.secondaryKeys]
      .map(([category, key]) => findSecondaryRecord(category, key)).filter(Boolean);
    return { itemRecord, secondaryRecords };
  }

  function updateEnemyMatches(matches) {
    enemyPerformanceMatches = matches;
    if (activeSecondaryCategory === 'champions') renderSecondaryPerformance();
  }

  return { renderBuildWinRates, selectedRecords, updateEnemyMatches, updatePerformanceSelection };
}
