// Checks what the Draft Advisor recommends for the example matchups.
// Uses a local item list and also checks champion traits, including crowd control.
import assert from 'node:assert/strict';
import { recommendSennaDraft, recommendPreferredSennaDraft, draftRecommendationMode, draftDamageEstimate, draftChampionTraits, completeDraftCrowdControl } from '../frontend/features/draft-advisor/draft-advisor.js';
import drafts from './advisor-fixtures.js';

const parsedFlay = ['Flay', 1.5, ['hard', 'slow']];
assert.deepEqual(completeDraftCrowdControl('Thresh', [parsedFlay]),
  [parsedFlay, ['Profile estimate', 1, ['cc']]]);
assert.deepEqual(completeDraftCrowdControl('Aatrox', []).flatMap(([, , types]) => types), ['hard']);
assert.deepEqual(completeDraftCrowdControl('Tryndamere', []).flatMap(([, , types]) => types), ['slow']);

// Offline Summoner's Rift catalog for the items exercised by the advisor.
// Keep purchase and stat fields here when the engine starts using them.
const items = Object.fromEntries([
  [2504, 'Kaenic Rookern'], [3006, "Berserker's Greaves", 'Boots'],
  [3009, 'Boots of Swiftness', 'Boots'], [3033, 'Mortal Reminder', 'AD'],
  [3047, 'Plated Steelcaps', 'Boots'], [3065, 'Spirit Visage'],
  [3071, 'Black Cleaver', 'AD'], [3087, 'Statikk Shiv', 'AD'],
  [3094, 'Rapid Firecannon'], [3107, 'Redemption', 'Mana'],
  [3109, "Knight's Vow"], [3123, "Executioner's Calling", 'AD'],
  [3143, "Randuin's Omen"], [3158, 'Ionian Boots of Lucidity', 'Boots'],
  [3179, 'Umbral Glaive', 'AD'], [3190, 'Locket of the Iron Solari'],
  [3111, "Mercury's Treads", 'Boots'], [3222, "Mikael's Blessing", 'Mana'],
  [3814, 'Edge of Night', 'AD'], [3869, 'Celestial Opposition'], [3870, 'Dream Maker'],
  [3871, "Zaz'Zak's Realmspike"], [3876, 'Solstice Sleigh'], [3877, 'Bloodsong'],
  [6609, 'Chempunk Chainsword', 'AD'], [6616, 'Staff of Flowing Water', 'Mana'],
  [6617, 'Moonstone Renewer', 'Mana'], [6620, 'Echoes of Helia', 'Mana'],
  [6621, 'Dawncore', 'Mana'], [6695, "Serpent's Fang", 'AD'],
  [6696, 'Axiom Arc', 'AD'], [6701, 'Opportunity', 'AD'],
].map(([id, name, trait]) => [id, {
  name, maps: { 11: true }, gold: { purchasable: true },
  from: id === 3123 ? [] : ['1001'],
  into: id === 3123 ? ['6609'] : [],
  tags: trait === 'Boots' ? ['Boots'] : [],
  description: trait === 'Mana' ? '100% Base Mana Regen' : trait === 'AD' ? '40 Attack Damage' : '',
}]));

const armorItems = [3047, 3109, 3143, 3190];
const antiHealItems = [3033, 3123, 6609];
const draftTeam = ids => ids.split(' ').map(id => ({ id, name: id, tags: [] }));
const preferredItems = {
  ...items,
  3504: { ...items[6617], name: 'Ardent Censer' },
};
const preferredAllies = draftTeam('Camille Elise Ahri Jhin');
const normalHybrid = recommendPreferredSennaDraft(preferredAllies,
  draftTeam('Jax Sejuani Velkoz Kaisa Karma'), preferredItems);
assert.equal(normalHybrid.recommended, 'Hybrid Healer');
assert.deepEqual(normalHybrid.core, [6620, 3071, 3087, 3107]);
const lowDiveEnemies = draftTeam('Jax Sejuani Velkoz Kaisa Karma');
assert.deepEqual(recommendPreferredSennaDraft(draftTeam('Shen Ivern Orianna Jinx'), lowDiveEnemies, preferredItems).core,
  [6620, 3071, 3087, 6616]);
