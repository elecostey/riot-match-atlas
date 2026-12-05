// Simulates filter changes using saved match examples.
// Checks the match list, summary cards, and boots table after those changes.
// Also checks that switching tabs keeps filters and that rank sorting works.
// Uses the shared router to open saved drafts and the dashboard.
// Checks account switching and background import progress.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateSupportComparison } from '../frontend/features/support-impact/scoring.js';
import { selectHistoryMatches } from '../frontend/features/match-filters/match-filters.js';
import { allyCompositionTraits, enemyCompositionTraits } from '../frontend/features/match-filters/team-composition.js';
import { buildItemRecords, buildType, enemyPerformanceRecords } from '../frontend/features/performance/performance.js';
import { visibleRankLabel } from '../frontend/features/dashboard/overview.js';

const supportMatchups = [['Nautilus', 20, 39], ['Bard', 13, 26], ['Janna', 6, 13]]
  .flatMap(([opposingSupport, wins, games]) =>
    Array.from({ length: games }, (_, index) => ({ opposingSupport, win: index < wins })));
assert.deepEqual(
  enemyPerformanceRecords(supportMatchups, 'UTILITY').map(record => record.name),
  ['Janna', 'Nautilus', 'Bard'],
);

for (const tier of ['Master', 'Grandmaster', 'Challenger']) {
  assert.equal(visibleRankLabel({ tier: tier.toUpperCase(), division: 'I' }), tier);
}
assert.equal(visibleRankLabel({ tier: 'DIAMOND', division: 'III' }), 'Diamond 3');

assert.equal(buildType(['Black Cleaver', 'Aether Wisp']), 'AD');
assert.equal(buildType(['Black Cleaver', 'Amplifying Tome', 'Faerie Charm']), 'AD');
assert.equal(buildType(['Black Cleaver', 'Bandleglass Mirror']), 'AD');
assert.equal(buildType(['Moonstone Renewer', 'Pickaxe']), 'Healer');
assert.equal(buildType(['Black Cleaver', 'Moonstone Renewer']), 'Hybrid Healer');
assert.equal(buildType(['Black Cleaver', 'Shadowflame']), 'Hybrid');

const finishedItem = { maps: { 11: true }, gold: { purchasable: true }, from: ['1001'] };
const lethalityStat = '<mainText><stats><attention>15</attention> Lethality</stats></mainText>';
const lethalityCatalog = {
  6697: { ...finishedItem, description: lethalityStat },
  3814: { ...finishedItem, description: lethalityStat },
  3142: { ...finishedItem, description: lethalityStat },
  3036: { ...finishedItem, description: '<stats>35% Armor Penetration</stats>' },
  3009: { ...finishedItem, tags: ['Boots'] },
  3869: { maps: { 11: true } },
  3134: { ...finishedItem, description: lethalityStat, into: ['6697'] },
};
const classifyLethality = (...ids) => buildType([], null, ids, lethalityCatalog);
assert.equal(classifyLethality(6697, 3009, 3869, 3134), 'Lethality');
assert.equal(classifyLethality(6697, 3036), null);
assert.equal(classifyLethality(6697, 3814, 3036), 'Lethality');
assert.equal(classifyLethality(6697, 3814, 3142, 3036), 'Lethality');
assert.equal(classifyLethality(3134), null);

const remake = { matchId: 'remake', win: true, remake: true };
const resultFilters = { performanceRecords: [], showVictories: true, showDefeats: true };
assert.deepEqual(selectHistoryMatches([remake], resultFilters), {
  overviewMatches: [], visibleMatches: [],
});
assert.deepEqual(selectHistoryMatches([remake], { ...resultFilters, showDefeats: false }), {
  overviewMatches: [], visibleMatches: [],
});
const supportFixtures = JSON.parse(readFileSync(new URL('./support-impact-fixtures.json', import.meta.url), 'utf8'));

