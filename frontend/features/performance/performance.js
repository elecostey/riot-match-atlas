// Decides each match?s build type from its items and runes.
// Counts games and wins for builds, rune pages, and enemy matchups.
// Uses Wilson scoring to account for sample size. Worst matchup sorts put
// champions with a win rate below 50% first.
// Uses Support Impact to break ties and averages per-minute build card stats.
import { isCompletedItem, itemPatch, supportQuestUpgrades } from '../../shared/league-items.js';
import { championKey } from '../match-filters/match-filters.js';
import { enemyCompositionTraits } from '../match-filters/team-composition.js';

const buildDescriptions = {
  Hybrid: 'AD and damage-focused AP items.',
  'Hybrid Healer': 'AD and healing/shielding items.',
  Healer: 'Healing/shielding or AP items.',
  'Defensive Healer': 'Healing/shielding or AP items with defensive gear.',
  'Defensive AD': 'AD items with tank gear.',
  AD: 'Attack damage items.',
  Lethality: 'Most completed items grant lethality.',
};
const buildTypes = Object.keys(buildDescriptions);

const buildItems = {
  // AP with base mana regeneration, or heal and shield power.
  Support: new Set([
    'Moonstone Renewer', 'Echoes of Helia', 'Dawncore', 'Staff of Flowing Water',
    'Ardent Censer', 'Redemption', "Mikael's Blessing", 'Diadem of Songs',
    "Shurelya's Battlesong", 'Forbidden Idol', 'Bandleglass Mirror', 'Imperial Mandate',
    'Chemtech Putrifier', 'Whispering Circlet',
  ]),
  AP: new Set([
    'Moonstone Renewer', 'Echoes of Helia', 'Dawncore', 'Staff of Flowing Water',
    'Ardent Censer', 'Redemption', "Shurelya's Battlesong", "Rod of Ages",
    "Rylai's Crystal Scepter", "Liandry's Torment",
    'Amplifying Tome', 'Blasting Wand', 'Needlessly Large Rod', 'Dark Seal',
    'Fiendish Codex', 'Aether Wisp', 'Bandleglass Mirror', 'Lich Bane', 'Imperial Mandate', 'Chemtech Putrifier',
    "Rabadon's Deathcap", 'Void Staff', 'Shadowflame', "Luden's Companion",
    'Stormsurge', 'Malignance', 'Horizon Focus', "Mejai's Soulstealer",
    'Cosmic Drive', "Archangel's Staff", "Seraph's Embrace", "Zhonya's Hourglass", "Banshee's Veil",
  ]),
  AD: new Set([
    'Black Cleaver', 'Statikk Shiv', 'Edge of Night', 'Chempunk Chainsword', 'Umbral Glaive',
    'Hubris', 'Rapid Firecannon', 'Blade of the Ruined King', 'Voltaic Cyclosword',
    'Bastionbreaker', "Serpent's Fang", 'Guardian Angel', 'Axiom Arc', 'Infinity Edge',
    'The Collector', 'Kraken Slayer', "Youmuu's Ghostblade", "Lord Dominik's Regards",
    'Mortal Reminder', 'Manamune', 'Muramana', 'Bloodthirster', "Yun Tal Wildarrows",
    'Essence Reaver', 'Trinity Force', 'Eclipse', "Serylda's Grudge",
    'Long Sword', 'Serrated Dirk', 'Tunneler', 'Pickaxe', 'B. F. Sword',
    "Death's Dance", 'Maw of Malmortius', "Wit's End", 'Mercurial Scimitar',
  ]),
  Tank: new Set([
    "Knight's Vow", 'Locket of the Iron Solari', 'Thornmail',
    "Randuin's Omen", 'Spirit Visage', 'Kaenic Rookern', "Jak'Sho, The Protean",
    "Dead Man's Plate", 'Force of Nature', 'Unending Despair', 'Iceborn Gauntlet',
    "Zeke's Convergence", 'Sunfire Aegis', 'Hollow Radiance', 'Abyssal Mask', 'Bandlepipes',
  ]),
  ResistTank: new Set(['Frozen Heart', 'Gargoyle Stoneplate']),
  ResistComponent: new Set([
    'Cloth Armor', 'Chain Vest', 'Null-Magic Mantle', 'Negatron Cloak',
    "Warden's Mail", 'Glacial Buckler', 'Aegis of the Legion', 'Spectre’s Cowl',
  ]),
  FinishedBoots: new Set([
    "Berserker's Greaves", 'Boots of Swiftness', 'Ionian Boots of Lucidity',
    "Mercury's Treads", 'Plated Steelcaps', "Sorcerer's Shoes", 'Synchronized Souls',
    'Armored Advance', 'Chainlaced Crushers', 'Crimson Lucidity', 'Forever Forward',
    'Gunmetal Greaves', 'Spellslingers Shoes', 'Swiftmarch',
  ]),
  Defensive: new Set([
    'Guardian Angel', "Death's Dance", 'Maw of Malmortius', "Wit's End",
    'Mercurial Scimitar', "Banshee's Veil", "Zhonya's Hourglass",
  ]),
  Component: new Set([
    'Forbidden Idol', 'Bandleglass Mirror', 'Amplifying Tome', 'Blasting Wand',
    'Needlessly Large Rod', 'Dark Seal', 'Fiendish Codex', 'Aether Wisp',
    'Long Sword', 'Serrated Dirk', 'Tunneler', 'Pickaxe', 'B. F. Sword',
  ]),
};
function buildType(itemNames, perks, itemIds = [], catalog = null) {
  const completed = itemIds.slice(0, 6).filter(id =>
    isCompletedItem(id, catalog) && !supportQuestUpgrades.has(id) && !catalog[id].tags?.includes('Boots'));
  const lethalityItems = completed.filter(id => {
    // Riot lists base item stats separately from passive and active effects.
    const stats = catalog[id].description?.match(/<stats>([\s\S]*?)<\/stats>/i)?.[1];
    return /\bLethality\b/i.test(stats ?? '');
  });
  if (lethalityItems.length * 2 > completed.length) return 'Lethality';

  const normalizeName = name => name.toLowerCase().replace(/\u2019/g, "'");
  const names = itemNames.map(normalizeName);
  const belongsTo = (items, name) => [...items].some(item => normalizeName(item) === name);
  const hasItem = items => names.some(name => belongsTo(items, name));
  // Components can signal defensive intent, but only completed items form a hybrid.
  const hasCompletedItem = items => names.some(name =>
    belongsTo(items, name) && !belongsTo(buildItems.Component, name));
  const support = hasItem(buildItems.Support);
  const healer = support || names.includes('dream maker');
  const ad = hasItem(buildItems.AD);
  const tank = hasItem(buildItems.Tank);
  const resistTank = hasItem(buildItems.ResistTank);
  const defensive = tank || resistTank || hasItem(buildItems.Defensive);
  const ap = hasItem(buildItems.AP);
  if (defensive && ap && (healer || !ad)) return 'Defensive Healer';
  if (ad && tank) return 'Defensive AD';
  if (hasCompletedItem(buildItems.AD)) {
    if (hasCompletedItem(buildItems.Support)) return 'Hybrid Healer';
    if (hasCompletedItem(buildItems.AP)) return 'Hybrid';
    return 'AD';
  }
  if (tank || resistTank) {
    const primary = perks?.styles?.find(style => style.description === 'primaryStyle');
    const keystone = primary?.selections?.[0]?.perk;
    const tankItems = names.filter(name => belongsTo(buildItems.Tank, name) || belongsTo(buildItems.ResistTank, name));
    if (keystone === 8005) return 'Defensive AD'; // Press the Attack
    if (support || names.includes('faerie charm') || (keystone === 8214 && tankItems.length === 1)) {
      return 'Defensive Healer'; // Healing component or Summon Aery with an unfinished build.
    }
    return 'Defensive AD';
  }
  if ((healer || ap || names.includes('faerie charm'))
    && hasItem(buildItems.FinishedBoots) && hasItem(buildItems.ResistComponent)) return 'Defensive Healer';
  if (healer || ap) return 'Healer';
  return ad ? 'AD' : null;
}