assert.deepEqual(recommendPreferredSennaDraft(draftTeam('Garen Graves TwistedFate Jinx'), lowDiveEnemies, preferredItems).core,
  [6620, 3071, 3087, 3504]);
assert.deepEqual(normalHybrid.runes.secondary, [8304, 8316]);
const staffWithDivers = recommendPreferredSennaDraft(draftTeam('Kennen Ekko Viktor Jhin'),
  draftTeam('Jax Amumu Velkoz Kaisa Karma'), preferredItems);
assert.equal(staffWithDivers.core[3], 6616);
assert.match(staffWithDivers.itemReasons.find(([name]) => name === 'Staff of Flowing Water')[1], /Kennen, Ekko, Viktor/);
const diveEnemies = draftTeam('Volibear JarvanIV MissFortune Kaisa Bard');
const defensiveHealer = recommendPreferredSennaDraft(preferredAllies, diveEnemies, preferredItems);
assert.equal(defensiveHealer.recommended, 'Defensive Healer');
assert.deepEqual(defensiveHealer.core, [6620, 3071, 3109, 3190]);
const physicalDive = recommendPreferredSennaDraft(preferredAllies,
  draftTeam('Jayce Nocturne Xerath Jinx Karma'), preferredItems);
assert.deepEqual(physicalDive.core, [6620, 3109, 3190, 3071]);
const magicDive = recommendPreferredSennaDraft(preferredAllies,
  draftTeam('Jayce Diana Fizz Jinx Karma'), preferredItems);
assert.deepEqual(magicDive.core, [6620, 3190, 3109, 3071]);
const healingDraft = recommendPreferredSennaDraft(draftTeam('Jayce Diana Yasuo Ziggs'),
  draftTeam('Aatrox Kayn Katarina Draven Sona'), preferredItems);
assert.equal(healingDraft.recommended, 'Defensive Healer');
assert(healingDraft.core.includes(6609));
assert(!healingDraft.core.includes(3071));
const healingAndFrontline = recommendPreferredSennaDraft(preferredAllies,
  draftTeam('Aatrox Vi Katarina Draven Sona'), preferredItems);
assert.equal(healingAndFrontline.core[1], 3071);
assert.deepEqual(defensiveHealer.runes.secondary, [8429, 8453]);
assert.deepEqual(defensiveHealer.runes.primary, normalHybrid.runes.primary);
assert.deepEqual(defensiveHealer.runes.shards, [5005, 5010, 5011]);
assert.deepEqual(recommendPreferredSennaDraft(preferredAllies, diveEnemies, preferredItems, true).core,
  recommendSennaDraft(preferredAllies, diveEnemies, preferredItems).core);

const screenshotDraft = [
  draftTeam('Shen Yorick Hwei Caitlyn Senna'),
  draftTeam('Jayce Talon Zed Zeri Leona'),
];
assert(screenshotDraft.map(draftDamageEstimate).every(Number.isFinite),
  'The Draft Advisor table must be able to estimate both teams with Array.map');
const heavyFrontline = draftTeam('Sion RekSai Galio Kaisa Leona');
const physicalAllies = draftTeam('Vayne Ekko Akali Corki');
const frontlineRecommendation = recommendSennaDraft(physicalAllies, heavyFrontline, items);
assert.equal(frontlineRecommendation.recommended, 'Hybrid Healer');
assert.deepEqual(frontlineRecommendation.core.slice(0, 2), [6617, 3071]);
assert.deepEqual(frontlineRecommendation.runes, {
  primary: [8214, 8226, 8210, 8236], secondary: [8304, 8347], shards: [5007, 5010, 5011],
});
assert.equal(frontlineRecommendation.bootTiming.afterCore, 1);
assert.equal(frontlineRecommendation.boots, 3158, 'Hybrid Healer defaults to Lucidity');
for (const [enemies, boots] of [
  ['Ornn Graves Galio Kaisa Janna', 3009],
  ['Ornn Graves Sion Jinx Braum', 3047],
]) {
  const result = recommendSennaDraft(physicalAllies, draftTeam(enemies), items);
  assert.equal(result.build, 'Hybrid Healer');
  assert.equal(result.boots, boots, enemies + ' should override the Lucidity default');
  assert.deepEqual(result.runes, frontlineRecommendation.runes);
  assert.equal(result.bootTiming.afterCore, 1);
}
assert.equal(frontlineRecommendation.fallback, 'Healer');
assert.equal(recommendSennaDraft(draftTeam('Gwen Ekko Akali Corki'), heavyFrontline, items).recommended,
  'Healer');
