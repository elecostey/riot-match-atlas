// Calculates Senna?s and the enemy support?s scores for a match.
// Both start at 50. The gap in each stat adds or takes away points.
// Each stat has a limit based on its weight. Enemy weights depend on their class.
// Returns the scores and the numbers used in the details table.
function supportValues(match) {
  const minutes = match.duration / 60;
  const perMinute = total => minutes > 0 && total != null ? total / minutes : null;
  return [
    match.teamKills > 0 ? (match.kills + match.assists) * 100 / match.teamKills : null,
    perMinute(match.allyHealing),
    perMinute(match.allyShielding),
    perMinute(match.vision),
  ];
}

const roamingMetricLabel = 'Roaming takedowns before 15:00';

const comparisonMetrics = [
  ['Kill participation', 1, '%', 1, 18],
  ['Ally healing + shielding', 0, '', 0, 10],
  ['Crowd control time', 1, ' s', 0, 3],
  ['Ally saves', 1, '', 0, 3],
  ['Picks after immobilizing', 1, '', 0, 1],
  [roamingMetricLabel, 1, '', 0, 5],
  ['Deaths', 1, '', 0, 14 * 0.60, true],
  ['Time dead', 1, ' s', 0, 14 * 0.40, true],
  ['Turret damage', 0, '', 0, 2],
  ['Epic monster participation', 1, '%', 1, 4],
  ['Gold', 0, '', 0, 5 * 0.25],
  ['Experience', 0, '', 0, 5 * 0.25],
  ['Lane lead (gold + XP)', 0, '', 0, 5 * 0.50],
  ['Damage to champions', 0, '', 0, 3],
  ['Damage per gold', 2, '', 2, 1],
  ['Kills', 1, '', 0, 2],
  ['KDA', 2, '', 2, 2],
  ['Damage mitigated', 0, '', 0, 2],
  ['Vision score', 1, '', 0, 23],
  ['Epic monster damage', 0, '', 0, 2],
];

const comparisonCategoryStarts = {
  0: 'Teamplay',
  6: 'Survival',
  8: 'Objectives',
  10: 'Economy',
  13: 'Combat',
  17: 'Frontline',
  18: 'Vision',
};

const comparisonCategories = [];
for (const [index, metric] of comparisonMetrics.entries()) {
  const label = comparisonCategoryStarts[index];
  if (label) comparisonCategories.push({ label, stats: [], weight: 0 });
  const category = metric[0] === 'Epic monster damage'
    ? comparisonCategories.find(group => group.label === 'Objectives')
    : comparisonCategories[comparisonCategories.length - 1];
  const weight = Math.round(metric[4]);
  category.stats.push({ index, weight });
  category.weight += weight;
}
comparisonCategories.sort((a, b) => b.weight - a.weight);
for (const category of comparisonCategories) {
  category.stats.sort((a, b) => b.weight - a.weight);
}

function comparisonValues(match) {
  const [participation] = supportValues(match);
  const { allyHealing, allyShielding, vision } = match;
  const sustain = allyHealing == null || allyShielding == null ? null : allyHealing + allyShielding;
  const { gold, experience, damage, kills, deaths, assists } = match;
  const damagePerGold = gold > 0 && Number.isFinite(damage) ? damage / gold : null;
  const kda = [kills, deaths, assists].every(Number.isFinite) ? (kills + assists) / Math.max(1, deaths) : null;
  const laneLead = Number.isFinite(gold) && Number.isFinite(experience) ? gold + experience : null;
  return [participation, sustain, match.crowdControlSeconds, match.allySaves, match.immobilizeAndKillWithAlly,
    match.outsideBotTakedownsBefore15, match.deaths, match.timeDeadSeconds, match.turretDamage, match.epicMonsterMatchParticipation,
    gold, experience, laneLead, damage, damagePerGold, kills, kda, match.damageMitigated, vision, match.epicMonsterDamage];
}