const buildColorClass = type => `match-build--${type.toLowerCase().replaceAll(' ', '-')}`;

function matchupLineup(champions, adc, support) {
  return [
    ...(champions ?? []).filter(champion => champion && champion !== adc && champion !== support)
      .map(champion => [null, champion]),
    ...[['ADC', adc], ['Support', support]].filter(([, champion]) => champion || !champions?.length),
  ];
}

function buildRankScore({ wins, games }) {
  // Lower bound of the 95% Wilson interval, to account for small samples.
  const rate = wins / games;
  const z = 1.9599639845;
  const adjustment = z ** 2 / games;
  const spread = z * Math.sqrt((rate * (1 - rate) + adjustment / 4) / games);
  return (rate + adjustment / 2 - spread) / (1 + adjustment);
}

function compareBuildPerformance(a, b) {
  return buildRankScore(b) - buildRankScore(a) || b.games - a.games;
}

function comparePerformanceWithSupportImpact(a, b) {
  const rank = compareBuildPerformance(a, b);
  if (rank || a.games !== b.games || a.wins !== b.wins) return rank;
  const first = averageRecordSupportImpact(a);
  const second = averageRecordSupportImpact(b);
  if (first == null) return second == null ? 0 : 1;
  if (second == null) return -1;
  return second - first;
}