const frontlineWithDirectDive = recommendSennaDraft(physicalAllies, draftTeam('Sion Vi Galio Kaisa Leona'), items);
assert.equal(frontlineWithDirectDive.recommended, 'Hybrid Healer');
assert.equal(frontlineWithDirectDive.fallback, 'Defensive Healer');
const nautilusFrontline = recommendSennaDraft(draftTeam('Gnar MonkeyKing Syndra Sivir'),
  draftTeam('Poppy Sejuani Viktor Jinx Nautilus'), items);
assert.equal(nautilusFrontline.recommended, 'Hybrid Healer');
assert.equal(nautilusFrontline.fallback, 'Defensive Healer');
const loneBurstDiver = recommendSennaDraft(physicalAllies, draftTeam('Shen Diana Syndra Ezreal Nami'), items);
assert.equal(loneBurstDiver.recommended, 'Healer', 'Shen’s follow-up should not count as a second backline threat');
const oneBurstWithFrontline = recommendSennaDraft(physicalAllies, draftTeam('Ornn Diana Jax Ezreal Rell'), items);
assert.equal(oneBurstWithFrontline.defensiveTriggers.burstBacklineAccess, true);
assert.equal(oneBurstWithFrontline.recommended, 'Hybrid Healer');
assert.equal(oneBurstWithFrontline.fallback, 'Defensive Healer');
for (const [enemies, defensiveItem] of [
  ['Garen Talon Zed Ezreal Nautilus', 3109],
  ['Garen Talon Zed Ezreal Janna', 3109],
  ['Garen Ekko Fizz Ezreal Janna', 3190],
  ['Garen Talon Fizz Ezreal Janna', 3190],
]) {
  const result = recommendSennaDraft(physicalAllies, draftTeam(enemies), items);
  assert.equal(result.recommended, 'Defensive Healer', enemies);
  assert(result.core.includes(defensiveItem), enemies + ' should recommend ' + items[defensiveItem].name);
}
const mixedDiveAllies = draftTeam('Shen Yorick Hwei Caitlyn');
const mixedDiveEnemies = draftTeam('Jayce Vi Diana Zeri Leona');
const mixedDive = recommendSennaDraft(mixedDiveAllies, mixedDiveEnemies, items);
assert.equal(mixedDive.recommended, 'Defensive Healer');
assert.equal(mixedDive.fallback, 'Hybrid Healer');
assert(mixedDive.core.includes(3190), 'Vi and Diana together should favor Locket');
assert(mixedDive.itemReasons.some(([item, reason]) =>
  item === items[3190].name && reason.includes('Vi') && reason.includes('Diana')));
assert.equal(recommendSennaDraft(physicalAllies, draftTeam('Ornn Diana Zed Ezreal Rell'), items).recommended,
  'Defensive Healer');
const jarvanAndMalphite = recommendSennaDraft(draftTeam('Camille Viego Syndra Draven'),
  draftTeam('Malphite JarvanIV Lissandra Zeri Lulu'), items);
assert.equal(jarvanAndMalphite.recommended, 'Defensive Healer');
assert.equal(jarvanAndMalphite.fallback, 'Hybrid Healer');
assert(jarvanAndMalphite.core.includes(3190));
const jarvanDraftAllies = draftTeam('Camille Viego Syndra Draven');
for (const [mid, defense] of [['Zed', 3109], ['Diana', 3190]]) {
  const result = recommendSennaDraft(jarvanDraftAllies,
    draftTeam(`Malphite JarvanIV ${mid} Zeri Nautilus`), items);
  assert.equal(result.recommended, 'Defensive Healer');
  assert(result.core.includes(defense), `Expected ${items[defense].name} against ${mid}`);
  assert(!result.core.includes(defense === 3109 ? 3190 : 3109));
}

const defensiveCleaver = recommendSennaDraft(physicalAllies,
  draftTeam('Renekton Zac Zed Zeri Pyke'), items);