const supportChampionsByClass = {
  Catcher: ['Nautilus', 'Thresh', 'Blitzcrank', 'Zilean', 'Bard', 'Zyra', 'Rakan', 'Morgana'],
  Enchanter: [
    'Nami', 'Seraphine', 'Soraka', 'Lulu', 'Karma', 'Yuumi', 'Sona', 'Renata', 'RenataGlasc', 'Janna', 'Milio', 'Ivern',
  ],
  Vanguard: [
    'Leona', 'Alistar', 'Rell', 'Rammus', 'Sion', 'Zac', 'Malphite', 'Amumu', 'Maokai', 'Gragas',
    'Chogath', 'Ornn', 'Sejuani', 'Nunu', 'Nunu & Willump',
  ],
  Artillery: ['Lux', 'Velkoz', 'Mel', 'Ziggs', 'Hwei', 'Xerath'],
  Warden: ['Shen', 'TahmKench', 'Braum', 'Taric', 'Galio', 'Poppy'],
  Battlemage: [
    'Swain', 'Rumble', 'Heimerdinger', 'Malzahar', 'Taliyah', 'Anivia', 'AurelionSol', 'Azir',
    'Cassiopeia', 'Karthus', 'Ryze', 'Viktor', 'Vladimir', 'Aurora',
  ],
  Diver: [
    'Camille', 'Pantheon', 'Elise', 'JarvanIV', 'Jarvan IV', 'LeeSin', 'Lee Sin',
    'Gnar', 'Hecarim', 'Skarner', 'Jayce', 'Singed', 'Briar', 'Diana', 'Irelia', 'Olaf',
    'RekSai', 'Renekton', 'Vi', 'Warwick', 'MonkeyKing', 'Wukong', 'XinZhao', 'Zaahen',
  ],
  Assassin: [
    'Pyke', 'Fizz', 'Nidalee', 'Shaco', 'Naafiri', 'Nocturne', 'Akali', 'Ekko', 'Evelynn',
    'Kassadin', 'Katarina', 'Kayn', 'Khazix', 'Locke', 'Qiyana', 'Rengar', 'Talon', 'Zed',
  ],
  Skirmisher: [
    'MasterYi', 'Sylas', 'KSante', 'Lillia', 'Ambessa', 'Jax', 'Kled', 'Belveth', 'Fiora', 'Gwen',
    'Riven', 'Tryndamere', 'Viego', 'Yasuo', 'Yone',
  ],
  Marksman: [
    'Ashe', 'MissFortune', 'Kaisa', "Kai'Sa", 'Kai’Sa', 'Kayle', 'Teemo', 'Akshan', 'Aphelios',
    'Caitlyn', 'Corki', 'Draven', 'Ezreal', 'Graves', 'Jhin', 'Jinx', 'Kalista', 'Kindred',
    'KogMaw', 'Lucian', 'Nilah', 'Quinn', 'Samira', 'Sivir', 'Smolder', 'Tristana', 'Twitch',
    'Varus', 'Vayne', 'Xayah', 'Yunara', 'Zeri', 'Gangplank',
  ],
  Burst: [
    'Fiddlesticks', 'Veigar', 'Leblanc', 'Neeko', 'Brand', 'Zoe',
    'Ahri', 'Lissandra', 'TwistedFate', 'Annie', 'Kennen', 'Orianna', 'Syndra', 'Vex',
  ],
  Juggernaut: [
    'Sett', 'Volibear', 'DrMundo', 'Garen', 'Nasus', 'Trundle', 'Mordekaiser',
    'Shyvana', 'Aatrox', 'Darius', 'Illaoi', 'Udyr', 'Urgot', 'Yorick',
  ],
  Senna: ['Senna'],
};

const supportChampionKey = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const supportClassByChampion = new Map(Object.entries(supportChampionsByClass)
  .flatMap(([type, names]) => names.map(name => [supportChampionKey(name), type])));