function trackBuildRecordMatch(record, match, supportScores) {
  record.games += 1;
  record.wins += Number(match.win);
  if (!record.matchIds) return;
  record.matchIds.add(match.matchId);
  const score = supportScores.get(match);
  if (score != null) {
    record.supportScoreTotal += score;
    record.scoredGames += 1;
  }
}

function buildRecordTracking(key) {
  return { combinationKey: key, matchIds: new Set(), supportScoreTotal: 0, scoredGames: 0 };
}

const coreItemCounts = { 'first-item': 1, core: 2, 'three-core': 3, 'full-build': 4 };

function firstCompletedItem(match, catalog) {
  // Core purchases omit boots. Compare them with the saved final-slot boot times.
  const firstCore = match.completedItemPurchases?.[0];
  if (!Array.isArray(match.completedItemPurchases)) return undefined;
  let first = firstCore;
  for (const [slot, id] of match.items.entries()) {
    const timestamp = match.itemCompletionMs?.[slot];
    if (slot === 6 || !Number.isFinite(timestamp) || !catalog?.[id]?.tags?.includes('Boots')
      || !isCompletedItem(id, catalog)) continue;
    if (!first || (Number.isFinite(first.timestamp) && timestamp < first.timestamp)) {
      first = { id, name: catalog[id].name ?? match.itemNames[slot] ?? `Item #${id}`, timestamp };
    }
  }
  return first;
}

function buildItemRecords(matches, catalogs, supportScores) {
  const items = new Map();
  for (const match of matches) {
    const patch = itemPatch(match);
    const catalog = catalogs.get(patch);
    for (const [category, count] of Object.entries(coreItemCounts)) {
      const first = category === 'first-item' ? firstCompletedItem(match, catalog) : null;
      const core = category === 'first-item' ? (first ? [first] : []) : match.completedItemPurchases?.slice(0, count);
      if (core?.length !== count) continue;
      const key = `${category}:${core.map(item => item.id).join(':')}`;
      if (!items.has(key)) {
        items.set(key, {
          core, name: core.map(item => item.name).join(' / '), category, patch, games: 0, wins: 0, ...buildRecordTracking(key),
        });
      }
      trackBuildRecordMatch(items.get(key), match, supportScores);
    }
    // Each item counts once per game, even when it occupied more than one slot.
    const seen = new Set();
    for (const [slot, id] of match.items.entries()) {
      if (!id || slot === 6 || seen.has(id) || !isCompletedItem(id, catalog)) continue;
      seen.add(id);
      if (!items.has(id)) {
        items.set(id, {
          id, name: match.itemNames[slot] || `Item #${id}`,
          category: supportQuestUpgrades.has(id) ? 'support' : catalog[id].tags?.includes('Boots') ? 'boots' : 'items',
          patch,
          games: 0, wins: 0, ...buildRecordTracking(`item:${id}`),
        });
      }
      trackBuildRecordMatch(items.get(id), match, supportScores);
    }
  }
  return [...items.values()].sort((a, b) => comparePerformanceWithSupportImpact(a, b) || a.name.localeCompare(b.name));
}