assert.equal(defensiveCleaver.build, 'Defensive Healer');
assert.deepEqual(defensiveCleaver.core.slice(1, 3), [3109, 3071]);
assert(!defensiveCleaver.core.includes(3143));
const loneSoraka = recommendSennaDraft(physicalAllies, draftTeam('Jayce Graves Viktor Ezreal Soraka'), items);
assert(loneSoraka.rushExecutioners, 'Soraka alone can justify the early anti-heal purchase');
assert(!recommendSennaDraft(physicalAllies, draftTeam('Jayce Graves Viktor Ezreal Soraka'), items, false,
  { alliedAntiHeal: true }).rushExecutioners);

const checks = {
  healerDefault: ({ result }) => {
    assert.equal(result.recommended, 'Healer');
    assert.notEqual(result.fallback, 'Defensive Healer');
  },
  earlyAntiHeal: ({ result }) => {
    assert(result.rushExecutioners || result.core.slice(0, 2).some(id => antiHealItems.includes(id)),
      'Expected an early anti-heal purchase');
    if (result.rushExecutioners) assert.equal(result.core[3], 6609, 'Finish the anti-heal component in the last slot');
  },
  situationalAntiHeal: ({ result }) => {
    assert(!result.rushExecutioners, 'One ordinary healer should not trigger an anti-heal rush');
    assert(!result.core.some(id => antiHealItems.includes(id)), 'Keep anti-heal out of the core build');
    assert(result.situationalItems.includes(3123), 'Offer Executioner’s Calling as a situational option');
  },
  defensiveBuild: ({ result }) => {
    assert.equal(result.build, 'Defensive Healer');
    assert(result.core.some(id => [...armorItems, 2504, 3065].includes(id)), 'Expected a defensive core item');
  },
  armor: ({ result, enemies }) => {
    assert(draftDamageEstimate(enemies) >= 65, 'Fixture must describe a physical-heavy draft');
    assert([result.boots, ...result.core].some(id => armorItems.includes(id)), 'Expected an armor option');
  },
  provisionalRunes: ({ mode, result }) => {
    assert.equal(mode, 'provisional');
    assert.equal(result.runes.primary.length, 4);
    assert.equal(result.runes.secondary.length, 2);
    assert.equal(result.runes.shards.length, 3);
  },
  cleanseSecond: ({ result }) => {
    assert.equal(result.core[1], 3222, 'Urgent cleanse should take the second core slot');
  },
  noDuplicateAntiHeal: ({ result, withoutCoverage }) => {
    const hasAntiHeal = draft => draft.rushExecutioners
      || [...draft.core, ...draft.situationalItems].some(id => antiHealItems.includes(id));
    assert(hasAntiHeal(withoutCoverage), 'Fixture must need an anti-heal option before coverage is supplied');
    assert(!hasAntiHeal(result), 'Known allied coverage should suppress duplicate anti-heal');
  },
  shieldFight: ({ result }) => assert.equal(result.prioritizeUltShield, true, 'Expected an R-focused fight'),
  repeatedHealing: ({ result }) => assert.equal(result.prioritizeUltShield, false, 'Expected a repeated-Q fight'),
  knightsVow: ({ result }) => assert(result.core.includes(3109), 'Expected Knight’s Vow'),
  locket: ({ result }) => assert(result.core.includes(3190), 'Expected Locket'),
  dawncore: ({ result }) => assert.equal(result.core[3], 6621, 'Expected Dawncore in the final slot'),
  randuins: ({ result }) => assert.equal(result.core[2], 3143, 'Expected Randuin’s in the third slot'),
  fallback: ({ result, withoutCoverage }) => {
    assert.equal(result.build, withoutCoverage.fallback);
    assert.notEqual(result.build, withoutCoverage.recommended);
  },
  coordinatedDiveProtection: ({ result, control }) => {
    assert.equal(result.recommended, 'Defensive Healer');
    assert.equal(control.recommended, result.recommended);
    assert(result.core.includes(3109) && control.core.includes(3109),
      'Vi’s physical direct access should favor Knight’s Vow with or without Rell');
  },
  carryProtectionFallback: ({ result, control, fallback, controlFallback }) => {
    assert.equal(result.recommended, 'Defensive Healer');
    assert.equal(control.recommended, result.recommended);
    assert.equal(result.fallback, 'Defensive AD');
    assert.equal(result.defensiveTriggers.carryProtection, true);
    assert.equal(control.defensiveTriggers.carryProtection, false);
    assert.equal(fallback.core[0], 3109, 'Open the fallback with Knight’s Vow');
    assert(fallback.core.includes(3071), 'Keep Black Cleaver in the fallback');
    assert.notDeepEqual(controlFallback.core.slice(0, 2), fallback.core.slice(0, 2));
  },
};