class Element {
  constructor(textContent = '') {
    this.textContent = textContent;
    this.children = [];
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.labels = [{ textContent: 'Champion' }];
    this.value = '';
    this.hidden = true;
    this.classList = { add() {}, toggle() {} };
    this.style = { setProperty() {} };
  }
  get firstElementChild() { return this.children[0]; }
  get textContent() { return this.children.map(child => child.textContent).join('') || this.text; }
  set textContent(value) { this.text = value; }
  get childElementCount() { return this.children.length; }
  get selectedOptions() { return this.children.filter(option => option.value === this.value); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  focus() {}
  blur() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  after(node) { node.parentElement = this.parentElement; }
  insertAdjacentHTML() {}
  append(...children) {
    for (const child of children) {
      const node = typeof child === 'string' ? new Element(child) : child;
      node.parentElement = this;
      this.children.push(node);
    }
  }
  appendChild(child) { this.append(child); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  fire(type, details = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener({ preventDefault() {}, ...details });
  }
  querySelector(selector) {
    if (this === element('site-header')) return element(selector.replace(/^#/, ''));
    return { parentElement: new Element() };
  }
  querySelectorAll(selector) {
    if (this === element('site-header') && selector === '[data-follow]') return [element('add-account')];
    if (!selector.startsWith('.')) return [];
    const children = this.children.filter(child => child instanceof Element);
    return children.flatMap(child => [
      ...(child.className === selector.slice(1) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
}

const names = { 6620: 'Echoes of Helia', 6617: 'Moonstone Renewer', 3109: "Knight's Vow",
  3009: 'Boots of Swiftness', 3047: 'Plated Steelcaps', 3869: 'Bloodsong', 3870: 'Dream Maker' };
const catalog = Object.fromEntries(Object.keys(names).map(id => [id, {
  maps: { 11: true }, gold: { purchasable: true }, from: ['1001'],
  tags: ['3009', '3047'].includes(id) ? ['Boots'] : [],
}]));

function match(matchId, importedLobbyRank, win, opener, boots, support, keystone, opposingSupport, defensive = true) {
  const core = defensive ? [opener, 3109] : [opener];
  const items = [...core, boots, support];
  const selections = ids => ids.map(perk => ({ perk }));
  return {
    matchId, importedLobbyRank, win, opposingSupport, items, itemNames: items.map(id => names[id]),
    completedItemPurchases: core.map(id => ({ id, name: names[id] })),
    gameVersion: '16.23.1', kills: 1, deaths: 2, assists: 9, duration: 1500, champion: 'Senna',
    timestamp: Date.UTC(2026, 0, 27 - matchId.charCodeAt(0) + 97),
    perks: {
      styles: [
        { description: 'primaryStyle', style: 8200, selections: selections([keystone, 8226, 8210, 8237]) },
        { description: 'subStyle', style: 8400, selections: selections([8429, 8453]) },
      ],
      statPerks: { offense: 5005, flex: 5010, defense: 5011 },
    },
  };
}

const matches = [
  match('a', 'Diamond 4', true, 6620, 3009, 3869, 8214, 'Nami'),
  match('b', 'Master', false, 6620, 3009, 3869, 8214, 'Nami'),
  match('c', 'Diamond 2', true, 6620, 3009, 3870, 8214, 'Nami'),
  match('d', 'Diamond 1', true, 6620, 3047, 3869, 8214, 'Nami'),
  match('e', 'Diamond 3', true, 6620, 3009, 3869, 8229, 'Nami'),
  match('f', 'Diamond 2', false, 6617, 3047, 3869, 8214, 'Nami'),
  match('g', 'Emerald 1', true, 6620, 3009, 3869, 8214, 'Nami'),
  match('h', 'Diamond 3', true, 6620, 3009, 3869, 8214, 'Leona'),
  match('i', 'Diamond 3', true, 6617, 3009, 3870, 8214, 'Nami', false),
];
const bootsFirst = {
  ...matches[0],
  completedItemPurchases: [{ id: 6620, name: names[6620], timestamp: 200 }, matches[0].completedItemPurchases[1]],
  itemCompletionMs: [200, 300, 100, 50],
};
const bootsLater = { ...bootsFirst, matchId: 'boots-later', win: false, itemCompletionMs: [200, 300, 250, 50] };
const openerRecords = buildItemRecords([bootsFirst, bootsLater], new Map([['16.23', catalog]]), new Map());
assert.equal(openerRecords.find(row => row.combinationKey === 'first-item:3009')?.wins, 1);
assert.equal(openerRecords.find(row => row.combinationKey === 'first-item:6620')?.games, 1);
assert.equal(openerRecords.find(row => row.combinationKey === 'core:6620:3109')?.games, 2);
for (const [index, fixture] of supportFixtures.slice(0, 2).entries()) {
  matches[index] = { ...fixture.match, ...matches[index] };
}
matches[1].perks.statPerks.offense = 5008;
matches[0].enemyChampions = ['Sion', 'Poppy', 'Zed', 'Jinx', 'Nami'];
matches[7].enemyChampions = ['Ornn', 'Amumu', 'Viktor', 'Jinx', 'Leona'];
matches[0].allyChampions = ['Jax', 'Graves', 'Zed', 'Jinx'];
matches[7].allyChampions = ['Garen', 'Vi', 'Talon', 'Ashe'];
assert.ok(allyCompositionTraits(matches[0]).includes('AD-heavy'));
assert.ok(!allyCompositionTraits(matches[0]).includes('Sustain-heavy'));
assert.ok(allyCompositionTraits({ allyChampions: ['Garen', 'Vi', 'Viktor', 'Jinx'] }).includes('Range-heavy'));
assert.ok(allyCompositionTraits({ allyChampions: ['Garen', 'Warwick', 'Viktor', 'Jinx'] }).includes('Sustain-heavy'));
assert.ok(enemyCompositionTraits(matches[0]).includes('AD-heavy'));
assert.ok(enemyCompositionTraits(matches[0]).includes('Tank-heavy'));
assert.ok(enemyCompositionTraits(matches[7]).includes('Tank-heavy'));
assert.ok(!enemyCompositionTraits(matches[7]).includes('AD-heavy'));
assert.deepEqual(enemyCompositionTraits({ enemyChampions: ['Jinx'] }), []);
for (const [enemyChampions, qualifies] of [
  [['Renekton', 'Ambessa', 'Annie', 'Vayne', 'Nautilus'], false],
  [['Sion', 'Poppy', 'Viktor', 'Vayne', 'Nautilus'], false],
  [['DrMundo', 'Warwick', 'Viktor', 'Vayne', 'Nautilus'], true],
  [['Renekton', 'Poppy', 'Viktor', 'Vayne', 'Soraka'], true],
]) {
  assert.equal(enemyCompositionTraits({ enemyChampions }).includes('Sustain-heavy'), qualifies, enemyChampions.join(', '));
}
for (const [enemyChampions, qualifies] of [
  [['Jayce', 'Naafiri', 'Brand', 'Ezreal', 'Bard'], false],
  [['Ornn', 'Zac', 'Viktor', 'Ezreal', 'Leona'], true],
  [['Ornn', 'Zac', 'Brand', 'Ezreal', 'Karma'], true],
  [['Renekton', 'Vi', 'Lux', 'Ezreal', 'Karma'], true],
  [['Renekton', 'Jax', 'Lux', 'Ezreal', 'Karma'], false],
]) {
  assert.equal(enemyCompositionTraits({ enemyChampions }).includes('CC-heavy'), qualifies, enemyChampions.join(', '));
}
const [victoryScore, defeatScore] = matches.slice(0, 2).map(match => calculateSupportComparison(match).score);
assert.ok(Number.isFinite(victoryScore) && Number.isFinite(defeatScore) && victoryScore !== defeatScore);

const elements = new Map();
const draftChampions = Object.fromEntries(['Senna', 'Shen', 'Corki', 'JarvanIV'].map(id =>
  [id, { id, name: id === 'JarvanIV' ? 'Jarvan IV' : id }]));
function element(id) {
  if (!elements.has(id)) elements.set(id, new Element());
  return elements.get(id);
}

const frontendDir = new URL('../frontend/', import.meta.url);
const html = readFileSync(new URL('index.html', frontendDir), 'utf8');
element('setup-account-fields').hidden = false;
const tabs = new Map(['item', 'secondary'].map(group => [group,
  [...html.matchAll(new RegExp(`data-${group}-category="([^"]+)"`, 'g'))].map(([, category]) => {
    const button = element(category);
    button.dataset[group + 'Category'] = category;
    return button;
  }),
]));
const document = {
  addEventListener() {},
  getElementById: element,
  createElement: () => {
    const node = new Element();
    Object.defineProperty(node, 'id', { set: id => elements.set(id, node) });
    return node;
  },
  createTextNode: value => new Element(value),
  querySelectorAll(selector) {
    if (selector === 'main[data-page]') return ['/', '/draft', '/account'].map(page => {
      const screen = element(page);
      screen.dataset.page = page;
      return screen;
    });
    return selector === '[data-item-category]' ? tabs.get('item') : tabs.get('secondary');
  },
};
function Option(label, value) {
  return Object.assign(new Element(label), { value });
}

let dashboardMatches = matches;
const accountSetup = {
  ready: true, configured: true, keyConfigured: true, accountId: 'default',
  platform: 'EUW1', platforms: ['EUW1', 'NA1', 'LA1', 'LA2'],
  accounts: [
    { id: 'default', name: 'First#EUW', platform: 'EUW1' },
    { id: 'second', name: 'Second#NA1', platform: 'NA1' },
  ],
};
async function fetchFixture(url) {
  requests.push(url);
  if (url.startsWith('/api/matches?all=1')) return {
    ok: true, json: async () => ({ matches: dashboardMatches, setup: {
      ...accountSetup, accountId: new URL(url, 'http://localhost').searchParams.get('account') ?? 'default',
    } }),
  };
  if (url === '/api/setup') return { ok: true, json: async () => accountSetup };
  if (url === '/api/matches/refresh') return { ok: true, json: async () => ({ phase: 'complete', saved: 0 }) };
  if (url.startsWith('/api/rank')) return { ok: true, json: async () => ({ ranked: true, tier: 'DIAMOND', division: 'III', lp: 58 }) };
  if (url.startsWith('/api/profile-icon') || url.endsWith('/api/versions.json')) return { ok: false };
  if (url.endsWith('/realms/euw.json')) return { ok: true, json: async () => ({ n: { champion: '16.23.1', item: '16.23.1' } }) };
  if (url.endsWith('/champion.json')) return { ok: true, json: async () => ({ data: draftChampions }) };
  if (url.endsWith('/item.json')) return { ok: true, json: async () => ({ data: catalog }) };
  if (url.endsWith('/runesReforged.json')) return { ok: true, json: async () => [] };
  assert.fail('Unexpected request: ' + url);
}

const requests = [];
const flushUpdates = () => new Promise(resolve => setImmediate(resolve));
function expectHistory(...ids) {
  assert.deepEqual(element('match-list').children.map(row => row.title), ids);
}
function selectRow(table, key) {
  const row = element(table).children.find(candidate =>
    candidate.querySelectorAll('.combination-match-filter')[0]?.dataset.combinationKey === key);
  assert.ok(row, 'Expected a selectable row for ' + key);
  row.fire('click');
}
function clearFilter(label) {
  const chip = element('active-history-filters').children.find(button =>
    button.attributes.get('aria-label') === 'Clear ' + label);
  assert.ok(chip, 'Expected a clear button for ' + label);
  chip.fire('click');
}

async function run() {
  for (const id of ['lobby-rank', 'ally-adc', 'opponent-adc', 'opponent', 'ally-team', 'enemy-team']) {
    element(id + '-control').append(element(id + '-filter'));
  }
  const rank = element('lobby-rank-filter');
  rank.append(new Option('All Ranks', ''), new Option('Master+', 'master+'), new Option('Diamond+', 'diamond+'));
  element('victory-filter').checked = true;
  element('defeat-filter').checked = true;
  for (const id of ['lobby-rank-sort', 'support-sort', 'played-sort']) element(id).append(new Element());
  element('draft-advisor').open = true;
  const draftTab = element('draft-advisor-tab');
  draftTab.parentElement = new Element();
  element('recall-situation').value = 'draft';
  const location = new URL('http://localhost/draft?draftAllies=Shen,,,Corki&draftEnemies=,JarvanIV');
  const replacedUrls = [];
  const history = { replaceState(_state, _title, url) {
    replacedUrls.push(url.href);
    location.href = url.href;
  } };
  history.pushState = history.replaceState;
  const window = new Element();
  Object.assign(globalThis, { document, Option, fetch: fetchFixture, location, history, window });
  await import('../frontend/app.js');
  await flushUpdates();
  assert.ok(requests.some(url => url.endsWith('/realms/euw.json')));
  assert.ok(requests.every(url => !url.startsWith('/api/matches')));
  const { readDraftPicks, saveDraftPicks } = await import('../frontend/features/draft-advisor/draft-advisor-view.js');
  const champions = { ...draftChampions, Leona: { name: 'Leona' } };
  const draftUrl = new URL('http://localhost/?view=test');
  saveDraftPicks(draftUrl, ['Shen', '', '', 'Corki', 'Senna', '', 'JarvanIV', '', '', 'Leona']);
  assert.deepEqual(readDraftPicks(new URL(draftUrl.href).searchParams, champions), {
    allies: ['Shen', '', '', 'Corki'], enemies: ['', 'Jarvan IV', '', '', 'Leona'],
  });
  saveDraftPicks(draftUrl, []);
  assert.equal(draftUrl.search, '?view=test');
  await flushUpdates();
  assert.equal(element('draft-teams').hidden, false, element('draft-status').textContent);
  assert.equal(element('draft-allies-0-filter').value, 'Shen');
  assert.equal(element('draft-allies-3-filter').value, 'Corki');
  assert.equal(element('draft-allies-4-filter').value, 'Senna');
  assert.equal(element('draft-enemies-1-filter').value, 'Jarvan IV');
  element('draft-clear-all').fire('click');
  assert.equal(location.search, '');
  assert.equal(location.pathname, '/draft');
  assert.equal(element('draft-enemies-1-filter').value, '');
  element('recall-advisor-tab').fire('click');
  assert.equal(element('recall-result').hidden, false);
  assert.match(element('recall-plan').children[0].textContent, /Select an enemy champion/);
  draftTab.fire('click');
  assert.equal(element('recall-result').hidden, true);
  requests.length = 0;
  location.href = 'http://localhost/';
  window.fire('popstate');
  await flushUpdates();
  assert.ok(requests.includes('/api/matches?all=1'));
  assert.equal(requests.filter(url => url === '/api/matches/refresh').length, 1,
    'Opening the dashboard checks for new matches once');
  assert.match(element('notice').textContent, /up to date/);
  assert.ok(requests.every(url => !url.endsWith('/realms/euw.json')));
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i');
  element('played-sort').fire('click');
  expectHistory('i', 'h', 'g', 'f', 'e', 'd', 'c', 'b', 'a');
  element('played-sort').fire('click');
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i');
  element('keystones').fire('click');
  assert.equal(element('secondary-performance-heading').textContent, 'Keystone performance');
  assert.ok(element('build-rune-rows').children.some(row =>
    row.querySelectorAll('.combination-match-filter')[0]?.dataset.combinationKey === 'keystone:8214'));
  element('runes').fire('click');

  rank.value = 'diamond+';
  rank.fire('change');
  const champion = element('opponent-filter');
  champion.value = 'Nam';
  champion.fire('input');
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'h', 'i');
  champion.fire('keydown', { key: 'Enter' });
  await flushUpdates();
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'i');

  const cards = element('build-win-rates').querySelectorAll('.build-items-trigger');
  assert.deepEqual(cards.map(card => card.textContent).sort(), ['Defensive Healer', 'Healer']);
  rank.value = 'master+';
  rank.fire('change');
  const masterCards = element('build-win-rates').querySelectorAll('.build-items-trigger');
  assert.deepEqual(masterCards.map(card => card.textContent).sort(), ['Defensive Healer', 'Healer']);
  assert.equal(masterCards.find(card => card.textContent === 'Healer').disabled, true,
    'Keep a played build visible when the filter has no games for it');
  rank.value = 'diamond+';
  rank.fire('change');
  const restoredCards = element('build-win-rates').querySelectorAll('.build-items-trigger');
  const defensive = restoredCards.find(card => card.textContent === 'Defensive Healer');
  const healer = restoredCards.find(card => card.textContent === 'Healer');
  assert.equal(defensive.attributes.get('aria-pressed'), 'false');
  defensive.fire('click');
  await flushUpdates();
  expectHistory('a', 'b', 'c', 'd', 'e', 'f');
  assert.equal(healer.disabled, false, 'Build cards remain available within the matchup');

  element('first-item').fire('click');
  selectRow('build-item-rows', 'first-item:6620');
  element('boots').fire('click');
  const steelcaps = element('build-rune-rows').children.find(row =>
    row.querySelectorAll('.combination-match-filter')[0]?.dataset.combinationKey === 'item:3047');
  assert.ok(steelcaps);
  assert.equal(steelcaps.children[2].textContent, '1', 'Boot counts use the selected first item');
  selectRow('build-rune-rows', 'item:3009');
  element('support').fire('click');
  selectRow('build-rune-rows', 'item:3869');
  element('runes').fire('click');
  selectRow('build-rune-rows', 'rune:' + JSON.stringify([8200, [8214, 8226, 8210, 8237], 8400, [8429, 8453]]));
  element('core').fire('click');
  expectHistory('a', 'b');
  assert.equal(element('stat-matches').textContent, '2');
  assert.equal(element('stat-winrate').textContent, '50%');
  assert.equal(element('stat-kda').textContent, '5.00');
  assert.equal(element('stat-support-impact').textContent, ((victoryScore + defeatScore) / 2).toFixed(1) + '%');
  assert.equal(element('stat-rank').textContent, 'Diamond 3');
  assert.equal(element('stat-rank-lp').textContent, '58 LP');

  clearFilter('Boots');
  expectHistory('a', 'b', 'd');
  element('defeat-filter').checked = false;
  element('defeat-filter').fire('change');
  expectHistory('a', 'd');
  assert.equal(element('stat-matches').textContent, '3', 'The result checkbox filters history independently of the match count');
  assert.equal(element('stat-support-impact').textContent, victoryScore.toFixed(1) + '%');
  element('victory-filter').checked = false;
  element('victory-filter').fire('change');
  expectHistory();
  assert.equal(element('history-filter-empty').hidden, false);
  element('clear-insight-filters').fire('click');
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i');

  const rankSort = element('lobby-rank-sort');
  element('enemy-composition').fire('click');
  selectRow('build-rune-rows', 'enemy-composition:Tank-heavy');
  expectHistory('a', 'h');
  clearFilter('Tank-heavy');
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i');
  element('runes').fire('click');
  const compositionInput = type => element('enemy-composition-options').children
    .map(label => label.children[0]).find(input => input.value === type);
  const tankFilter = compositionInput('Tank-heavy');
  tankFilter.checked = true;
  tankFilter.fire('change');
  expectHistory('a', 'h');
  const allyRangeFilter = element('ally-composition-options').children
    .map(label => label.children[0]).find(input => input.value === 'Range-heavy');
  allyRangeFilter.checked = true;
  allyRangeFilter.fire('change');
  expectHistory();
  allyRangeFilter.checked = false;
  allyRangeFilter.fire('change');
  const physicalFilter = compositionInput('AD-heavy');
  physicalFilter.checked = true;
  physicalFilter.fire('change');
  expectHistory('a');
  assert.equal(element('stat-matches').textContent, '1');
  assert.equal(element('enemy-composition-label').textContent, 'Enemy composition (2)');
  element('clear-insight-filters').fire('click');
  assert.equal(tankFilter.checked, false);
  assert.equal(physicalFilter.checked, false);
  rankSort.fire('click');
  expectHistory('b', 'd', 'c', 'f', 'e', 'h', 'i', 'a', 'g');
  rankSort.fire('click');
  expectHistory('g', 'a', 'e', 'h', 'i', 'c', 'f', 'd', 'b');
  rankSort.fire('click');
  expectHistory('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i');

  dashboardMatches = matches.map(match => ({ ...match, importedLobbyRank: null }));
  element('update-btn').fire('click');
  await flushUpdates();
  assert.equal(rankSort.hidden, true);
  assert.equal(element('lobby-rank-filter').disabled, true);
  assert.equal(element('match-list').querySelectorAll('.lobby-rank-cell').length, 0);
  assert.equal(rank.value, '');

  dashboardMatches[0].lobbyRank = { tier: 'DIAMOND', division: 'IV' };
  element('update-btn').fire('click');
  await flushUpdates();
  assert.equal(rankSort.hidden, false);
  assert.equal(element('lobby-rank-filter').disabled, false);
  rank.value = 'diamond+';
  rank.fire('change');
  expectHistory('a');
  const accountPicker = element('account-picker');
  assert.equal(element('.header-profile').hidden, false);
  accountPicker.fire('click');
  const accountOptions = element('.header-profile-options').children;
  assert.deepEqual(accountOptions.map(option => option.children[1].firstElementChild.textContent), ['First', 'Second']);
  element('add-account').fire('click');
  assert.equal(element('account-setup').hidden, false);
  assert.equal(element('setup-account-fields').hidden, false);
  assert.deepEqual(element('setup-platform').children.slice(-2).map(option => [option.value, option.textContent]), [
    ['LA1', 'Latin America North (LAN)'], ['LA2', 'Latin America South (LAS)'],
  ]);
  element('cancel-account').fire('click');
  assert.equal(element('account-setup').hidden, true);
  accountOptions[1].fire('click');
  await flushUpdates();
  assert.equal(location.searchParams.get('account'), 'second');
  element('add-account').fire('click');
  const importStatus = {
    ...accountSetup, accountId: 'third', ready: false, phase: 'importing',
    checked: 6, saved: 0,
  };
  globalThis.fetch = async url => {
    if (url === '/api/setup' || url === '/api/setup?account=third') {
      return { ok: true, json: async () => importStatus };
    }
    return fetchFixture(url);
  };
  const originalSetTimeout = globalThis.setTimeout;
  let pollImport;
  globalThis.setTimeout = callback => { pollImport = callback; };
  try {
    element('setup-form').fire('submit');
    await flushUpdates();
    assert.equal(location.searchParams.get('account'), 'second');
    assert.equal(element('account-setup').hidden, true);
    assert.equal(element('import-ribbon').hidden, false);
    assert.equal(element('import-ribbon-action').hidden, true);
    assert.match(element('import-ribbon-status').textContent, /6 ranked games checked/);
    importStatus.checked = 7;
    await pollImport();
    assert.match(element('import-ribbon-status').textContent, /7 ranked games checked/);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.fetch = fetchFixture;
  }
  console.log('Match filter regression checks passed.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