function completeRunePage(perks) {
  const primary = perks?.styles?.find(style => style.description === 'primaryStyle');
  const secondary = perks?.styles?.find(style => style.description === 'subStyle');
  const primaryIds = primary?.selections?.map(selection => selection.perk) ?? [];
  const secondarySelections = [...(secondary?.selections ?? [])].sort((a, b) => a.perk - b.perk);
  const secondaryIds = secondarySelections.map(selection => selection.perk);
  if (primaryIds.length !== 4 || secondaryIds.length !== 2
      || ![...primaryIds, ...secondaryIds].every(Boolean)) return null;

  return {
    key: JSON.stringify([primary.style, primaryIds, secondary.style, secondaryIds]),
    perks: { styles: [primary, { ...secondary, selections: secondarySelections }] },
  };
}

function primaryKeystone(perks) {
  return perks?.styles?.find(style => style.description === 'primaryStyle')?.selections?.[0]?.perk;
}

function buildRuneRecords(matches, supportScores) {
  const pages = new Map();
  const keystones = new Map();
  for (const match of matches) {
    const patch = match.gameVersion?.split('.').slice(0, 2).join('.');
    const id = primaryKeystone(match.perks);
    if (id) {
      if (!keystones.has(id)) keystones.set(id, {
        id, patch, category: 'keystones', games: 0, wins: 0, ...buildRecordTracking(`keystone:${id}`),
      });
      trackBuildRecordMatch(keystones.get(id), match, supportScores);
    }
    const runePage = completeRunePage(match.perks);
    if (!runePage) continue;
    const key = runePage.key;
    if (!pages.has(key)) {
      pages.set(key, {
        perks: runePage.perks,
        ...buildRecordTracking(`rune:${key}`),
        patch,
        games: 0, wins: 0,
      });
    }
    trackBuildRecordMatch(pages.get(key), match, supportScores);
  }
  return {
    runes: [...pages.values()].sort(comparePerformanceWithSupportImpact),
    keystones: [...keystones.values()].sort(comparePerformanceWithSupportImpact),
  };
}

function enemyPerformanceRecords(matches, sort = 'best') {
  const worstFirst = sort !== 'best';
  const role = sort !== 'best' && sort !== 'worst' ? sort : null;
  const records = new Map();
  for (const match of matches) {
    const patch = match.gameVersion?.split('.').slice(0, 2).join('.');
    const enemies = role ? match.enemyChampionsByRole?.[role] ?? [
      role === 'BOTTOM' ? match.opponentAdc : role === 'UTILITY' ? match.opposingSupport : null,
    ] : matchupLineup(match.enemyChampions, match.opponentAdc, match.opposingSupport).map(([, name]) => name);
    const champions = new Map(enemies.filter(Boolean).map(name => [championKey(name), name]));
    for (const [key, name] of champions) {
      if (!records.has(key)) records.set(key, { name, patch, games: 0, wins: 0 });
      const record = records.get(key);
      record.games++;
      record.wins += Number(match.win);
    }
  }
  // The lower bound on losses is equivalent to the upper bound on wins.
  const lossRankScore = ({ wins, games }) => buildRankScore({ wins: games - wins, games });
  return [...records.values()].sort((a, b) => {
    const order = worstFirst
      ? Number(b.wins * 2 < b.games) - Number(a.wins * 2 < a.games)
        || lossRankScore(b) - lossRankScore(a) || b.games - a.games
      : compareBuildPerformance(a, b);
    return order || a.name.localeCompare(b.name);
  });
}