assert.equal(drafts.length, 100, 'Keep 100 representative scenarios in the suite');
assert.equal(new Set(drafts.map(draft => draft.name)).size, drafts.length);
assert.equal(new Set(drafts.map(({ allies, enemies }) => JSON.stringify([allies, enemies]))).size, drafts.length,
  'Each fixture should represent a distinct draft');
const defensiveFixtures = drafts.filter(draft => draft.trigger);
assert.equal(defensiveFixtures.length, 2);
assert.equal(new Set(defensiveFixtures.map(draft => draft.trigger)).size, defensiveFixtures.length);
assert.equal(draftRecommendationMode(['', '', '', '', 'Senna', '', '', '', 'Ashe', '']), 'hidden');
let failures = 0;
for (const draft of drafts) {
  try {
    const ids = [...draft.allies, 'Senna', ...draft.enemies];
    const filled = ids.filter(id => id !== '?');
    assert.equal(ids.length, 10);
    assert.equal(new Set(filled).size, filled.length, 'Duplicate champion in fixture');
    for (const id of filled) assert(draftChampionTraits[id], 'Unknown champion ' + id);
    assert(draft.checks?.length, 'Every fixture needs an expectation');
    const champion = id => ({ id: id === '?' ? '' : id, name: id === '?' ? '' : id, tags: [] });
    const allies = draft.allies.map(champion);
    const enemies = draft.enemies.map(champion);
    const mode = draftRecommendationMode(ids.map(id => id === '?' ? '' : id));
    const result = recommendSennaDraft(allies, enemies, items, draft.showFallback, { alliedAntiHeal: draft.alliedAntiHeal });
    const baseline = draft.alliedAntiHeal || draft.showFallback
      ? recommendSennaDraft(allies, enemies, items, draft.showFallback && Boolean(draft.alliedAntiHeal))
      : result;
    assert.equal(mode, filled.length === 10 ? 'complete' : 'provisional');
    assert(result.runes.primary.every(Number.isInteger), 'Runes must have numeric IDs');
    assert(result.core.length > 0 && result.core.length <= 4);
    assert.equal(new Set(result.core).size, result.core.length, 'Duplicate core item');
    if (result.build === 'Defensive Healer' && result.core.includes(3190)) {
      assert([6617, 6620].includes(result.core[0]), 'Complete Moonstone or Helia before Locket');
    }
    assert([...result.core, result.quest, result.boots].every(id => items[id]), 'Recommended item is missing from the catalog');
    const control = draft.control
      ? recommendSennaDraft(draft.control.allies.map(champion), draft.control.enemies.map(champion), items) : null;
    for (const check of draft.checks) {
      const compareFallback = check === 'carryProtectionFallback';
      const fallback = compareFallback ? recommendSennaDraft(allies, enemies, items, true) : null;
      const controlFallback = compareFallback
        ? recommendSennaDraft(draft.control.allies.map(champion), draft.control.enemies.map(champion), items, true) : null;
      checks[check]({ result, enemies, mode, withoutCoverage: baseline, control, fallback, controlFallback });
    }
    if (draft.trigger) {
      assert.equal(result.defensiveTriggers[draft.trigger], true, 'Expected the named Defensive Healer trigger to fire');
      assert.equal(control.defensiveTriggers[draft.trigger], false, 'Expected the control to remove the named trigger');
      assert.equal(control.recommended, 'Healer', 'Removing the trigger should restore Healer');
    }
  } catch (error) {
    failures++;
    process.stderr.write(`FAIL ${draft.name}\n  ${error.message}\n`);
  }
}
console.log(`${drafts.length - failures}/${drafts.length} advisor scenarios passed`);
if (failures) process.exitCode = 1;