// Reserve 5% for roaming and 2% for epic monster damage, then distribute the remaining 93% using the reference profiles.
function supportClassWeights(teamplay, teamplayShares, survival, objectives, objectiveShares,
  economy, combat, combatShares, frontline, vision) {
  const weighted = (category, shares) => {
    const total = shares.reduce((sum, share) => sum + share, 0);
    return shares.map(share => category * share / total);
  };
  const reference = [
    ...weighted(teamplay, teamplayShares), 0,
    ...weighted(survival, [60, 40]),
    ...weighted(objectives, objectiveShares.slice(0, 2)),
    ...weighted(economy, [25, 25, 50]),
    ...weighted(combat, combatShares),
    frontline, vision, 0,
  ];
  const total = reference.reduce((sum, weight) => sum + weight, 0);
  const quotas = reference.map(weight => weight / total * 93);
  const weights = quotas.map(Math.floor);
  const remaining = 93 - weights.reduce((sum, weight) => sum + weight, 0);
  const remainders = quotas.map((quota, index) => ({ index, fraction: quota - weights[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of remainders.slice(0, remaining)) weights[index] += 1;
  weights[5] = 5;
  weights[19] = 2;
  return weights;
}

// The Juggernaut profile already specifies whole percentages totaling 100.
const juggernautWeights = {
  'Kill participation': 18,
  [roamingMetricLabel]: 5,
  'Crowd control time': 6,
  'Picks after immobilizing': 3,
  'Vision score': 23,
  Deaths: 8,
  'Time dead': 5,
  'Epic monster participation': 4,
  'Turret damage': 2,
  'Epic monster damage': 2,
  'Damage to champions': 3,
  Kills: 2,
  KDA: 2,
  'Damage per gold': 1,
  'Lane lead (gold + XP)': 3,
  Gold: 1,
  Experience: 1,
  'Damage mitigated': 11,
};

const supportWeights = {
  Senna: comparisonMetrics.map(metric => Math.round(metric[4])),
  Catcher: supportClassWeights(40, [38, 9, 30, 4, 19], 13, 8, [21, 53, 26], 5, 7, [35, 14, 21, 28], 4, 22),
  Enchanter: supportClassWeights(44, [32, 39, 9, 13, 6], 13, 8, [21, 53, 26], 5, 5, [40, 16, 12, 32], 2, 22),
  Vanguard: supportClassWeights(36, [48, 0, 38, 0, 14], 10, 8, [21, 53, 26], 4, 5, [38, 15, 15, 30], 16, 21),
  Artillery: supportClassWeights(33, [74, 9, 13, 3, 1], 16, 9, [21, 53, 26], 5, 12, [29, 15, 27, 23], 2, 24),
  Warden: supportClassWeights(38, [40, 21, 21, 10, 8], 11, 8, [21, 53, 26], 4, 5, [38, 15, 14, 31], 13, 21),
  Battlemage: supportClassWeights(32, [69, 0, 17, 0, 14], 14, 9, [21, 53, 26], 5, 12, [28, 12, 28, 23], 4, 24),
  Diver: supportClassWeights(33, [60, 0, 29, 0, 12], 13, 8, [21, 53, 26], 5, 9, [28, 11, 33, 22], 9, 22),
  Assassin: supportClassWeights(34, [65, 4, 21, 2, 8], 15, 9, [21, 53, 26], 5, 11, [26, 10, 35, 21], 3, 24),
  Skirmisher: supportClassWeights(31, [83, 0, 17, 0, 0], 14, 9, [21, 53, 26], 5, 11, [28, 11, 28, 22], 7, 23),
  Marksman: supportClassWeights(32, [89, 0, 11, 0, 0], 16, 9, [26, 50, 25], 5, 12, [32, 14, 27, 22], 2, 24),
  Burst: supportClassWeights(33, [69, 0, 17, 0, 14], 14, 9, [21, 53, 26], 5, 12, [28, 11, 33, 22], 2, 24),
  Juggernaut: comparisonMetrics.map(([label]) => juggernautWeights[label] ?? 0),
};

const supportOutputScale = 10000;
const volumeAdjustedSupportMetrics = new Set([
  'Ally healing + shielding', 'Turret damage', 'Epic monster damage', 'Damage to champions',
  'Lane lead (gold + XP)', 'Gold', 'Experience', 'Damage mitigated',
]);
const lowerVolumeSupportMetrics = new Set(['Crowd control time', 'Vision score', 'Time dead']);
const smoothedSupportMetrics = new Set([
  'Ally saves', 'Picks after immobilizing', roamingMetricLabel, 'Kills', 'KDA',
]);

function calculateSupportComparison(match) {
  const opponent = match.enemySupportStats;
  const enemyName = opponent?.champion || match.opposingSupport || 'Enemy support';
  const enemyClass = supportClassByChampion.get(supportChampionKey(enemyName));
  const enemyWeights = supportWeights[enemyClass];
  const actual = comparisonValues(match);
  const enemy = opponent ? comparisonValues({
    ...opponent, duration: match.duration, outsideBotTakedownsBefore15: match.enemySupportRoamingBefore15,
  }) : [];
  let sennaScore = 50;
  let enemyScore = 50;
  let hasComparison = false;
  const metrics = comparisonMetrics.map(([label, , , , , lowerIsBetter], index) => {
    const value = actual[index] ?? null;
    const expected = enemy[index] ?? null;
    const weight = supportWeights.Senna[index];
    const enemyWeight = enemyWeights?.[index] ?? null;
    const comparable = Number.isFinite(value) && Number.isFinite(expected)
      && (label !== roamingMetricLabel || match.duration >= 900);
    if (!comparable) return { value, expected, weight, enemyWeight, points: null, enemyPoints: null };
    const gap = value - expected;
    const total = value + expected;
    let share = total > 0 ? gap / total : 0;
    if (volumeAdjustedSupportMetrics.has(label)) {
      share *= -Math.expm1(-total / supportOutputScale);
    } else if (lowerVolumeSupportMetrics.has(label)) {
      share *= -Math.expm1(-total / 50);
    } else if (smoothedSupportMetrics.has(label)) {
      share = Math.sign(gap) * -Math.expm1(-((gap / 5) ** 2)) * (0.75 + 0.25 * Math.abs(share));
    }
    if (lowerIsBetter) share = -share;
    // Half the weight is the baseline, so the adjustment can move at most half the weight.
    share = Math.max(-0.5, Math.min(0.5, share));
    const points = weight ? weight * share : null;
    const enemyPoints = enemyWeight ? -enemyWeight * share : null;
    if (points !== null || enemyPoints !== null) hasComparison = true;
    sennaScore += points ?? 0;
    enemyScore += enemyPoints ?? 0;
    return { value, expected, weight, enemyWeight, points, enemyPoints };
  });
  const score = hasComparison && enemyWeights ? Math.min(100, Math.ceil(sennaScore)) : null;
  return { score, metrics, sennaScore, enemyScore, enemyName, enemyClass };
}

export { calculateSupportComparison, comparisonMetrics, comparisonCategories, roamingMetricLabel };