function enemyCompositionRecords(matches, supportScores) {
  const records = new Map();
  for (const match of matches) {
    if (match.remake) continue;
    for (const name of enemyCompositionTraits(match)) {
      if (!records.has(name)) records.set(name, {
        name, category: 'enemy-composition', games: 0, wins: 0,
        ...buildRecordTracking('enemy-composition:' + name),
      });
      trackBuildRecordMatch(records.get(name), match, supportScores);
    }
  }
  return [...records.values()].sort(comparePerformanceWithSupportImpact);
}

function averageRecordSupportImpact(record) {
  return record.scoredGames ? record.supportScoreTotal / record.scoredGames : null;
}

function restrictPerformanceRecords(records, itemRecord, matches, supportScores) {
  const itemMatches = matches.filter(match => itemRecord.matchIds.has(match.matchId));
  return records.flatMap(record => {
    const filtered = { ...record, games: 0, wins: 0, ...buildRecordTracking(record.combinationKey) };
    for (const match of itemMatches) {
      if (record.matchIds.has(match.matchId)) trackBuildRecordMatch(filtered, match, supportScores);
    }
    return filtered.games ? [filtered] : [];
  }).sort(comparePerformanceWithSupportImpact);
}

const buildItemSortValues = {
  games: record => record.games,
  winRate: record => record.wins / record.games,
  impact: averageRecordSupportImpact,
};

function sortBuildItemRecords(records, sort) {
  if (!sort) return records;
  const getValue = buildItemSortValues[sort.key];
  return [...records].sort((a, b) => {
    const first = getValue(a);
    const second = getValue(b);
    if (first == null) return second == null ? 0 : 1;
    if (second == null) return -1;
    return sort.direction * (first - second);
  });
}

function nextBuildSort(sort, key) {
  if (sort?.key !== key) return { key, direction: -1 };
  return sort.direction === -1 ? { key, direction: 1 } : null;
}

function averageBuildRates(matches) {
  const damageRates = [];
  const sustainRates = [];
  for (const { duration, damage, allyHealing, allyShielding } of matches) {
    if (!Number.isFinite(duration) || duration <= 0) continue;
    const minutes = duration / 60;
    if (Number.isFinite(damage)) damageRates.push(damage / minutes);
    if (Number.isFinite(allyHealing) && Number.isFinite(allyShielding)) {
      sustainRates.push((allyHealing + allyShielding) / minutes);
    }
  }
  const average = rates => rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
  return { damage: average(damageRates), sustain: average(sustainRates) };
}

function buildWinRateRecords(matches, availableBuildTypes, supportScores) {
  const records = new Map(availableBuildTypes.map(type => [type, { wins: 0, games: 0, matches: [], supportScoreTotal: 0, scoredGames: 0 }]));
  for (const match of matches) {
    const record = records.get(match.buildType);
    if (!record) continue;
    record.games += 1;
    record.wins += Number(match.win);
    record.matches.push(match);
    const score = supportScores.get(match);
    if (score != null) {
      record.supportScoreTotal += score;
      record.scoredGames += 1;
    }
  }

  return records;
}

function summarizeMatches(matches) {
  const n = matches.length;
  const wins = matches.reduce((s, m) => s + Number(m.win), 0);
  const kills = matches.reduce((s, m) => s + m.kills, 0);
  const deaths = matches.reduce((s, m) => s + m.deaths, 0);
  const assists = matches.reduce((s, m) => s + m.assists, 0);
  return { games: n, wins, kda: (kills + assists) / Math.max(deaths, 1) };
}

export {
  buildTypes, buildDescriptions, buildType, buildColorClass, matchupLineup, comparePerformanceWithSupportImpact, coreItemCounts,
  buildItemRecords, primaryKeystone, buildRuneRecords, enemyPerformanceRecords, enemyCompositionRecords, averageRecordSupportImpact,
  restrictPerformanceRecords, sortBuildItemRecords, nextBuildSort, averageBuildRates,
  buildWinRateRecords, summarizeMatches,
};
