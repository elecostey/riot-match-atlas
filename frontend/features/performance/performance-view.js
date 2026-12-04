// Shows the build cards and the item, rune, and champion stats tables.
// Uses performance.js for the numbers. Handles tabs, filters, and sorting.
// Picking an item row narrows the options in the right-hand panel.
// Tells app.js when a selection changes so the summary and match list update.
// Moves the carousel by a visible row of cards and updates the arrows.
// Fades the bottom of each performance table while more rows are below.
import { championKey, createChampionFilter } from '../match-filters/match-filters.js';
import { formatSupportValue } from '../support-impact/breakdown.js';
import { setRuneIcon } from '../../shared/league-ui.js';
import { itemCatalogsForMatches } from '../../shared/league-items.js';
import {
    buildColorClass, buildDescriptions, comparePerformanceWithSupportImpact, coreItemCounts,
    buildItemRecords, primaryKeystone, buildRuneRecords, enemyPerformanceRecords, enemyCompositionRecords, averageRecordSupportImpact,
    restrictPerformanceRecords, sortBuildItemRecords, nextBuildSort, averageBuildRates,
    buildWinRateRecords,
} from './performance.js';

export function createPerformanceView({
  state, filters, int, makeItemIcon, makeChampionPortrait, makeRuneRow, runeCatalog,
  onHistoryChange,
}) {
  const byId = id => document.getElementById(id);
  const buildCards = byId('build-win-rates');
  const buildCardSort = byId('build-card-sort');
  const previousBuild = byId('build-carousel-previous');
  const nextBuild = byId('build-carousel-next');

  function updateBuildCarousel() {
    previousBuild.disabled = !(buildCards.scrollLeft > 1);
    nextBuild.disabled = !(buildCards.scrollWidth - buildCards.clientWidth - buildCards.scrollLeft > 1);
    buildCards.dataset.previousBuilds = String(!previousBuild.disabled);
    buildCards.dataset.moreBuilds = String(!nextBuild.disabled);
  }

  function scrollBuildCards(direction) {
    const end = buildCards.scrollWidth - buildCards.clientWidth;
    const target = buildCards.scrollLeft + direction * buildCards.clientWidth;
    buildCards.scrollTo({ left: Math.max(0, Math.min(end, target)) });
  }

  previousBuild.addEventListener('click', () => scrollBuildCards(-1));
  nextBuild.addEventListener('click', () => scrollBuildCards(1));
  buildCards.addEventListener('scroll', updateBuildCarousel, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(updateBuildCarousel);
    observer.observe(buildCards);
    for (const side of ['item', 'rune']) {
      const tabs = byId(`${side}-performance-tabs`);
      const previous = byId(`${side}-tabs-previous`);
      const next = byId(`${side}-tabs-next`);
      const controls = next.parentElement;
      const slider = tabs.parentElement;
      const update = () => {
        controls.hidden = tabs.scrollWidth <= slider.clientWidth + 1;
        previous.disabled = tabs.scrollLeft <= 1;
        next.disabled = tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft <= 1;
      };
      previous.addEventListener('click', () => tabs.scrollBy({ left: -tabs.clientWidth }));
      next.addEventListener('click', () => tabs.scrollBy({ left: tabs.clientWidth }));
      tabs.addEventListener('scroll', update, { passive: true });
      const tabObserver = new ResizeObserver(update);
      tabObserver.observe(tabs);
      tabObserver.observe(slider);
      for (const button of tabs.children) tabObserver.observe(button);
    }
    for (const id of ['build-items-table', 'build-runes-table']) {
      const table = byId(id);
      const scrollArea = table.parentElement;
      const updateFade = () => {
        scrollArea.dataset.moreRows = String(
          scrollArea.scrollHeight - scrollArea.clientHeight - scrollArea.scrollTop > 1
        );
      };
      scrollArea.addEventListener('scroll', updateFade, { passive: true });
      const tableObserver = new ResizeObserver(updateFade);
      tableObserver.observe(scrollArea);
      tableObserver.observe(table);
    }
  }

  let buildBreakdownVersion = 0;

  function buildStatRows(records, addLabel, secondary = false) {
    return records.map((record, index) => {
      const row = document.createElement('tr');
      const position = document.createElement('td');
      position.className = 'performance-position';
      const number = document.createElement('span');
      number.textContent = int(index + 1);
      position.appendChild(number);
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
      const percentage = document.createElement('span');
      percentage.textContent = `${Number((100 * record.wins / record.games).toFixed(1))}%`;
      if (record.wins * 5 >= record.games * 4) percentage.className = 'performance-win-badge';
      rate.appendChild(percentage);
      row.append(position, name, games, rate);
      if (record.combinationKey) {
        const impact = document.createElement('td');
        const average = averageRecordSupportImpact(record);
        impact.textContent = formatSupportValue(average, 1, '%').replace(/\.0%$/, '%');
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
    byId('build-item-column').textContent = fullBuild ? 'Build (item order)'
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

  function renderBuildItems(matches) {
    const version = ++buildBreakdownVersion;
    const panel = byId('build-items');
    panel.hidden = !state.complete;
    if (panel.hidden) return;

    currentBuildItems = [];
    currentRuneRecords = buildRuneRecords(matches, state.supportScores);
    currentRuneRecords['enemy-composition'] = enemyCompositionRecords(matches, state.supportScores);
    for (const category of Object.keys(currentRuneRecords)) {
      if (!findSecondaryRecord(category, filters.secondaryKeys.get(category))) filters.secondaryKeys.delete(category);
    }
    itemDataUnavailable = false;
    corePurchaseDataPending = matches.some(match => !Object.hasOwn(match, 'completedItemPurchases'));
    loadingBuildItems = matches.length > 0;
    renderBuildItemCategory();
    void itemCatalogsForMatches(matches).then(catalogs => {
      if (version !== buildBreakdownVersion) return;
      currentBuildItems = buildItemRecords(matches, catalogs, state.supportScores);
      itemDataUnavailable = matches.length > 0 && (!catalogs.size || [...catalogs.values()].some(catalog => !catalog));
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
    const composition = activeSecondaryCategory === 'enemy-composition';
    const label = composition ? 'Enemy composition' : champions ? 'Champion' : keystones ? 'Keystone'
      : activeSecondaryCategory === 'boots' ? 'Boots' : 'Support Items';
    for (const button of secondaryCategoryButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.secondaryCategory === activeSecondaryCategory));
    }
    byId('secondary-performance-heading').textContent = composition ? 'Enemy composition performance'
      : champions ? 'Win rate vs. enemy champions' : runes ? 'Rune page performance'
      : keystones ? 'Keystone performance' : activeSecondaryCategory === 'boots' ? 'Boot performance' : 'Support item performance';
    byId('secondary-performance-column').textContent = runes ? 'Rune page (Keystone + Runes)' : label;
    byId('rune-performance-note').textContent = champions ? 'Compare your results against enemy champions.'
      : selectedBuildRecord() ? 'Results for the selected item row. Change the selection on the left to update.'
      : 'Results across all builds. Select a row on the left to narrow them.';
    byId('rune-performance-filter-label').textContent = champions ? 'Sort by' : 'Keystone';
    byId('rune-performance-filter-label').hidden = composition;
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
    const showsItemData = !runes && !keystones && !champions && !composition;
    const loading = showsItemData && loadingBuildItems;
    status.hidden = !loading && records.length > 0 && (!showsItemData || !itemDataUnavailable);
    status.textContent = loading ? 'Loading item data...'
      : showsItemData && itemDataUnavailable ? 'Some patch item data is unavailable.'
      : runes && selectedKeystone ? 'No rune pages with the selected keystone.'
      : champions ? 'No enemy champion data for this view.'
      : composition ? 'No enemy composition data for this view.'
      : selectedBuildRecord() && records.length === 0 ? 'No results for the selected item filter.'
      : runes ? 'No complete rune pages for these matches.'
      : keystones ? 'No keystone data for these matches.' : 'No items in this category.';
    byId('build-runes-table').hidden = records.length === 0;
    const rows = buildStatRows(records, (label, record) => {
      if (champions) label.append(makeChampionPortrait(record.name, record.patch), document.createTextNode(record.name));
      else if (composition) label.textContent = record.name;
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

  function renderBuildWinRates(matches, availableBuildTypes, { hasChampionFilter, rankLabel }) {
    byId('build-heading').textContent = hasChampionFilter ? 'Win rate by build for selected matchup'
      : rankLabel ? 'Win rate by build · ' + rankLabel : 'Win rate by build';
    const records = buildWinRateRecords(matches, availableBuildTypes, state.supportScores);
    const best = state.complete ? [...records]
      .filter(([, record]) => record.games > 0)
      .sort(([, a], [, b]) => comparePerformanceWithSupportImpact(a, b))[0]?.[0] : null;
    const activeBuild = filters.buildType;
    const cards = new Map();
    for (const [type, record] of records) {
      const { wins, games } = record;
      const card = document.createElement('article');
      card.className = `build-rate-card ${buildColorClass(type)}`;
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
        renderBuildItems(open ? records.get(type).matches : matches);
        onHistoryChange();
      });
      label.appendChild(trigger);
      label.appendChild(tooltip);
      const rate = document.createElement('div');
      rate.className = 'build-rate-value';
      if (state.complete && games) rate.classList.add(wins * 2 >= games ? 'build-rate-positive' : 'build-rate-negative');
      rate.textContent = state.complete && games ? `${Number((wins / games * 100).toFixed(1))}%` : '—';
      const count = document.createElement('div');
      count.className = 'stat-foot build-games-played';
      count.textContent = games ? `${int(games)} played` : 'No games';
      const winMetric = document.createElement('div');
      const winLabel = document.createElement('div');
      winLabel.className = 'build-metric-label';
      winLabel.textContent = 'Win rate';
      winMetric.append(winLabel, rate);
      const divider = document.createElement('div');
      divider.className = 'build-card-divider';
      if (type === best) {
        const badge = document.createElement('span');
        badge.className = 'build-award';
        badge.title = 'Best build by win rate and games played. Support Impact breaks exact win-record ties.';
        badge.setAttribute('role', 'img');
        badge.setAttribute('aria-label', badge.title);
        card.appendChild(badge);
      }
      const impact = document.createElement('dl');
      impact.className = 'build-card-impact';
      impact.title = 'Average Support Impact for this build in the current matchup view.';
      const impactLabel = document.createElement('dt');
      impactLabel.className = 'build-metric-label';
      impactLabel.textContent = 'Support Impact';
      const impactValue = document.createElement('dd');
      const average = state.complete ? averageRecordSupportImpact(record) : null;
      impactValue.textContent = formatSupportValue(average, 1, '%').replace(/\.0%$/, '%');
      impact.append(impactLabel, impactValue);
      const metrics = document.createElement('div');
      metrics.className = 'build-card-metrics';
      metrics.append(winMetric, impact);
      card.append(label, metrics, count, divider);
      const rates = averageBuildRates(record.matches);
      const stats = document.createElement('dl');
      stats.className = 'build-support-stats';
      for (const [label, rate] of [
        ['Champion damage / min', rates.damage],
        ['Healing + shielding / min', rates.sustain],
      ]) {
        const term = document.createElement('dt');
        term.textContent = label;
        const value = document.createElement('dd');
        value.textContent = rate === null ? '\u2014' : int(Math.round(rate));
        stats.append(term, value);
      }
      card.appendChild(stats);
      cards.set(type, card);
    }
    function orderCards() {
      const sort = buildCardSort.value;
      const ordered = [...records].sort(([, a], [, b]) => {
        const wins = record => record.games ? record.wins / record.games : -1;
        const impact = record => averageRecordSupportImpact(record) ?? -1;
        const difference = sort === 'best' ? comparePerformanceWithSupportImpact(a, b)
          : sort === 'winRate' ? wins(b) - wins(a)
          : sort === 'impact' ? impact(b) - impact(a) : 0;
        return difference || b.games - a.games;
      });
      buildCards.replaceChildren(...ordered.map(([type]) => cards.get(type)));
      updateBuildCarousel();
    }
    buildCardSort.onchange = () => {
      orderCards();
      buildCards.scrollTo({ left: 0, behavior: 'instant' });
      updateBuildCarousel();
    };
    orderCards();
    renderBuildItems(records.get(activeBuild)?.matches ?? matches);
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
