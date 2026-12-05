// Classifies complete lineups for the Ally and Enemy composition filters.
// Uses Draft Advisor profiles for damage, engage, durability, and sustain.
// Match filters use these labels to select games that match every choice.
import {
  draftChampionTraits, draftDamageEstimate,
  draftOpeners, draftProtection, draftTraitsForChampion,
} from '../draft-advisor/draft-advisor.js';

export const compositionTypes = [
  'Tank-heavy', 'Assassin-heavy', 'Burst-heavy', 'Poke-heavy', 'Engage-heavy',
  'CC-heavy', 'AD-heavy', 'AP-heavy', 'Sustain-heavy', 'Range-heavy',
];

const championKey = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const championIds = new Map(Object.keys(draftChampionTraits).map(id => [championKey(id), id]));
championIds.set('wukong', 'MonkeyKing');
championIds.set('nunuandwillump', 'Nunu');
const tanks = new Set(('Alistar Amumu Braum Chogath DrMundo Galio KSante Leona Malphite Maokai Nautilus ' +
  'Ornn Poppy Rammus Rell Sejuani Shen Sion Skarner TahmKench Taric Zac').split(' '));
const assassins = new Set(('Akali Evelynn Fizz Kassadin Katarina Khazix Leblanc Locke Naafiri Nocturne ' +
  'Pyke Qiyana Rengar Shaco Talon Zed').toLowerCase().split(' '));
const poke = new Set(('Ashe Caitlyn Corki Ezreal Hwei Jayce Jhin Jinx Karma KogMaw Lux Mel Nidalee ' +
  'Smolder Varus Velkoz Viktor Xerath Ziggs Zoe').split(' '));
const longRange = new Set([...poke, ...('Ahri Anivia Aphelios Aurora Azir Brand Janna Karthus ' +
  'MissFortune Morgana Orianna Senna Seraphine Sivir Syndra Taliyah Tristana Twitch Zeri Zyra').split(' ')]);

// Reuse reliable Draft Advisor openers where the opener itself locks down a target.
// Follow-up requires dependable lockdown once an ally has started the fight.
const ccOpenerExceptions = new Set(['Kled', 'Nocturne']);
const additionalCcOpeners = new Set(['Bard', 'Lissandra', 'Malzahar', 'Mordekaiser', 'Skarner', 'Warwick']);
const reliableCcFollowUp = new Set(('Ahri Alistar Annie Braum Camille Chogath Galio Gragas Ivern Jax ' +
  'Kennen Lulu Lux Maokai Morgana Nami Neeko Orianna Pantheon Poppy Rammus Renekton Ryze ' +
  'Seraphine Sett Shen Sona TahmKench Thresh Udyr Vayne Veigar Yasuo Zyra').split(' '));

function isCrowdControlHeavy(profiles) {
  let groupSources = 0;
  let openers = 0;
  let reliableSources = 0;
  for (const { id, traits } of profiles) {
    const reliableOpeners = ccOpenerExceptions.has(id) ? []
      : draftOpeners(traits).filter(({ reliability }) => reliability === 'reliable');
    const canOpen = reliableOpeners.length > 0 || additionalCcOpeners.has(id);
    if (reliableOpeners.some(({ scope }) => scope === 'group')) groupSources++;
    if (canOpen) openers++;
    if (canOpen || reliableCcFollowUp.has(id)) reliableSources++;
  }
  return groupSources >= 2 || (openers >= 1 && reliableSources >= 3);
}

export function enemyCompositionTraits(match) {
  const roles = match.enemyChampionsByRole ?? {};
  const resolve = name => championIds.get(championKey(name));
  const savedRoster = (match.enemyChampions ?? []).filter(Boolean);
  const names = savedRoster.length === 5 ? savedRoster
    : [...savedRoster, ...Object.values(roles).flat(), match.opponentAdc, match.opposingSupport];
  const roster = [...new Set(names.filter(Boolean).map(resolve))];
  const roleNames = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const ordered = roleNames.map(role => {
    const names = [roles[role]].flat().filter(Boolean);
    if (names.length === 1) return resolve(names[0]);
    if (names.length > 1) return undefined;
    if (role === 'BOTTOM' && match.opponentAdc) return resolve(match.opponentAdc);
    if (role === 'UTILITY' && match.opposingSupport) return resolve(match.opposingSupport);
  });
  // With missing roles, put each champion in an equally weighted slot.
  const hasRoles = ordered.every(id => roster.includes(id)) && new Set(ordered).size === 5;
  return compositionTraits(hasRoles ? ordered : roster, hasRoles);
}

export function allyCompositionTraits(match) {
  // Saved ally lists omit the player. Deduplicate if a list already includes Senna.
  const roster = [...new Set([...(match.allyChampions ?? []), match.champion || 'Senna']
    .filter(Boolean).map(name => championIds.get(championKey(name))))];
  return compositionTraits(roster, false);
}

function compositionTraits(roster, weightByRole) {
  if (roster.length !== 5 || roster.includes(undefined)) return [];
  const profiles = roster.map(id => ({ id, traits: draftTraitsForChampion({ id }) }));
  const count = test => profiles.filter(test).length;
  const frontline = count(({ traits }) => traits.includes('frontline'));
  const tankCount = count(({ id }) => tanks.has(id));
  const physical = draftDamageEstimate(profiles, weightByRole);
  const protection = ['allyHealing', 'allyShielding', 'selfHealing']
    .flatMap(trait => draftProtection(profiles, trait));
  // Personal shields help a champion stay alive but cannot supply the strong
  // sustain needed to qualify the team on their own.
  const reliableSustain = new Set([...protection, ...draftProtection(profiles, 'selfShielding')]
    .filter(({ tier }) => tier !== 'situational').map(({ id }) => id));
  const strongSustain = new Set(protection.filter(({ tier }) => tier === 'strong').map(({ id }) => id));

  const qualifies = [
    tankCount >= 2 || frontline >= 3,
    count(({ id }) => assassins.has(championKey(id))) >= 2,
    count(({ traits }) => traits.includes('burst')) >= 3,
    count(({ id }) => poke.has(id)) >= 2,
    count(({ traits }) => traits.includes('directEngage') || traits.includes('reliableGroupEngage')
      || draftOpeners(traits).some(({ reliability }) => reliability === 'reliable')) >= 2,
    isCrowdControlHeavy(profiles),
    physical !== null && physical >= 65,
    physical !== null && physical <= 35,
    strongSustain.size >= 2 || (strongSustain.size >= 1 && reliableSustain.size >= 3),
    count(({ id }) => longRange.has(id)) >= 3,
  ];
  return compositionTypes.filter((_, index) => qualifies[index]);
}
