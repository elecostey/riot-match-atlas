// Stores what each champion brings to a fight, such as engage, damage, and healing.
// Uses both teams? picks to recommend a build, purchase order, boots, and runes.
// Contains the build rules for the main and Beta Draft Advisors.
import { isCompletedItem, supportQuestUpgrades } from '../../shared/league-items.js';

// Broad Data Dragon tags support initial estimates. Overrides describe how
// specific kits actually contribute to a team composition.
const draftClassTraits = {
  Tank: ['frontline', 'engage', 'cc'],
  Fighter: ['physical', 'sustained', 'frontline'],
  Assassin: ['physical', 'burst', 'dive'],
  Mage: ['magic', 'burst'],
  Marksman: ['physical', 'sustained'],
  Support: [],
};
const draftChampionTraits = {
  Aatrox: ['physical', 'frontline', 'sustained', 'cc', 'selfHealing'],
  Ahri: ['magic', 'burst', 'dive', 'engage', 'cc', 'selfHealing', 'pickEngage', 'cleanseThreat:Charm'],
  Akali: ['magic', 'burst', 'dive', 'conditionalDive'],
  Akshan: ['physical', 'burst', 'sustained', 'dive'],
  Alistar: ['magic', 'frontline', 'engage', 'cc', 'peel', 'counterEngage', 'selfHealing', 'allyHealing', 'conditionalGroupEngage'],
  Ambessa: ['physical', 'sustained', 'dive', 'engage', 'cc', 'selfShielding', 'pickEngage'],
  Amumu: ['magic', 'frontline', 'engage', 'cc', 'reliableGroupEngage', 'opener:group:reliable:Q into R:Needs a clear Q target or Flash range'],
  Anivia: ['magic', 'sustained', 'cc', 'peel', 'counterEngage'],
  Annie: ['magic', 'burst', 'engage', 'cc', 'selfShielding', 'allyShielding', 'conditionalGroupEngage', 'cleanseThreat:Pyromania stun'],
  Aphelios: ['physical', 'sustained', 'peel', 'cc', 'selfHealing', 'selfShielding'],
  Ashe: ['physical', 'sustained', 'engage', 'peel', 'cc', 'pickEngage', 'cleanseThreat:Enchanted Crystal Arrow', 'spellShieldThreat:Enchanted Crystal Arrow', 'opener:pick:reliable:Enchanted Crystal Arrow:Needs a clear line to the target', 'laneCatch'],
  AurelionSol: ['magic', 'sustained', 'cc', 'counterEngage'],
  Aurora: ['magic', 'burst', 'sustained', 'cc'],
  Azir: ['magic', 'sustained', 'peel', 'cc', 'counterEngage', 'selfShielding'],
  Bard: ['magic', 'engage', 'peel', 'cc', 'counterEngage', 'selfHealing', 'allyHealing', 'pickEngage'],
  Belveth: ['physical', 'sustained', 'dive', 'cc', 'selfHealing'],
  Blitzcrank: ['magic', 'frontline', 'engage', 'cc', 'peel', 'selfShielding', 'pickEngage', 'spellShieldThreat:Rocket Grab', 'opener:pick:reliable:Rocket Grab:Needs a clear hook angle', 'laneCatch'],
  Brand: ['magic', 'sustained', 'cc'],
  Braum: ['magic', 'frontline', 'peel', 'cc'],
  Briar: ['physical', 'sustained', 'dive', 'engage', 'cc', 'selfHealing', 'conditionalDive', 'pickEngage'],
  Caitlyn: ['physical', 'sustained', 'peel', 'cc'],
  Camille: ['physical', 'burst', 'dive', 'engage', 'cc', 'selfHealing', 'selfShielding', 'directEngage', 'targetedDive'],
  Cassiopeia: ['magic', 'sustained', 'peel', 'cc', 'counterEngage', 'selfHealing'],
  Chogath: ['magic', 'frontline', 'cc', 'peel', 'selfHealing'],
  Corki: ['physical', 'burst', 'sustained'],
  Darius: ['physical', 'sustained', 'frontline', 'cc', 'selfHealing'],
  Diana: ['magic', 'burst', 'dive', 'engage', 'cc', 'selfShielding', 'groupDive', 'opener:group:reliable:Lunar Rush into Moonfall:Needs a dash target near the group'],
  Draven: ['physical', 'burst', 'sustained'],
  DrMundo: ['physical', 'magic', 'sustained', 'frontline', 'selfHealing'],
  Ekko: ['magic', 'burst', 'dive', 'cc', 'selfHealing', 'selfShielding'],
  Elise: ['magic', 'burst', 'dive', 'cc', 'selfHealing', 'cleanseThreat:Cocoon'],
  Evelynn: ['magic', 'burst', 'dive', 'cc'],
  Ezreal: ['physical', 'magic', 'sustained'],
  Fiddlesticks: ['magic', 'burst', 'engage', 'dive', 'cc', 'counterEngage', 'selfHealing', 'conditionalGroupEngage', 'groupCleanse'],
  Fiora: ['physical', 'sustained', 'dive', 'selfHealing', 'allyHealing'],
  Fizz: ['magic', 'burst', 'dive', 'cc'],
  Galio: ['magic', 'frontline', 'dive', 'engage', 'cc', 'peel', 'counterEngage', 'selfShielding', 'allyShielding', 'conditionalGroupEngage', 'opener:group:conditional:Justice Punch into Shield of Durand:Needs a close approach', 'opener:group:followup:Hero\u2019s Entrance:Needs an ally in position'],
  Gangplank: ['physical', 'burst', 'cc', 'counterEngage', 'selfHealing'],
  Garen: ['physical', 'burst', 'frontline', 'selfHealing', 'selfShielding'],
  Gnar: ['physical', 'frontline', 'sustained', 'engage', 'cc', 'counterEngage', 'conditionalGroupEngage', 'opener:group:conditional:GNAR!:Needs Mega Gnar and enemies in reach'],
  Gragas: ['magic', 'burst', 'engage', 'peel', 'cc', 'counterEngage', 'selfHealing', 'conditionalGroupEngage', 'opener:group:conditional:Body Slam or Explosive Cask:Needs a clear approach or a good cask angle'],
  Graves: ['physical', 'burst', 'sustained'],
  Gwen: ['magic', 'sustained', 'dive', 'selfHealing'],
  Hecarim: ['physical', 'frontline', 'dive', 'engage', 'cc', 'selfHealing', 'reliableGroupEngage', 'groupDive', 'opener:group:reliable:Onslaught of Shadows:Needs a line through the group'],
  Heimerdinger: ['magic', 'sustained', 'cc', 'peel', 'counterEngage'],
  Hwei: ['magic', 'burst', 'situationalShield', 'cc', 'peel', 'counterEngage', 'selfShielding', 'allyShielding'],
  Illaoi: ['physical', 'sustained', 'frontline', 'counterEngage', 'selfHealing'],
  Irelia: ['physical', 'sustained', 'dive', 'cc', 'selfHealing'],
  Ivern: ['magic', 'peel', 'cc', 'selfShielding', 'allyShielding'],
  Janna: ['magic', 'peel', 'cc', 'selfHealing', 'selfShielding', 'allyHealing', 'allyShielding'],
  JarvanIV: ['physical', 'frontline', 'dive', 'engage', 'cc', 'selfShielding', 'directEngage', 'groupDive'],
  Jax: ['physical', 'sustained', 'dive', 'cc', 'counterEngage'],
  Jayce: ['physical', 'burst', 'sustained'],
  Jhin: ['physical', 'burst', 'cc'],
  Jinx: ['physical', 'sustained', 'peel', 'cc'],
  Kaisa: ['physical', 'magic', 'sustained', 'dive', 'selfShielding'],
  Kalista: ['physical', 'sustained', 'engage', 'cc', 'conditionalGroupEngage'],
  Karma: ['magic', 'peel', 'selfShielding', 'selfHealing', 'allyShielding'],
  Karthus: ['magic', 'sustained'],
  Kassadin: ['magic', 'burst', 'dive', 'selfShielding'],
  Katarina: ['magic', 'burst', 'dive'],
  Kayle: ['magic', 'sustained', 'peel', 'selfHealing', 'allyHealing'],
  Kayn: ['physical', 'sustained', 'dive', 'cc', 'selfHealing'],
  Kennen: ['magic', 'burst', 'engage', 'dive', 'cc', 'counterEngage', 'reliableGroupEngage', 'groupCleanse'],
  Khazix: ['physical', 'burst', 'dive', 'selfHealing'],
  Kindred: ['physical', 'sustained', 'peel', 'counterEngage', 'allyHealing'],
  Kled: ['physical', 'sustained', 'dive', 'engage', 'cc', 'selfHealing', 'pickEngage', 'opener:group:reliable:Chaaaaaaaarge!:Needs a usable approach and allies in follow-up range'],
  KogMaw: ['physical', 'magic', 'sustained'],
  KSante: ['physical', 'frontline', 'dive', 'engage', 'cc', 'peel', 'selfShielding', 'allyShielding', 'pickEngage'],
  Leblanc: ['magic', 'burst', 'dive', 'cc'],
  LeeSin: ['physical', 'burst', 'dive', 'engage', 'cc', 'peel', 'selfHealing', 'selfShielding', 'allyShielding', 'pickEngage'],
  Leona: ['magic', 'frontline', 'engage', 'cc', 'reliableGroupEngage', 'cleanseThreat:Solar Flare', 'opener:group:reliable:Solar Flare:Needs enemies close together to catch several'],
  Lillia: ['magic', 'sustained', 'engage', 'cc', 'selfHealing', 'conditionalGroupEngage'],
  Lissandra: ['magic', 'burst', 'engage', 'cc', 'counterEngage', 'selfHealing', 'conditionalDive', 'pickEngage', 'cleanseThreat:Frozen Tomb'],
  Locke: ['magic', 'sustained', 'burst', 'dive', 'cc', 'selfHealing'],
  Lucian: ['physical', 'burst', 'sustained'],
  Lulu: ['magic', 'peel', 'cc', 'selfShielding', 'allyShielding'],
  Lux: ['magic', 'burst', 'cc', 'peel', 'selfShielding', 'allyShielding', 'cleanseThreat:Light Binding'],
  Malphite: ['magic', 'burst', 'frontline', 'engage', 'dive', 'cc', 'selfShielding', 'reliableGroupEngage', 'groupDive', 'opener:group:reliable:Unstoppable Force:Needs the group in dash range'],
  Malzahar: ['magic', 'sustained', 'cc', 'peel'],
  Maokai: ['magic', 'frontline', 'engage', 'cc', 'peel', 'counterEngage', 'selfHealing', 'conditionalDive', 'conditionalGroupEngage'],
  MasterYi: ['physical', 'sustained', 'dive', 'selfHealing'],
  Mel: ['magic', 'burst', 'cc', 'peel'],
  Milio: ['magic', 'peel', 'selfHealing', 'allyHealing', 'allyShielding'],
  MissFortune: ['physical', 'burst', 'sustained', 'cc'],
  MonkeyKing: ['physical', 'frontline', 'dive', 'engage', 'cc', 'counterEngage', 'groupDive', 'opener:group:reliable:Nimbus Strike into Cyclone:Needs a target in dash range'],
  Mordekaiser: ['magic', 'sustained', 'frontline', 'cc', 'selfHealing', 'selfShielding'],
  Morgana: ['magic', 'antiCcPeel', 'cc', 'peel', 'counterEngage', 'selfHealing', 'selfShielding', 'allyShielding', 'cleanseThreat:Dark Binding', 'spellShieldThreat:Dark Binding', 'laneCatch'],
  Naafiri: ['physical', 'burst', 'dive', 'engage', 'cc', 'selfShielding', 'directEngage'],
  Nami: ['magic', 'peel', 'cc', 'engage', 'selfHealing', 'allyHealing', 'conditionalGroupEngage'],
  Nasus: ['physical', 'sustained', 'frontline', 'cc', 'selfHealing'],
  Nautilus: ['magic', 'frontline', 'engage', 'cc', 'selfShielding', 'directEngage', 'groupLockdownPath', 'spellShieldThreat:Depth Charge', 'opener:pick:reliable:Depth Charge:Needs the carry in cast range', 'opener:group:conditional:Depth Charge:Needs enemies lined up along its path', 'laneCatch'],
  Neeko: ['magic', 'burst', 'engage', 'cc', 'dive', 'selfShielding', 'conditionalGroupEngage', 'cleanseThreat:Tangle-Barbs'],
  Nidalee: ['magic', 'burst', 'dive', 'selfHealing', 'allyHealing'],
  Nilah: ['physical', 'sustained', 'dive', 'engage', 'cc', 'counterEngage', 'selfHealing', 'allyHealing', 'allyShielding', 'conditionalGroupEngage'],
  Nocturne: ['physical', 'burst', 'dive', 'engage', 'directEngage', 'targetedDive', 'opener:pick:reliable:Paranoia:Needs the target in dash range'],
  Nunu: ['magic', 'frontline', 'engage', 'cc', 'selfHealing', 'pickEngage'],
  Olaf: ['physical', 'sustained', 'dive', 'selfHealing', 'selfShielding'],
  Orianna: ['magic', 'burst', 'cc', 'engage', 'peel', 'counterEngage', 'selfShielding', 'allyShielding', 'conditionalGroupEngage', 'opener:group:followup:Command Shockwave:Needs the ball near the group'],
  Ornn: ['magic', 'frontline', 'engage', 'cc', 'peel', 'counterEngage', 'conditionalGroupEngage', 'opener:group:reliable:Call of the Forge God:Needs room to redirect the ram'],
  Pantheon: ['physical', 'burst', 'dive', 'engage', 'cc', 'conditionalDive', 'pickEngage', 'cleanseThreat:Shield Vault'],
  Poppy: ['physical', 'frontline', 'engage', 'peel', 'cc', 'counterEngage', 'selfShielding', 'pickEngage'],
  Pyke: ['physical', 'burst', 'dive', 'engage', 'cc', 'selfHealing', 'pickEngage'],
  Qiyana: ['physical', 'burst', 'dive', 'engage', 'cc', 'conditionalDive', 'terrainEngage'],
  Quinn: ['physical', 'burst', 'sustained', 'peel', 'cc'],
  Rakan: ['magic', 'engage', 'dive', 'cc', 'peel', 'selfHealing', 'selfShielding', 'allyHealing', 'allyShielding', 'reliableGroupEngage', 'groupDive', 'opener:group:reliable:The Quickness into Grand Entrance:Needs an approach into the group'],
  Rammus: ['magic', 'frontline', 'dive', 'engage', 'cc', 'counterEngage', 'pickEngage', 'cleanseThreat:Frenzying Taunt'],
  RekSai: ['physical', 'frontline', 'dive', 'engage', 'cc', 'selfHealing', 'conditionalGroupEngage'],
  Rell: ['magic', 'frontline', 'engage', 'cc', 'selfShielding', 'groupDive', 'opener:group:reliable:Crash Down into Magnet Storm:Needs the group within jump range'],
  Renata: ['magic', 'cc', 'peel', 'counterEngage', 'selfShielding', 'allyShielding'],
  Renekton: ['physical', 'burst', 'frontline', 'dive', 'cc', 'selfHealing'],
  Rengar: ['physical', 'burst', 'dive', 'selfHealing', 'conditionalDive'],
  Riven: ['physical', 'burst', 'dive', 'engage', 'cc', 'selfShielding', 'pickEngage'],
  Rumble: ['magic', 'burst', 'sustained', 'cc', 'counterEngage', 'selfShielding'],
  Ryze: ['magic', 'sustained', 'cc', 'cleanseThreat:Rune Prison'],
  Samira: ['physical', 'sustained', 'burst', 'dive', 'peel', 'counterEngage'],
  Sejuani: ['magic', 'frontline', 'engage', 'cc', 'peel', 'groupDive', 'reliableGroupEngage', 'cleanseThreat:Glacial Prison', 'opener:pick:reliable:Glacial Prison:Stuns the first champion and can slow others'],
  Senna: ['physical', 'sustained', 'peel', 'cc', 'selfHealing', 'selfShielding', 'allyHealing', 'allyShielding'],
  Seraphine: ['magic', 'peel', 'cc', 'engage', 'selfHealing', 'selfShielding', 'allyHealing', 'allyShielding', 'conditionalGroupEngage', 'groupCleanse'],
  Sett: ['physical', 'frontline', 'engage', 'cc', 'peel', 'counterEngage', 'selfHealing', 'selfShielding', 'conditionalGroupEngage'],
  Shaco: ['physical', 'magic', 'burst', 'dive', 'cc', 'counterEngage'],
  Shen: ['physical', 'magic', 'frontline', 'engage', 'peel', 'cc', 'counterEngage', 'selfShielding', 'allyShielding', 'conditionalGroupEngage'],
  Shyvana: ['physical', 'magic', 'sustained', 'frontline', 'dive'],
  Singed: ['magic', 'sustained', 'frontline', 'engage', 'cc', 'peel', 'counterEngage', 'pickEngage'],
  Sion: ['physical', 'frontline', 'engage', 'peel', 'cc', 'counterEngage', 'selfShielding', 'conditionalGroupEngage'],
  Sivir: ['physical', 'sustained', 'engage', 'selfHealing', 'engageSetup', 'opener:group:followup:On The Hunt:Needs teammates to initiate'],
  Skarner: ['physical', 'magic', 'frontline', 'dive', 'engage', 'cc', 'peel', 'counterEngage', 'selfShielding', 'conditionalGroupEngage', 'cleanseThreat:Ixtal’s Impact stun'],
  Smolder: ['physical', 'magic', 'sustained'],
  Sona: ['magic', 'peel', 'cc', 'selfHealing', 'selfShielding', 'allyHealing', 'allyShielding', 'conditionalGroupEngage', 'groupCleanse', 'opener:group:conditional:Crescendo:Needs enemies lined up within cast range'],
  Soraka: ['magic', 'peel', 'selfHealing', 'allyHealing'],
  Swain: ['magic', 'sustained', 'frontline', 'cc', 'peel', 'counterEngage', 'selfHealing'],
  Sylas: ['magic', 'burst', 'dive', 'engage', 'cc', 'selfHealing', 'pickEngage'],
  Syndra: ['magic', 'burst', 'cc', 'peel', 'counterEngage'],
  TahmKench: ['magic', 'frontline', 'peel', 'cc', 'selfShielding', 'selfHealing', 'allyShielding'],
  Taliyah: ['magic', 'burst', 'sustained', 'cc', 'peel', 'counterEngage'],
  Talon: ['physical', 'burst', 'dive', 'conditionalDive'],
  Taric: ['magic', 'frontline', 'cc', 'peel', 'counterEngage', 'selfHealing', 'allyHealing', 'allyShielding'],
  Teemo: ['magic', 'sustained', 'cc', 'counterEngage'],
  Thresh: ['magic', 'engage', 'peel', 'cc', 'counterEngage', 'selfShielding', 'allyShielding', 'pickEngage', 'spellShieldThreat:Death Sentence'],
  Tristana: ['physical', 'sustained', 'burst', 'dive', 'cc', 'peel'],
  Trundle: ['physical', 'sustained', 'frontline', 'cc', 'peel', 'selfHealing'],
  Tryndamere: ['physical', 'sustained', 'dive', 'selfHealing'],
  TwistedFate: ['magic', 'dive', 'engage', 'cc', 'pickEngage', 'cleanseThreat:Gold Card', 'opener:pick:reliable:Gold Card:Needs attack range or a safe Destiny landing'],
  Twitch: ['physical', 'sustained', 'dive'],
  Udyr: ['physical', 'magic', 'sustained', 'frontline', 'cc', 'selfHealing', 'selfShielding'],
  Urgot: ['physical', 'sustained', 'frontline', 'cc', 'selfShielding'],
  Varus: ['physical', 'magic', 'sustained', 'engage', 'peel', 'cc', 'conditionalGroupEngage', 'cleanseThreat:Chain of Corruption'],
  Vayne: ['physical', 'sustained', 'cc', 'peel'],
  Veigar: ['magic', 'burst', 'cc', 'peel', 'counterEngage', 'cleanseThreat:Event Horizon'],
  Velkoz: ['magic', 'burst', 'sustained', 'cc', 'peel'],
  Vex: ['magic', 'burst', 'dive', 'cc', 'counterEngage', 'selfShielding'],
  Vi: ['physical', 'frontline', 'dive', 'engage', 'cc', 'selfShielding', 'directEngage', 'targetedDive', 'spellShieldThreat:Cease and Desist', 'opener:pick:reliable:Cease and Desist:Needs the carry in cast range', 'laneCatch'],
  Viego: ['physical', 'sustained', 'burst', 'dive', 'cc', 'selfHealing'],
  Viktor: ['magic', 'burst', 'sustained', 'cc', 'peel', 'counterEngage', 'selfShielding'],
  Vladimir: ['magic', 'burst', 'sustained', 'dive', 'selfHealing'],
  Volibear: ['physical', 'magic', 'sustained', 'frontline', 'dive', 'engage', 'cc', 'selfHealing', 'selfShielding', 'pickEngage'],
  Warwick: ['physical', 'sustained', 'magic', 'frontline', 'dive', 'engage', 'cc', 'selfHealing', 'targetedDive', 'conditionalDive', 'pickEngage', 'spellShieldThreat:Infinite Duress', 'laneCatch'],
  Xayah: ['physical', 'sustained', 'peel', 'cc', 'counterEngage'],
  Xerath: ['magic', 'burst', 'cc'],
  XinZhao: ['physical', 'sustained', 'frontline', 'dive', 'engage', 'cc', 'peel', 'selfHealing', 'conditionalGroupEngage'],
  Yasuo: ['physical', 'sustained', 'dive', 'peel', 'selfShielding'],
  Yone: ['physical', 'magic', 'sustained', 'dive', 'engage', 'cc', 'selfShielding', 'reliableGroupEngage', 'groupDive', 'opener:group:reliable:Fate Sealed:Needs enemies lined up'],
  Yorick: ['physical', 'sustained', 'frontline', 'cc', 'selfHealing'],
  Yunara: ['physical', 'sustained'],
  Yuumi: ['magic', 'peel', 'selfHealing', 'selfShielding', 'allyHealing', 'allyShielding'],
  Zaahen: ['physical', 'sustained', 'frontline', 'dive', 'engage', 'cc', 'selfHealing', 'conditionalGroupEngage'],
  Zac: ['magic', 'frontline', 'engage', 'dive', 'cc', 'peel', 'counterEngage', 'selfHealing', 'reliableGroupEngage', 'groupDive', 'opener:group:reliable:Elastic Slingshot:Needs time and space to charge'],
  Zed: ['physical', 'burst', 'dive', 'conditionalDive'],
  Zeri: ['physical', 'sustained'],
  Ziggs: ['magic', 'burst', 'cc', 'peel'],
  Zilean: ['magic', 'peel', 'cc', 'counterEngage'],
  Zoe: ['magic', 'burst', 'cc', 'cleanseThreat:Sleepy Trouble Bubble sleep'],
  Zyra: ['magic', 'sustained', 'cc', 'peel', 'counterEngage'],
};

// Draft estimates use kit impact during fights. They do not use aggregate healing stats.
const draftProtectionTiers = {
  allyHealing: {
    strong: new Set(['Milio', 'Nami', 'Senna', 'Seraphine', 'Sona', 'Soraka', 'Taric', 'Yuumi']),
    situational: new Set(['Fiora', 'Janna', 'Kindred', 'Nilah']),
  },
  allyShielding: {
    strong: new Set(['Ivern', 'Janna', 'Karma', 'Lulu', 'Milio', 'Seraphine', 'Sona', 'Yuumi']),
    situational: new Set(['Galio', 'Hwei', 'KSante', 'LeeSin', 'Morgana', 'Nilah', 'Senna', 'Shen', 'TahmKench']),
  },
  selfHealing: {
    strong: new Set(['Aatrox', 'Briar', 'DrMundo', 'Fiora', 'Gwen', 'Illaoi', 'Kayn',
      'Swain', 'Sylas', 'Vladimir', 'Volibear', 'Warwick', 'Zac']),
    situational: new Set(['Bard', 'Chogath', 'Garen', 'Gragas', 'Karma', 'Kled', 'LeeSin',
      'Lissandra', 'Morgana', 'Pyke', 'RekSai', 'Sett', 'Sivir', 'TahmKench']),
  },
  selfShielding: {
    strong: new Set(['Ekko', 'Mordekaiser', 'Nautilus', 'Poppy', 'Riven', 'Rumble',
      'Sett', 'Sion', 'Skarner', 'TahmKench', 'Udyr', 'Volibear']),
    situational: new Set(['Aphelios', 'Azir', 'Galio', 'Hwei', 'Kaisa', 'Kassadin',
      'Malphite', 'Morgana', 'Naafiri', 'Neeko', 'Senna']),
  },
};

function draftProtection(team, trait) {
  const { strong, situational } = draftProtectionTiers[trait];
  return team.filter(({ id }) => draftChampionTraits[id]?.includes(trait))
    .map(({ id, name }) => ({
      id, name: name ?? id,
      tier: strong.has(id) ? 'strong' : situational.has(id) ? 'situational' : 'moderate',
    }));
}

function hasDependableDraftProtection(sources) {
  return sources.some(({ tier }) => tier === 'strong')
    || new Set(sources.filter(({ tier }) => tier === 'moderate').map(({ id }) => id)).size >= 2;
}

function draftTraitsForChampion({ id, tags }) {
  const traits = draftChampionTraits[id] ?? [...new Set((tags ?? []).flatMap(tag => draftClassTraits[tag] ?? []))];
  return !traits.includes('engage') && traits.some(trait => trait.startsWith('opener:'))
    ? [...traits, 'engage'] : traits;
}

function draftOpeners(traits) {
  return traits.filter(trait => trait.startsWith('opener:')).map(trait => {
    const [, scope, reliability, ability, setup] = trait.split(':');
    return { scope, reliability, ability, setup };
  });
}

function draftTeamTraits(team) {
  const counts = {};
  for (const champion of team) {
    for (const trait of draftTraitsForChampion(champion)) counts[trait] = (counts[trait] ?? 0) + 1;
  }
  return counts;
}

const draftRoles = ['Top', 'Jungle', 'Mid', 'ADC', 'Support'];
const draftArmorStackingTanks = new Set(['KSante', 'Malphite', 'Ornn', 'Rammus']);
const draftRoamingHealers = new Set(['Sylas', 'Swain', 'Volibear']);
const draftPokeAdcs = new Set(['Ashe', 'Caitlyn', 'Ezreal', 'Jhin', 'MissFortune', 'Syndra', 'Varus', 'Ziggs']);
const draftWaveclear = new Set(['Anivia', 'AurelionSol', 'Caitlyn', 'Hwei', 'Jinx', 'Malzahar', 'Orianna', 'Sivir', 'Viktor', 'Xerath', 'Ziggs']);
const draftPokeSupports = new Set(['Brand', 'Hwei', 'Karma', 'Lux', 'Mel', 'Velkoz', 'Xerath', 'Zilean', 'Zyra']);

function draftResolveLane(enemyBot, dangerousBotLane) {
  const names = enemyBot.map(({ id, name }) => name ?? id).join(' and ');
  const adcPoke = draftPokeAdcs.has(enemyBot[0]?.id);
  const supportPoke = draftPokeSupports.has(enemyBot[1]?.id);
  if ((adcPoke && !dangerousBotLane) || supportPoke) {
    return { rune: 8444, pressure: true, reason: 'Take Second Wind. '
      + names + ' can keep poking you and wear out Bone Plating before they go in.' };
  }
  if (dangerousBotLane) {
    return { rune: 8473, pressure: true, reason: 'Take Bone Plating. '
      + names + ' can hit you several times in a single all-in, where Bone Plating helps more than Second Wind.' };
  }
  return { rune: 8429, pressure: false, reason: 'Take Conditioning. You can plan for later fights if you expect a calmer lane against '
    + names + '.' };
}


// Count champions with relevant kit effects, once per CC type. A champion can
// contribute to several types.
const draftCrowdControl = {
  lockdown: new Set([
    'Ahri', 'Amumu', 'Anivia', 'Annie', 'Aphelios', 'Ashe', 'Aurora', 'Bard', 'Blitzcrank',
    'Brand', 'Braum', 'Briar', 'Caitlyn', 'Camille', 'Cassiopeia', 'Chogath', 'Ekko', 'Elise',
    'Evelynn', 'Fiddlesticks', 'Fiora', 'Galio', 'Garen', 'Gnar', 'Hecarim', 'Heimerdinger', 'Hwei',
    'Irelia', 'Ivern', 'Jax', 'Jhin', 'Jinx', 'Karma', 'Kennen',
    'KSante', 'Leblanc', 'Leona', 'Lillia', 'Lissandra', 'Locke', 'Lulu', 'Lux', 'Malzahar', 'Maokai',
    'Mel', 'Morgana', 'Naafiri', 'Nami', 'Nautilus', 'Neeko', 'Nocturne', 'Pantheon', 'Poppy',
    'Pyke', 'Qiyana', 'Rakan', 'Rammus', 'Rell', 'Renata', 'Renekton', 'Rengar', 'Riven',
    'Ryze', 'Sejuani', 'Senna', 'Seraphine', 'Shaco', 'Shen', 'Singed', 'Sion', 'Skarner', 'Sona',
    'Soraka', 'Swain', 'Sylas', 'TahmKench', 'Taliyah', 'Taric', 'Thresh',
    'TwistedFate', 'Udyr', 'Urgot', 'Varus', 'Vayne', 'Veigar', 'Vex', 'Viego', 'Viktor',
    'Volibear', 'Warwick', 'Xayah', 'Xerath', 'Zaahen', 'Zoe', 'Zyra',
  ]),
  displacement: new Set([
    'Aatrox', 'Alistar', 'Ambessa', 'AurelionSol', 'Azir', 'Blitzcrank', 'Braum', 'Camille',
    'Chogath', 'Darius', 'Diana', 'Draven', 'Fizz', 'Galio', 'Gnar', 'Gragas', 'Hecarim', 'Hwei',
    'Ivern', 'Janna', 'JarvanIV', 'Jayce', 'KSante', 'Kalista', 'Kled', 'LeeSin', 'Lulu', 'Malphite', 'Maokai',
    'Milio', 'MonkeyKing', 'Mordekaiser', 'Nami', 'Nautilus', 'Neeko', 'Nilah', 'Nunu', 'Orianna',
    'Ornn', 'Poppy', 'Pyke', 'Qiyana', 'Quinn', 'Rakan', 'Rammus', 'RekSai', 'Rell', 'Riven',
    'Sejuani', 'Sett', 'Shyvana', 'Singed', 'Sion', 'Skarner', 'Swain', 'Sylas', 'Syndra',
    'TahmKench', 'Taliyah', 'Thresh', 'Tristana', 'Trundle', 'Urgot', 'Vayne', 'Velkoz', 'Vi',
    'Viktor', 'XinZhao', 'Yasuo', 'Yone', 'Zaahen', 'Zac', 'Ziggs', 'Zyra',
  ]),
  suppression: new Set(['Malzahar', 'Sett', 'Skarner', 'TahmKench', 'Urgot', 'Warwick']),
  slows: new Set([
    'Anivia', 'Ashe', 'AurelionSol', 'Bard', 'Brand', 'Braum', 'Camille', 'Cassiopeia', 'Chogath',
    'Corki', 'Darius', 'DrMundo', 'Ekko', 'Evelynn', 'Fiddlesticks', 'Fizz', 'Galio',
    'Gangplank', 'Gnar', 'Gragas', 'Graves', 'Gwen', 'Hwei', 'Illaoi', 'Irelia', 'Ivern', 'Janna',
    'JarvanIV', 'Jayce', 'Jhin', 'Jinx', 'Kalista', 'Karthus', 'Kassadin', 'Kayn', 'Kennen',
    'Khazix', 'KogMaw', 'LeeSin', 'Lillia', 'Lissandra', 'Lulu', 'Lux', 'Malphite', 'Maokai',
    'MissFortune', 'Mordekaiser', 'Nami', 'Nasus', 'Nautilus', 'Neeko', 'Nilah', 'Nocturne', 'Nunu',
    'Olaf', 'Orianna', 'Ornn', 'Pyke', 'Qiyana', 'Rammus', 'Renata', 'Rumble', 'Sejuani',
    'Seraphine', 'Sett', 'Shaco', 'Shen', 'Shyvana', 'Singed', 'Sion', 'Skarner', 'Smolder', 'Sona',
    'Soraka', 'Swain', 'Sylas', 'Syndra', 'TahmKench', 'Taliyah', 'Talon', 'Teemo', 'Thresh',
    'Trundle', 'Tryndamere', 'TwistedFate', 'Twitch', 'Udyr', 'Urgot', 'Varus', 'Velkoz', 'Vex',
    'Viego', 'Viktor', 'Vladimir', 'Volibear', 'Xayah', 'Xerath', 'XinZhao', 'Yorick', 'Yuumi',
    'Zac', 'Zed', 'Zeri', 'Ziggs', 'Zilean', 'Zoe', 'Zyra',
  ]),
};

// Cleanseable effects that can start a kill on a carry are more important
// for Mikael's than a raw count of short stuns or incidental roots.
function draftSpellShieldThreat(champion) {
  return draftTraitsForChampion(champion).find(trait => trait.startsWith('spellShieldThreat:'))?.slice('spellShieldThreat:'.length);
}

function draftCleanseThreat(champion) {
  return draftTraitsForChampion(champion).find(trait => trait.startsWith('cleanseThreat:'))?.slice('cleanseThreat:'.length);
}

function draftDamageMix(team) {
  const mix = { physical: 0, magic: 0, mixed: 0, unclassified: 0 };
  for (const champion of team) {
    const traits = draftTeamTraits([champion]);
    const damage = traits.physical ? (traits.magic ? 'mixed' : 'physical')
      : (traits.magic ? 'magic' : 'unclassified');
    mix[damage] += 1;
  }
  return mix;
}

// Approximate physical share for mixed kits. Actual split depends on build and play.
const draftMixedPhysicalShare = {
  Ezreal: 0.75, Jax: 0.6, Kaisa: 0.55, KogMaw: 0.65, Shen: 0.3,
  Shyvana: 0.4, Skarner: 0.8, Smolder: 0.85, Udyr: 0.5, Varus: 0.7,
  Volibear: 0.55, Warwick: 0.4, Yone: 0.7,
};

function draftDamageEstimate(team, weightByRole = true) {
  return estimateDraftDamage(team, team, weightByRole);
}

function estimateDraftDamage(team, included, weightByRole = true) {
  const roleWeights = [1, 1, 1.15, 1.25, 0.4];
  let physical = 0;
  let total = 0;
  for (const [slot, champion] of team.entries()) {
    if (!included.includes(champion)) continue;
    const traits = draftTeamTraits([champion]);
    const weight = weightByRole ? roleWeights[slot] ?? 1 : 1;
    if (!traits.physical && !traits.magic) continue;
    const share = traits.physical ? (traits.magic ? draftMixedPhysicalShare[champion.id] ?? 0.5 : 1) : 0;
    physical += share * weight;
    total += weight;
  }
  return total ? Math.round(100 * physical / total) : null;
}

function completeDraftCrowdControl(id, abilities) {
  const found = new Set(abilities.flatMap(([, , types]) => types));
  const profile = [
    ['slow', 0.25, draftCrowdControl.slows.has(id)],
    ['cc', 1, draftCrowdControl.lockdown.has(id)],
    ['hard', 1.25, draftCrowdControl.displacement.has(id) || draftCrowdControl.suppression.has(id)],
  ];
  return [...abilities, ...profile.filter(([type, , present]) => present && !found.has(type))
    .map(([type, weight]) => ['Profile estimate', weight, [type]])];
}

function draftCrowdControlCounts(team) {
  return Object.fromEntries(Object.entries(draftCrowdControl).map(([type, champions]) =>
    [type, team.filter(({ id }) => champions.has(id)).length]));
}

function draftBootChoices(enemies, attackBuild, defensiveHealer, hybridRunePage) {
  const { physical, magic } = draftDamageMix(enemies);
  const { lockdown, displacement, suppression, slows } = draftCrowdControlCounts(enemies);
  const defaults = attackBuild ? [3006, 3158] : [3158, 3006];
  const physicalShare = draftDamageEstimate(enemies);
  const magicAndLockdown = physicalShare !== null
    && ((physicalShare <= 40 && lockdown >= 2) || (physicalShare <= 60 && lockdown >= 4));
  const enoughMagicAndStuns = physicalShare !== null && physicalShare <= 50
    && lockdown >= 2 && lockdown === displacement + suppression;
  if (defensiveHealer && ((magicAndLockdown && lockdown > displacement + suppression) || enoughMagicAndStuns)) {
    return { ids: [3111, 3009, ...defaults, 3047], reason: 'Take Mercury\u2019s Treads for the magic damage and to shorten the lockdown their team can chain together.' };
  }
  if (physical > magic && physical >= 3) {
    return { ids: [3047, 3009, ...defaults], reason: 'Take Plated Steelcaps for armor against this physical-heavy team.' };
  }
  if (hybridRunePage && slows < 3) {
    return { ids: [3158, 3009, 3047], reason: 'Take Ionian Boots of Lucidity for more frequent Q casts. Their summoner spell haste stacks with Cosmic Insight.' };
  }
  if (slows >= 3 || displacement + suppression >= 2) {
    const displacementLabels = { Hecarim: 'knockback', Rakan: 'knock-up', Yone: 'knock-up' };
    const hardCc = enemies.flatMap(({ id, name = id }) => [
      ...(draftCrowdControl.displacement.has(id) ? [name + ' (' + (displacementLabels[id] ?? 'displacement') + ')'] : []),
      ...(draftCrowdControl.suppression.has(id) ? [name + ' (suppression)'] : []),
    ]);
    const reason = displacement + suppression >= 2
      ? 'Take Boots of Swiftness to help dodge the engage. '
        + (displacement + suppression > lockdown ? 'Most of their hard CC is unaffected by tenacity, including '
          : 'Tenacity won’t shorten ')
        + new Intl.ListFormat('en').format(hardCc) + '.'
      : 'Take Boots of Swiftness to keep your distance and move more freely through repeated slows.';
    return { ids: [3009, ...defaults, 3047], reason };
  }
  if (lockdown >= 3 || (magic > physical && (lockdown >= 2 || (!defensiveHealer && magic >= 3)))) {
    return { ids: [3009, ...defaults, 3047], reason: 'Take Boots of Swiftness for more room to dodge spells and keep your distance.' };
  }
  return { ids: [...defaults, 3009, 3047], reason: defensiveHealer
    ? 'Take Ionian Boots of Lucidity for more frequent heals and shields when you have room to position safely.'
    : 'Stick with your usual boots for this build.' };
}

const draftGroupDamage = new Set([
  'Anivia', 'AurelionSol', 'Brand', 'Fiddlesticks', 'Kennen', 'MissFortune',
  'Orianna', 'Rumble', 'Seraphine', 'Swain', 'Twitch', 'Viktor', 'Ziggs', 'Zyra',
]);
const draftGroupFollowUp = new Set(['Aphelios', 'Lillia', 'Renata']);
const draftBacklineCarries = new Set([
  'Aphelios', 'Ashe', 'Caitlyn', 'Jhin', 'Jinx', 'KogMaw', 'Sivir', 'Smolder', 'Varus',
]);
const draftFocusedPhysicalCarries = new Set([
  'Ashe', 'Caitlyn', 'Draven', 'Jhin', 'Jinx', 'Kalista', 'Lucian', 'Tristana', 'Vayne',
]);
const draftAreaDamageCarries = new Set(['Samira', 'Sivir', 'Smolder', 'Xayah', 'Zeri']);
const draftCritThreats = new Set([
  'Aphelios', 'Caitlyn', 'Draven', 'Jhin', 'Jinx', 'MissFortune', 'Samira', 'Sivir', 'Smolder', 'Tristana', 'Xayah', 'Yasuo', 'Yunara', 'Yone', 'Zeri',
]);
const draftMagicAssassins = new Set(['Akali', 'Ekko', 'Evelynn', 'Fizz', 'Kassadin', 'Katarina', 'Leblanc', 'Locke']);

function draftRecommendationMode(picks) {
  if (picks.length !== draftRoles.length * 2) return 'hidden';
  if (new Set(picks.filter(Boolean)).size === picks.length) return 'complete';
  return picks.slice(-2).every(Boolean) ? 'provisional' : 'hidden';
}

function recommendSennaDraft(allies, enemies, items, showFallback = false, { alliedAntiHeal = false } = {}) {
  const ally = draftTeamTraits(allies);
  const enemy = draftTeamTraits(enemies);
  const adcSlot = draftRoles.indexOf('ADC');
  const alliedAdc = allies[adcSlot];
  const enemyBotPicks = enemies.slice(adcSlot);
  const enemyBot = draftTeamTraits(enemyBotPicks);
  const dangerousBotLane = Boolean((enemyBot.engage && enemyBot.cc) || enemyBot.dive);
  const resolveLane = draftResolveLane(enemyBotPicks, dangerousBotLane);
  const lanePoke = Boolean(alliedAdc && draftPokeAdcs.has(alliedAdc.id) && !dangerousBotLane
    && !hasDependableDraftProtection(draftProtection(enemies.slice(adcSlot), 'allyHealing')));
  const threat = (enemy.dive ?? 0) >= 2
    || ((enemy.dive ?? 0) >= 1 && (enemy.burst ?? 0) >= 2)
    || (enemy.cc ?? 0) >= 3;
  const protectedLane = (ally.peel ?? 0) >= 1 || (ally.frontline ?? 0) >= 2;
  const otherAllies = allies.filter(({ id }) => id !== 'Senna');
  const sustainedAllies = draftTeamTraits(otherAllies).sustained ?? 0;
  const botSideSustainedAllies = draftTeamTraits(otherAllies.slice(1)).sustained ?? 0;
  const reliantOnTopDamage = sustainedAllies >= 2 && botSideSustainedAllies < 2;
  const enemyHasFrontline = (enemy.frontline ?? 0) >= 2
    || enemies.some(({ id }) => draftArmorStackingTanks.has(id));
  const alliedFrontline = ally.frontline ?? 0;
  const alliedPeel = ally.peel ?? 0;
  const openingBurstThreat = (enemy.burst ?? 0) >= 2 && (enemy.dive ?? 0) >= 2;
  const canSurviveOpening = alliedFrontline >= 2 || alliedPeel >= 2
    || (alliedFrontline >= 1 && !openingBurstThreat);
  const sustainedDivers = enemies.filter(champion => {
    const traits = draftTraitsForChampion(champion);
    return traits.includes('dive') && traits.includes('sustained');
  });
  const canAttackSustainedDivers = alliedFrontline >= 1 && sustainedDivers.length >= 2;
  const sustainedFightTargets = enemies.filter(champion =>
    draftTraitsForChampion(champion).includes('frontline') || sustainedDivers.includes(champion));
  const hasSustainedFightTargets = enemyHasFrontline || (alliedFrontline >= 1 && sustainedFightTargets.length >= 2);
  const hasTeamfightAttackWindow = hasSustainedFightTargets && canSurviveOpening;
  const missingBotSustainedDamage = Boolean(alliedAdc && !draftTraitsForChampion(alliedAdc).includes('sustained')
    && sustainedAllies <= 2 && enemyHasFrontline);
  const needsDamage = sustainedAllies <= 1 || reliantOnTopDamage || missingBotSustainedDamage;
  const favorsDamage = needsDamage || enemyHasFrontline;
  const allyProtection = [...draftProtection(otherAllies, 'allyHealing'), ...draftProtection(otherAllies, 'allyShielding')];
  const hasSustain = hasDependableDraftProtection(allyProtection);
  const selfHealers = draftProtection(enemies, 'selfHealing');
  const enemyAllyHealers = draftProtection(enemies, 'allyHealing');
  const healingSources = [...selfHealers, ...enemyAllyHealers];
  const healers = [...new Set(healingSources.filter(({ tier }) => tier !== 'situational').map(({ name }) => name))];
  const strongEnemyHealers = healingSources.filter(({ tier }) => tier === 'strong');
  const exceptionalAllyHealing = enemyAllyHealers.some(({ id }) => id === 'Soraka');
  const needsAntiHeal = !alliedAntiHeal && strongEnemyHealers.length > 0
    && (exceptionalAllyHealing || healers.length >= 2);
  const enemyShieldSources = [...draftProtection(enemies, 'selfShielding'), ...draftProtection(enemies, 'allyShielding')];
  const shielders = new Set(enemyShieldSources.filter(({ tier }) => tier !== 'situational').map(({ name }) => name));
  const needsAntiShield = enemyShieldSources.some(({ tier }) => tier === 'strong') || shielders.size >= 2;
  const strongBotShielding = ['selfShielding', 'allyShielding'].some(trait =>
    draftProtection(enemyBotPicks, trait).some(({ tier }) => tier === 'strong'));
  const enemyProfiles = new Map(enemies.map(champion => [champion, draftTraitsForChampion(champion)]));
  const hasEngageTrait = (champion, trait) => enemyProfiles.get(champion)?.includes(trait);
  const enemyOpeners = new Map(enemies.map(champion => [champion, draftOpeners(enemyProfiles.get(champion))]));
  const groupOpener = (champion, reliability) => enemyOpeners.get(champion).some(opener =>
    opener.scope === 'group' && opener.reliability !== 'followup'
    && (!reliability || opener.reliability === reliability));
  const targetedDiver = enemies.find(champion => hasEngageTrait(champion, 'targetedDive'));
  const groupDiver = enemies.find(champion => hasEngageTrait(champion, 'groupDive')
    && (!enemyOpeners.get(champion).length || groupOpener(champion)));
  const coordinatedDive = Boolean(targetedDiver && groupDiver);
  const directCarryThreats = enemies.filter(champion => hasEngageTrait(champion, 'directEngage'));
  const forcedGroupEngagers = enemies.filter(champion => enemyOpeners.get(champion).length
    ? groupOpener(champion, 'reliable') : hasEngageTrait(champion, 'reliableGroupEngage'));
  const groupEngagers = enemies.filter(champion => enemyOpeners.get(champion).length
    ? groupOpener(champion) : hasEngageTrait(champion, 'reliableGroupEngage')
    || (hasEngageTrait(champion, 'groupDive') && !directCarryThreats.includes(champion))
    || hasEngageTrait(champion, 'conditionalGroupEngage'));
  const supportedCarryThreats = enemies.filter(champion => hasEngageTrait(champion, 'conditionalDive')
    && enemies.some(opener => opener !== champion && hasEngageTrait(opener, 'engage')));
  const backlineAttackers = enemies.filter(champion => hasEngageTrait(champion, 'dive'));
  const burstBacklineAttackers = backlineAttackers.filter(champion => hasEngageTrait(champion, 'burst'));
  const defenseTriggers = {
    directEngage: directCarryThreats.length > 0,
    burstBacklineAccess: backlineAttackers.length >= 2 && burstBacklineAttackers.length > 0,
  };
  const needsDefense = Object.values(defenseTriggers).some(Boolean);
  const isAvailable = id => items[id]?.gold?.purchasable && isCompletedItem(id, items)
    && !items[id].requiredChampion && !items[id].requiredAlly;
  const alliedWaveclear = allies.some(({ id }) => draftWaveclear.has(id));
  const groupDamage = enemies.filter(({ id }) => draftGroupDamage.has(id));
  const carryThirdItem = needsAntiHeal ? (isAvailable(6609) ? 6609 : null)
    : groupDamage.length && isAvailable(3190) ? 3190
    : !alliedWaveclear && isAvailable(3087) ? 3087 : null;
  const carryProtectionDraft = Boolean(targetedDiver && !groupDiver && carryThirdItem
    && (!hasEngageTrait(targetedDiver, 'conditionalDive') || supportedCarryThreats.includes(targetedDiver))
    && (ally.physical ?? 0) >= 2
    && [3109, 3071].every(isAvailable));
  const prioritizeDamageAndShieldReduction = needsDamage && needsAntiShield && isAvailable(6695);
  const damageBuild = protectedLane && (hasSustain || prioritizeDamageAndShieldReduction) ? 'AD' : 'Hybrid Healer';
  const standardBuild = needsDefense
    ? (needsDamage && hasSustain ? 'Defensive AD' : 'Defensive Healer')
    : (favorsDamage ? damageBuild : 'Healer');
  const enemySiege = draftPokeAdcs.has(enemyBotPicks[0]?.id) && draftPokeSupports.has(enemyBotPicks[1]?.id);
  const prioritizeDefensiveDamage = standardBuild === 'Hybrid Healer'
    && (missingBotSustainedDamage || reliantOnTopDamage)
    && hasTeamfightAttackWindow;
  const standardFallback = needsDefense ? (favorsDamage ? damageBuild : 'Healer')
    : standardBuild === 'AD' && prioritizeDamageAndShieldReduction && !hasSustain ? 'Hybrid Healer'
    : threat && standardBuild === 'AD' ? 'Defensive AD'
    : (standardBuild === 'Healer' ? 'Hybrid Healer' : 'Healer');
  const prioritizeBotCounters = standardBuild === 'Defensive Healer' && strongBotShielding
    && needsAntiHeal && isAvailable(6695) && isAvailable(6609)
    && !enemySiege && !coordinatedDive && !enemyHasFrontline;
  const damageRecommendation = prioritizeBotCounters ? 'Hybrid Healer'
    : carryProtectionDraft || prioritizeDefensiveDamage ? 'Defensive AD' : standardBuild;
  const botCatchThreat = dangerousBotLane && enemyBotPicks.some(champion => hasEngageTrait(champion, 'laneCatch'));
  const physicalDamageShare = draftDamageEstimate(allies);
  const frontlineHybrid = (enemy.frontline ?? 0) >= 2 && physicalDamageShare !== null
    && physicalDamageShare >= 50 && isAvailable(6617) && isAvailable(3071);
  const loneDirectThreatAgainstFrontline = frontlineHybrid && enemy.frontline >= 3
    && directCarryThreats.length === 1 && !defenseTriggers.burstBacklineAccess;
  const mixedBurstAgainstFrontline = frontlineHybrid && backlineAttackers.length === 2
    && burstBacklineAttackers.length === 1
    && !directCarryThreats.some(champion => champion !== burstBacklineAttackers[0]);
  const recommended = needsDefense && !loneDirectThreatAgainstFrontline && !mixedBurstAgainstFrontline
    ? 'Defensive Healer' : frontlineHybrid ? 'Hybrid Healer' : 'Healer';
  const fallback = frontlineHybrid ? (recommended === 'Defensive Healer' ? 'Hybrid Healer' : needsDefense ? 'Defensive Healer' : 'Healer')
    : damageRecommendation !== recommended ? damageRecommendation
    : standardFallback !== recommended ? standardFallback : 'Hybrid Healer';
  const build = showFallback ? fallback : recommended;
  const carryProtection = carryProtectionDraft && build === 'Defensive AD';
  const defensive = build === 'Defensive AD' || build === 'Defensive Healer';
  const attackBuild = build === 'AD' || build === 'Defensive AD';

  const canTrade = !threat && !dangerousBotLane && !enemySiege;
  const enemyDiverNames = enemies.filter(({ id }) => draftChampionTraits[id]?.includes('dive'))
    .map(({ id, name }) => name ?? id);
  const groupOpeners = enemies.filter(champion =>
    (groupEngagers.includes(champion) && (groupEngagers.length >= 2 || (enemyOpeners.get(champion).length
      ? groupOpener(champion, 'reliable') : !hasEngageTrait(champion, 'conditionalGroupEngage'))))
    || hasEngageTrait(champion, 'groupCleanse')
    || (hasEngageTrait(champion, 'terrainEngage') && supportedCarryThreats.includes(champion)));
  const groupFollowUp = enemies.filter(champion => !groupOpeners.includes(champion)
    && (draftTraitsForChampion(champion).includes('burst') || groupDamage.includes(champion)));
  const hasGroupBurstFollowUp = groupOpeners.length > 0 && groupFollowUp.length > 0;
  const thinFrontlineAgainstGroupBurst = alliedFrontline < 2 && groupFollowUp.length >= 2;
  const prioritizeUltShield = hasGroupBurstFollowUp && (!hasTeamfightAttackWindow || thinFrontlineAgainstGroupBurst);
  const defensiveHealer = build === 'Defensive Healer';
  const teamfightOpeners = [];
  const championNames = picks => picks.map(({ name, id }) => name ?? id).join(' and ');
  if (directCarryThreats.length) {
    teamfightOpeners.push(championNames(directCarryThreats) + ' can get to you or lock down your ADC even with a frontline in the way');
  } else if (targetedDiver && !hasEngageTrait(targetedDiver, 'conditionalDive')) {
    teamfightOpeners.push((targetedDiver.name ?? targetedDiver.id) + ' can dive one carry');
  }
  if (groupEngagers.length) {
    const names = groupEngagers.map(champion => champion.id === 'Gnar' ? 'Mega Gnar' : champion.name ?? champion.id);
    teamfightOpeners.push(new Intl.ListFormat('en').format(names) + ' can catch several allies at once');
  }
  const followUpDivers = supportedCarryThreats.filter(champion => !hasEngageTrait(champion, 'terrainEngage'));
  if (followUpDivers.length) {
    teamfightOpeners.push(championNames(followUpDivers) + ' can threaten your backline once a teammate starts the fight');
  }
  if (enemies.some(champion => hasEngageTrait(champion, 'terrainEngage'))) {
    teamfightOpeners.push('Qiyana can catch several allies with R near walls, in river, or in brush');
  }
  const pickAbility = champion => enemyOpeners.get(champion)
    .find(opener => opener.scope === 'pick' && opener.reliability === 'reliable')?.ability ?? draftCleanseThreat(champion);
  const pickThreats = enemies.filter(champion => pickAbility(champion)
    && champion !== targetedDiver && champion !== groupDiver);
  if (pickThreats.length) {
    const spells = pickThreats.map(champion => (champion.name ?? champion.id) + ' (' + pickAbility(champion) + ')');
    teamfightOpeners.push('Watch for a pick from ' + spells.join(', '));
  } else if (!teamfightOpeners.length) {
    const initiators = enemies.filter(champion => hasEngageTrait(champion, 'pickEngage')
      || hasEngageTrait(champion, 'engageSetup'));
    if (initiators.length) {
      teamfightOpeners.push(initiators.map(({ id, name }) => name ?? id).join(' and ') + ' can start the fight');
    }
  }
  const frontlineNames = championNames(otherAllies.filter(champion =>
    draftTraitsForChampion(champion).includes('frontline')));
  const openingProtection = alliedFrontline >= 2 && frontlineNames
    ? 'Your frontline with ' + frontlineNames + ' can absorb the opening engage.'
    : alliedPeel >= 2
      ? 'Your team has enough peel to give you room after the opening engage.'
      : frontlineNames
        ? frontlineNames + ' can hold space for you through the opening engage.'
        : 'Your team can give you room after the opening engage.';
  const openingEngagers = enemies.filter(champion => directCarryThreats.includes(champion)
    || groupOpeners.includes(champion) || hasEngageTrait(champion, 'engage'));
  const openingThreats = championNames(openingEngagers) || enemyDiverNames.join(' and ');
  const burstFollowUp = enemies.filter(champion => {
    const traits = draftTraitsForChampion(champion);
    return !openingEngagers.includes(champion)
      && (groupDamage.includes(champion) || (traits.includes('dive') && traits.includes('burst')));
  });
  const hasKennenEngage = openingEngagers.some(({ id }) => id === 'Kennen');
  const hasSonaFollowUp = enemyBotPicks.some(({ id }) => id === 'Sona');
  const shieldPlan = (hasKennenEngage
    ? 'Save R for the opening engage from ' + openingThreats + '. Kennen can catch your carries with R from a flank.'
    : 'Save R when ' + championNames(groupOpeners) + ' can catch several allies and their team can follow up.')
    + (openingEngagers.length && burstFollowUp.length
      ? ' ' + championNames(burstFollowUp) + ' can follow up with damage.' : '')
    + (hasSonaFollowUp ? ' Sona’s R can extend the lockdown.' : '')
    + (thinFrontlineAgainstGroupBurst
      ? (frontlineNames ? ' With only ' + frontlineNames + ' up front, ' : ' With a thin frontline, ')
        + 'stepping up for repeated Qs can expose you and your carries to the follow-up.'
      : !hasSustainedFightTargets
      ? (canSurviveOpening && frontlineNames ? ' ' + frontlineNames + ' can hold space for you. ' : ' ')
        + ((enemy.frontline ?? 0) === 0
          ? 'The enemy has no dedicated frontline to keep hitting between Q casts.'
          : 'The enemy frontline gives you few targets that stay in range between Q casts.')
      : ' Shield your carries through the opening so they have time to recover.');
  const fightPlan = attackBuild
    ? (hasTeamfightAttackWindow ? 'Keep hitting their frontline while your team holds space for you.'
      : 'Take short trades from range and wait for their engage before committing.')
    : prioritizeUltShield
      ? shieldPlan
    : hasTeamfightAttackWindow
      ? 'Play for repeated Q heals. ' + openingProtection + ' Hit '
        + (championNames(sustainedFightTargets) || 'their frontline') + ' between casts.'
      : directCarryThreats.length && !hasGroupBurstFollowUp
        ? 'Play for Q heals from behind your team. The main dive threat from '
          + championNames(directCarryThreats) + ' is onto one carry.'
        : 'Play for repeated Q heals from behind your team. Look for safe angles to heal as the fight develops.';
  const reasons = [fightPlan, ...(teamfightOpeners.length ? [teamfightOpeners.join('. ') + '.'] : [])];
  if (defensiveHealer && !defenseTriggers.directEngage && defenseTriggers.burstBacklineAccess) {
    reasons.push(championNames(backlineAttackers) + ' can reach your backline. Build defense for burst from '
      + championNames(burstBacklineAttackers) + '.');
  }
  if (frontlineHybrid && build === 'Hybrid Healer') {
    reasons.unshift(`Your team deals an estimated ${physicalDamageShare}% physical damage. Build Black Cleaver to help them wear down the enemy frontline.`);
  }

  const magicThreat = (enemy.magic ?? 0) > (enemy.physical ?? 0);
  const armorItem = [3109, 3190];
  const groupThreats = enemies.filter(champion => draftGroupDamage.has(champion.id)
    || hasEngageTrait(champion, 'groupDive') || groupEngagers.includes(champion) || draftGroupFollowUp.has(champion.id));
  const physicalShare = draftDamageEstimate(enemies);
  const physicalHeavy = physicalShare >= 65;
  const physicalCarryDivers = directCarryThreats.filter(champion =>
    draftTraitsForChampion(champion).includes('physical'));
  const physicalEngageThreats = enemies.filter(champion => {
    const traits = draftTraitsForChampion(champion);
    return traits.includes('physical') && (directCarryThreats.includes(champion)
      || traits.includes('engage') || supportedCarryThreats.includes(champion));
  });
  const enemyAdc = enemyBotPicks[0];
  const critThreats = enemies.filter(({ id }) => draftCritThreats.has(id));
  const armorAgainstCritDive = defensiveHealer && physicalShare >= 60
    && (physicalCarryDivers.length > 0 || physicalEngageThreats.length >= 2) && critThreats.length > 0;
  const situationalRanduin = defensiveHealer && physicalHeavy && physicalCarryDivers.length >= 2
    && enemyAdc?.id === 'Corki' && isAvailable(3143);
  const singleCarryDive = directCarryThreats.length > 0
    && groupThreats.every(champion => directCarryThreats.includes(champion) && !draftGroupDamage.has(champion.id));
  const groupDamageFollowUp = enemies.filter(({ id }) => draftGroupDamage.has(id)
    || draftGroupFollowUp.has(id) || (id === enemyAdc?.id && draftAreaDamageCarries.has(id)));
  const protectNearbyCarry = defensiveHealer && physicalHeavy && isAvailable(3109)
    && draftBacklineCarries.has(alliedAdc?.id) && groupDamageFollowUp.length === 0
    && (physicalCarryDivers.length > 0 || (physicalEngageThreats.length > 0
      && draftFocusedPhysicalCarries.has(enemyAdc?.id)));
  const preferArmorAgainstDive = physicalHeavy
    && (protectNearbyCarry || singleCarryDive || (canAttackSustainedDivers && groupThreats.length <= 1));
  const groupProtection = !preferArmorAgainstDive
    && (groupThreats.length > 0 || (!physicalHeavy && magicThreat));
  const magicAssassins = enemies.filter(({ id }) => draftMagicAssassins.has(id));
  const kaenicAvailable = !attackBuild && magicAssassins.length > 0 && isAvailable(2504);
  const defensiveThreats = [...new Set([...directCarryThreats, ...backlineAttackers])];
  const defensiveThreatPhysicalShare = estimateDraftDamage(enemies, defensiveThreats);
  const preferVow = defensiveThreatPhysicalShare > 55;
  const defensiveItems = carryProtection ? [3109]
    : defensiveHealer ? (preferVow ? [3109, 3190, 3065] : [3190, 3109, 3065])
    : groupProtection ? [3190, 3065, 3109] : [...armorItem, 3065];
  const enemyFrontliners = enemies.filter(({ id }) => draftChampionTraits[id]?.includes('frontline'))
    .map(({ id, name }) => name ?? id);
  const hasHeavyTank = enemies.some(({ id }) => draftArmorStackingTanks.has(id)
    || ['ChoGath', 'DrMundo', 'Sion'].includes(id));
  const alliedMid = allies[draftRoles.indexOf('Mid')];
  const prioritizeUmbral = !hasHeavyTank && [alliedMid, alliedAdc].every(champion => {
    if (!champion) return false;
    const traits = draftTraitsForChampion(champion);
    return traits.includes('magic') && !traits.includes('physical');
  });
  const damagePlans = new Map([
    [3071, enemyFrontliners.length >= 2
      ? enemyFrontliners.join(' and ') + ' are their frontline. Prioritize Black Cleaver to help your team cut through their armor.'
      : 'Pick up Black Cleaver to help your team deal with their frontline.'],
    [3087, alliedWaveclear
      ? 'Your team already has wave clear. Pick up Statikk Shiv later, after you cover your bigger matchup needs.'
      : 'Your team lacks wave clear. Add Statikk Shiv after your early core items so you can push waves before objectives.'],
    [3094, enemySiege || enemyDiverNames.length
      ? 'Keep your distance from ' + (enemySiege ? enemyBotPicks.map(({ name, id }) => name ?? id).join(' and ')
        : enemyDiverNames.join(' and ')) + '. Rapid Firecannon lets you take a safer first shot.'
      : 'Use this slot for safer attacks from farther away.'],
    [3179, prioritizeUmbral
      ? (alliedMid.name ?? alliedMid.id) + ' and ' + (alliedAdc.name ?? alliedAdc.id)
        + ' deal mostly magic damage. With no heavy tank to cut through, prioritize Umbral Glaive for vision control.'
      : (ally.engage ?? 0) >= 2 && !enemySiege
      ? 'Your team can start fights from several angles. Clear wards so your allies can catch enemies by surprise.'
      : 'Save this for later if your team needs help clearing wards before objectives.'],
  ]);
  const firstDamage = prioritizeUmbral ? 3179
    : hasHeavyTank || enemyFrontliners.length >= 2 || enemySiege || enemyDiverNames.length >= 2
    || (ally.engage ?? 0) < 2 ? 3071 : 3179;
  const damageOpeners = [firstDamage, firstDamage === 3071 ? 3179 : 3071].filter(isAvailable);
  const damage = damageOpeners.length
    ? [damageOpeners[0], ...[3094, ...damageOpeners.slice(1)].filter(isAvailable)]
    : [];
  if (damageOpeners.length && isAvailable(3087)) {
    damage.splice(alliedWaveclear ? damage.length : 2, 0, 3087);
  }
  const meleeTargets = enemies.filter(({ stats }) => stats?.attackrange > 0 && stats.attackrange <= 250);
  const fewHeliaTargets = enemies.length === 5 && enemies.every(({ stats }) => stats?.attackrange > 0)
    && meleeTargets.length < 2;
  const canStackHeliaInFights = build === 'Healer' && hasTeamfightAttackWindow && !enemySiege;
  const firstHealing = (canTrade || canStackHeliaInFights) && !fewHeliaTargets ? 6620 : 6617;
  const apBeneficiaries = allies.filter(champion => {
    const traits = draftTeamTraits([champion]);
    return traits.magic && !traits.physical && (traits.burst || traits.sustained);
  }).map(({ name, id }) => name ?? id);
  const staffHasTargets = apBeneficiaries.length >= 2;
  const prioritizeStaff = staffHasTargets && !prioritizeUltShield;
  const carryLockdown = enemies.filter(draftCleanseThreat);
  const urgentCleanse = carryLockdown.length >= 2;
  const groupCleanseThreats = enemies.filter(champion => hasEngageTrait(champion, 'groupCleanse'));
  const alliedDivers = allies.filter(champion => draftTraitsForChampion(champion).includes('dive'))
    .map(({ name, id }) => name ?? id);
  const prioritizeRemoteHealing = build === 'Defensive Healer' && !urgentCleanse && !prioritizeUltShield
    && alliedDivers.length >= 2 && isAvailable(3107);
  const prioritizeAreaHealing = Boolean(!canTrade || groupDamage.length || groupDiver);
  const utilityItems = urgentCleanse ? [3222, 3107] : [3107];
  const lateHealingItems = prioritizeStaff ? [6616, 6621] : [6621];
  const healingItems = [firstHealing, firstHealing === 6617 ? 6620 : 6617, ...lateHealingItems, ...utilityItems];
  const defensiveItem = defensiveItems.find(isAvailable);
  const defensiveMoonstoneFirst = isAvailable(6617) && (fewHeliaTargets || enemySiege
    || !isAvailable(6620) || (!hasSustainedFightTargets && prioritizeUltShield));
  const moonstoneWithLocket = defensiveItem === 3190 && defensiveMoonstoneFirst;
  const moonstoneWithCleanseAndVow = defensiveItem === 3109 && urgentCleanse && prioritizeUltShield
    && isAvailable(6617) && isAvailable(3222);
  const staffBeforeRedemption = moonstoneWithLocket && prioritizeRemoteHealing && isAvailable(6616);
  const healingPlans = new Map([
    [6617, fewHeliaTargets
      ? 'Open with Moonstone. ' + (meleeTargets.length
        ? championNames(meleeTargets) + ' is the only enemy who usually fights in melee range, so you have few reliable targets to charge Helia between heals.'
        : 'Their team usually fights from range, so you have few reliable targets to charge Helia between heals.')
      : canTrade
      ? 'Buy Moonstone later when your team starts grouping and you can heal several allies.'
      : 'Choose Moonstone over Echoes of Helia for your healing slot. You can keep healing even when it is too risky to step up and land repeated hits.'],
    [6620, canTrade
      ? 'Choose Echoes of Helia over Moonstone for your healing slot. You have more room to land hits between heals in this matchup.'
      : 'Build this later if fights give you more room to land hits between heals.'],
    [6616, prioritizeStaff
      ? 'Your team has time for repeated heals in fights. Take Staff for ability haste and to keep buffing ' + apBeneficiaries.join(' and ') + ' with your heals and shields.'
      : apBeneficiaries.length
        ? 'Take Staff for ability haste and to buff ' + apBeneficiaries.join(' and ') + ' when you heal or shield them.'
        : 'Add Staff for ability haste and mana regeneration so you can cast heals and shields more often.'],
    [3222, urgentCleanse
      ? 'Take Mikael\u2019s Blessing to free your carry from effects like '
        + carryLockdown.map(champion => (champion.name ?? champion.id) + ' (' + draftCleanseThreat(champion) + ')').join(', ')
        + ' before the enemy follows up.'
      : 'Take Mikael\u2019s Blessing if your carry needs help breaking out of removable crowd control.'],
    [3107, prioritizeRemoteHealing
      ? 'Take Redemption to heal ' + alliedDivers.join(' and ') + ' from a distance when they dive beyond your Q range.'
      : canTrade
      ? 'Take Redemption to support teammates who are taking damage together.'
      : 'Take Redemption so you can help your team from range when walking up to trade is risky.'],
    [6621, prioritizeUltShield
      ? 'Take Dawncore for a stronger Dawning Shadow shield. Their burst or dive can decide fights before you get many Q casts.'
      : build === 'Defensive Healer' && moonstoneWithLocket && !urgentCleanse && !prioritizeRemoteHealing && isAvailable(6616)
      ? 'Take Dawncore after Staff to strengthen your heals and shields.'
      : build === 'Defensive Healer'
        ? 'Take Dawncore to strengthen your heals and shields. This build includes two other mana regeneration items by completion.'
      : prioritizeStaff
      ? 'Build Dawncore after Staff to strengthen your own heals and shields once your mana regeneration items are in place.'
      : 'Choose Dawncore before Staff. Your team has few clear AP buff targets, so put this slot into stronger heals and shields.'],
  ]);
  const healing = healingItems.filter(isAvailable);
  const defensiveCleaver = defensiveHealer && enemyFrontliners.length >= 2
    && backlineAttackers.length >= 2 && isAvailable(3071);
  const armorHealing = !defensiveCleaver && armorAgainstCritDive && [3190, 3109].includes(defensiveItem) && isAvailable(3143)
    && isAvailable(6617) && (isAvailable(6620) || prioritizeUltShield)
    && !(urgentCleanse && isAvailable(3222));
  const defensiveHealing = armorHealing
    ? (prioritizeUltShield ? [6617, defensiveItem, 3143, 6621, 6616, 3107, 6620] : [6620, defensiveItem, 3143, 6617])
    : moonstoneWithLocket
    ? [6617, ...(urgentCleanse ? [3222] : []), defensiveItem,
      ...(staffBeforeRedemption ? [6616, 3107]
        : urgentCleanse && !prioritizeUltShield
        ? [6616, 6621] : [6621]),
      ...(prioritizeRemoteHealing ? [3107] : []), 6616, 3107, ...healing.filter(id => id !== 6620)]
    : moonstoneWithCleanseAndVow
      ? [6617, 3222, 3109, 6621, 6616, 3107]
      : [defensiveMoonstoneFirst ? 6617 : 6620, defensiveItem, ...(defensiveMoonstoneFirst ? [] : [6617]),
      ...(urgentCleanse ? [3222] : []), ...(prioritizeRemoteHealing ? [3107] : []),
      ...(prioritizeStaff ? [6616] : []), 6621, ...healing];
  const hybridHealingFollowup = [...new Set([
    ...(apBeneficiaries.length && isAvailable(6616) ? [6616] : []), ...healing.slice(1),
  ])];
  const hybridFollowup = [...hybridHealingFollowup, ...damage.slice(1)];
  const itemChoices = {
    Healer: healing,
    'Defensive Healer': [...new Set(defensiveHealing)],
    AD: damage,
    'Defensive AD': carryProtection ? [3109, 3071, carryThirdItem, ...damage.filter(id => id !== 3071 && id !== carryThirdItem)] : [defensiveItem, ...damage],
    'Hybrid Healer': frontlineHybrid
      ? [3071, 6617, ...hybridFollowup.filter(id => id !== 3071 && id !== 6617)]
      : [damage[0], healing[0], ...hybridFollowup],
  };
  const core = itemChoices[build].filter(isAvailable).slice(0, 4);
  if (needsAntiShield && !defensiveHealer) {
    reasons.push('Enemy shielding from ' + [...shielders].join(', ') + '.');
  }
  if (needsAntiHeal && !defensiveHealer) {
    const healers = new Set(strongEnemyHealers.map(({ name }) => name));
    reasons.push('Enemy healing from ' + [...healers].join(', ') + '.');
  }
  const usesDamageItems = attackBuild || build === 'Hybrid Healer';
  const spellShieldThreats = enemies.slice(1).filter(draftSpellShieldThreat);
  const earlySpellShield = enemyBotPicks.some(draftSpellShieldThreat);
  if (usesDamageItems && core.length && isAvailable(3814) && spellShieldThreats.length) {
    // Preserve the defensive opener and the Hybrid Healer damage-to-healing order.
    const keepCleaverEarly = core.includes(3071) && (hasHeavyTank || enemyFrontliners.length >= 2);
    const slot = build === 'Hybrid Healer' ? (earlySpellShield && !keepCleaverEarly ? 0 : 2)
      : defensive ? (keepCleaverEarly ? 2 : 1)
      : earlySpellShield && !keepCleaverEarly ? 0 : 1;
    core.splice(slot, build === 'Hybrid Healer' && slot === 0 ? 1 : 0, 3814);
    if (core.length > 4) core.pop();
  }
  const antiHeal = needsAntiHeal && usesDamageItems && [6609, 3033].find(isAvailable);
  const antiShield = needsAntiShield && usesDamageItems && isAvailable(6695) && 6695;
  const counterItem = antiHeal || antiShield;
  const enemyJungler = enemies[draftRoles.indexOf('Jungle')];
  const enemyMid = enemies[draftRoles.indexOf('Mid')];
  const earlyFightHealers = [enemyJungler, enemyMid].filter((champion, index) => {
    if (!champion) return false;
    const likelyToFightEarly = index === 0 || draftRoamingHealers.has(champion.id);
    return likelyToFightEarly && ['selfHealing', 'allyHealing'].some(trait =>
      draftProtection([champion], trait).some(({ tier }) => tier === 'strong'));
  }).map(({ name, id }) => name ?? id);
  const strongBotHealers = [...new Set([
    ...draftProtection(enemyBotPicks, 'selfHealing'),
    ...draftProtection(enemyBotPicks, 'allyHealing'),
  ].filter(({ tier }) => tier === 'strong').map(({ name }) => name))];
  const canDelayCleaver = !enemies.some(({ id }) => draftArmorStackingTanks.has(id));
  const earlyBotAntiHealSlot = defensive && core[0] === defensiveItem ? 1 : 0;
  const prioritizeArmorReduction = core.includes(3071) && enemyHasFrontline;
  const rushBotAntiShield = antiShield && !hasHeavyTank && !prioritizeArmorReduction && strongBotShielding;
  if (rushBotAntiShield) {
    const replaceHybridOpener = build === 'Hybrid Healer' && core.length >= 2;
    core.splice(earlyBotAntiHealSlot, replaceHybridOpener ? 1 : 0, antiShield);
    if (core.length > 4) core.pop();
  }
  const rushBotAntiHeal = Boolean(antiHeal && canDelayCleaver && strongBotHealers.length && !rushBotAntiShield
    && !(frontlineHybrid && build === 'Hybrid Healer')
    && !(antiShield && prioritizeArmorReduction));
  const prioritizeRoamingAntiHeal = Boolean(antiHeal && earlyFightHealers.length && !strongBotHealers.length);
  const finishRoamingAntiHealSecond = prioritizeRoamingAntiHeal && canDelayCleaver && build !== 'Hybrid Healer';
  const suggestEarlyExecutioners = prioritizeRoamingAntiHeal && build === 'Hybrid Healer'
    && items[3123]?.gold?.purchasable;
  if (counterItem) {
    const counterSlot = core[2] === 3814 || (carryProtection && !antiHeal) ? 3 : 2;
    if (rushBotAntiHeal || finishRoamingAntiHealSecond) {
      const previousSlot = core.indexOf(counterItem);
      if (previousSlot >= 0) core.splice(previousSlot, 1);
      core.splice(rushBotAntiHeal ? earlyBotAntiHealSlot : 1, 0, counterItem);
      if (core.length > 4) core.pop();
      if (rushBotAntiHeal && build === 'Hybrid Healer' && healing.length && core[2] === healing[0]) {
        [core[1], core[2]] = [core[2], core[1]];
      }
    } else if (!core.includes(counterItem)) {
      core.splice(counterSlot, core.length === 4 ? 1 : 0, counterItem);
    }
    reasons.push('Build ' + items[counterItem].name + ' if your team needs Senna to apply '
      + (antiHeal ? 'Grievous Wounds.' : 'shield reduction.'));
  }
  if (antiShield && !core.includes(antiShield)) {
    core.splice(3, core.length === 4 ? 1 : 0, antiShield);
  } else if (needsAntiShield && !antiShield) {
    reasons.push('Consider having a teammate cover shield reduction.');
  }
  if (!attackBuild && urgentCleanse && isAvailable(3222)) {
    const scalingSlot = core.indexOf(6621);
    const lastSlot = core.length - 1;
    const cleanseSlot = core.indexOf(3222);
    if (build !== 'Hybrid Healer' && core.length >= 2) {
      if (cleanseSlot >= 0) core.splice(cleanseSlot, 1);
      else if (scalingSlot >= 0) core.splice(scalingSlot, 1);
      core.splice(1, 0, 3222);
      if (core.length > 4) core.pop();
    } else if (cleanseSlot >= 0) {
      // Keep the selected cleanse item in the existing core order.
    } else if (scalingSlot >= 0) core.splice(scalingSlot, 1, 3222);
    else if (core.length < 4) core.push(3222);
    else if (core[lastSlot] !== counterItem && core[lastSlot] !== defensiveItem) core[lastSlot] = 3222;
  }
  if (build === 'Hybrid Healer' && !core.slice(2).some(id => hybridHealingFollowup.includes(id))) {
    const followupHealing = hybridHealingFollowup.find(id => !core.includes(id));
    if (followupHealing) {
      const slot = rushBotAntiShield || core[2] === 3814 ? 3 : 2;
      core.splice(slot, 0, followupHealing);
      if (core.length > 4) core.pop();
    }
  }
  if (defensiveCleaver && core.includes(defensiveItem)) {
    const slot = Math.max(2, core.indexOf(defensiveItem) + 1);
    core.splice(slot, 0, 3071);
    if (core.length > 4) core.pop();
  }
  const dawncoreIndex = core.indexOf(6621);
  const hasManaRegen = id => [6617, 6620, 6616, 3107, 3222].includes(id)
    || /base mana regen/i.test((items[id]?.description ?? '').replace(/<[^>]+>/g, ' '));
  let dawncoreReplacement;
  const dawncoreManaRegenMinimum = prioritizeUltShield ? 1 : 2;
  if (dawncoreIndex >= 0 && core.filter(id => id !== 6621 && hasManaRegen(id)).length < dawncoreManaRegenMinimum) {
    const alternatives = [
      ...(urgentCleanse ? [3222] : []),
      ...(prioritizeAreaHealing ? [3107] : []),
      ...healingItems.filter(id => id !== 6621),
    ];
    dawncoreReplacement = alternatives.find(id => !core.includes(id) && isAvailable(id)
      && !(defensiveHealer && (moonstoneWithLocket || moonstoneWithCleanseAndVow) && id === 6620));
    if (dawncoreReplacement) core.splice(dawncoreIndex, 1, dawncoreReplacement);
    else core.splice(dawncoreIndex, 1);
  }
  const moonstoneBeforeCleaver = build === 'Hybrid Healer' && core[0] === 3071 && core[1] === 6617;
  const finishDefenseLast = defensiveHealer && !defensiveCleaver && prioritizeUltShield && core[1] === 3222
    && core.length === 4 && defensiveItem === 3109 && core[2] === defensiveItem;
  if (finishDefenseLast) [core[2], core[3]] = [core[3], core[2]];
  const rushExecutioners = needsAntiHeal && !usesDamageItems && core.length > 0 && items[3123]?.gold?.purchasable;
  const situationalItems = [];
  const finishExecutioners = rushExecutioners && isAvailable(6609) && core[3] !== 3071;
  if (finishExecutioners) {
    const displacedItem = core[3];
    core.splice(3, 1, 6609);
    const scalingSlot = core.indexOf(6621);
    if (scalingSlot >= 0 && core.filter(id => id !== 6621 && hasManaRegen(id)).length < dawncoreManaRegenMinimum) {
      dawncoreReplacement = [displacedItem, 6616, 3107, 6617]
        .find(id => id !== 6621 && hasManaRegen(id) && !core.includes(id) && isAvailable(id));
      if (dawncoreReplacement) core.splice(scalingSlot, 1, dawncoreReplacement);
      else core.splice(scalingSlot, 1);
    }
  }
  const staffIndex = core.indexOf(6616);
  const finalDawncoreIndex = core.indexOf(6621);
  if (defensiveHealer && staffIndex >= 0 && finalDawncoreIndex >= 0
    && (prioritizeUltShield ? staffIndex < finalDawncoreIndex : staffIndex > finalDawncoreIndex)) {
    [core[staffIndex], core[finalDawncoreIndex]] = [core[finalDawncoreIndex], core[staffIndex]];
  }
  if (moonstoneBeforeCleaver) [core[0], core[1]] = [6617, 3071];
  const ultimateHybrid = build === 'Hybrid Healer' && core[0] === 3179 && core[1] === 6617
    && !hasHeavyTank && enemyFrontliners.length < 2 && (ally.engage ?? 0) >= 2;
  if (ultimateHybrid) [core[0], core[1]] = [6617, 3179];
  const earlyAdItems = core.slice(0, 3).filter(id => {
    const item = items[id];
    const description = (item.description ?? '').replace(/<[^>]+>/g, ' ');
    const ad = Number(description.match(/(\d+(?:\.\d+)?)\s+Attack Damage\b/i)?.[1] ?? item.stats?.FlatPhysicalDamageMod ?? 0);
    return ad > 0;
  }).length;
  const damageKeystone = earlyAdItems >= 2 ? 8992
    : build === 'Defensive AD' && earlyAdItems === 1 ? 8005 : 8229;
  const spellDamagePage = attackBuild && damageKeystone !== 8005;
  const hybridRunePage = build === 'Hybrid Healer';
  const standardBootChoices = draftBootChoices(enemies, attackBuild, defensiveHealer, hybridRunePage);
  const enemyAdcTraits = enemyAdc ? draftTraitsForChampion(enemyAdc) : [];
  const physicalLaneAndGank = defensiveHealer && core.includes(3190) && !core.includes(3109) && !core.includes(3143)
    && enemyAdcTraits.includes('physical') && enemyAdcTraits.includes('sustained')
    && physicalCarryDivers.includes(enemyJungler);
  const physicalOpeningDivers = physicalEngageThreats.filter(champion =>
    directCarryThreats.includes(champion) || forcedGroupEngagers.includes(champion));
  const armorAgainstOpening = defensiveHealer && physicalOpeningDivers.length >= 2;
  const bootChoices = armorAgainstCritDive || physicalLaneAndGank || armorAgainstOpening ? {
    ids: [3047, ...standardBootChoices.ids.filter(id => id !== 3047)],
    reason: physicalLaneAndGank && !armorAgainstCritDive
      ? 'Take Plated Steelcaps for ' + championNames([enemyAdc]) + '\u2019s lane damage and physical ganks from '
        + championNames([enemyJungler]) + '. Locket covers group fights, and Steelcaps give you early personal armor.'
      : armorAgainstOpening && !armorAgainstCritDive
        ? 'Take Plated Steelcaps to reduce the physical damage you take when '
          + championNames(physicalOpeningDivers) + ' reach you.'
        : 'Take Plated Steelcaps against physical engage from ' + championNames(physicalEngageThreats)
      + ' and follow-up attacks from ' + championNames(critThreats) + '.',
  } : standardBootChoices;
  const boots = bootChoices.ids.find(isAvailable);
  const heavyDive = (enemy.dive ?? 0) >= 2;
  const heavyCrowdControl = (enemy.cc ?? 0) >= 3;
  const earlySteelcaps = boots === 3047
    && (armorAgainstCritDive || physicalLaneAndGank || (dangerousBotLane && draftDamageEstimate(enemyBotPicks) >= 65));
  const earlyBoots = defensiveHealer
    ? earlySteelcaps || botCatchThreat || (heavyDive && heavyCrowdControl && !canSurviveOpening)
    : dangerousBotLane || (defensive && !carryProtection && boots !== 3158) || (heavyDive && heavyCrowdControl);
  const magicalFootwear = Boolean(carryProtection && damageKeystone === 8992 && boots === 3009 && !earlyBoots && !resolveLane.pressure);
  let bootTiming = null;
  if (boots && core.length) {
    const firstCore = items[core[0]];
    bootTiming = earlyBoots && !hybridRunePage ? {
      afterCore: 0,
      reason: rushExecutioners
        ? 'Upgrade after Executioner’s Calling and before ' + firstCore.name + '.'
        : earlySteelcaps && !physicalLaneAndGank
        ? 'Upgrade before your first core item to help survive ' + championNames(enemyBotPicks) + '\u2019s all-in.'
        : 'Upgrade on the first recall you can afford it.',
    } : {
      afterCore: 1,
      reason: magicalFootwear || hybridRunePage
        ? 'Upgrade once your free boots arrive and ' + firstCore.name + ' is complete.'
        : 'Finish ' + firstCore.name + ' first.',
    };
    if (boots === bootChoices.ids[0]) bootTiming.reason = bootChoices.reason + ' ' + bootTiming.reason;
  }
  const healerBuild = build === 'Healer' || build === 'Defensive Healer';
  const needsOpeningProtection = coordinatedDive || (defensive && (enemy.burst ?? 0) >= 2);
  const kiteCarries = new Set(['Aphelios', 'Ashe', 'Caitlyn', 'Jinx', 'KogMaw', 'Smolder', 'Twitch', 'Varus', 'Vayne']);
  const needsKiting = (draftCrowdControlCounts(enemies).slows >= 3 || (enemy.dive ?? 0) >= 2)
    && kiteCarries.has(alliedAdc?.id);
  const preferSleigh = healerBuild && needsKiting && !needsOpeningProtection;
  const firstCoreHasManaRegen = hasManaRegen(core[0]);
  // Sona's repeated poke can tax Q mana without making this a siege lane.
  const lanePokeSources = enemyBotPicks.filter(({ id }, index) => index === 0
    ? draftPokeAdcs.has(id) : draftPokeSupports.has(id) || id === 'Sona');
  const enemyLanePoke = lanePokeSources.length > 0;
  const expectsFrequentLaneCasts = lanePoke || enemyLanePoke;
  const useAxiom = prioritizeUltShield && firstCoreHasManaRegen && !expectsFrequentLaneCasts;
  const canUseBloodsong = hasTeamfightAttackWindow && !prioritizeUltShield;
  const questNames = preferSleigh ? ['Solstice Sleigh', 'Bloodsong', 'Dream Maker']
    : ['Bloodsong', 'Solstice Sleigh', 'Dream Maker'];
  const quest = questNames.map(name => [...supportQuestUpgrades].find(id => items[id]?.maps?.[11] && items[id].name === name))
    .find(Boolean);
  if (defensiveHealer) {
    healingPlans.set(6617, prioritizeUltShield
      ? 'Add Moonstone for a stronger teamfight R shield.'
      : 'Add Moonstone to spread your healing when your team groups.');
    healingPlans.set(6620, 'Add Helia if fights give you room to land hits between heals.');
  }
  if (core[0] === 6620) {
    const targets = hasTeamfightAttackWindow && sustainedFightTargets.length >= 2
      ? championNames(sustainedFightTargets) : enemyFrontliners.join(' and ');
    healingPlans.set(6620, targets && (hasTeamfightAttackWindow || canTrade)
      ? 'Start Helia over Moonstone. You can hit ' + targets + ' between Q casts while your team holds space.'
      : canTrade
        ? 'Start Helia over Moonstone. You have room to trade with ' + championNames(enemyBotPicks) + ' and turn those hits into early healing.'
        : 'Start Helia before your defensive item. Look for safe hits on ' + (targets || championNames(enemyBotPicks))
          + ' after the opening engage to get value from it.');
  }
  if (core[0] === 6617 && !fewHeliaTargets) {
    const shieldThreats = directCarryThreats.length ? directCarryThreats : forcedGroupEngagers;
    const threatNames = championNames(shieldThreats) || enemyDiverNames.join(' and ');
    if (prioritizeUltShield && openingThreats) {
      healingPlans.set(6617, 'Start Moonstone over Helia to shield your team through the opening burst after engage from '
        + openingThreats + '.');
    } else {
      healingPlans.set(6617, 'Start Moonstone over Helia. You can heal through pressure from '
        + (threatNames || championNames(enemyBotPicks)) + ' while keeping your distance.');
    }
  }
  if (core[0] === 6617 && !prioritizeUltShield && !hasTeamfightAttackWindow
    && alliedFrontline <= 1 && enemyFrontliners.length === 1) {
    healingPlans.set(6617, healingPlans.get(6617) + ' '
      + enemyFrontliners[0] + ' is their only frontline target, and your own frontline is thin. That gives you fewer safe hits to charge Helia.');
  }
  if (defensiveHealer && core.includes(3190) && !core.includes(3222)
    && groupCleanseThreats.length && isAvailable(3222)) {
    const carry = alliedAdc?.name ?? alliedAdc?.id ?? 'your carry';
    reasons.push('Keep Locket for the group engage. Consider Mikael’s Blessing later if '
      + carry + ' keeps getting caught by ' + championNames(groupCleanseThreats)
      + ' and you can stay outside the crowd control to cleanse them.');
  }
  const itemReasons = [];
  if (quest) {
    const name = items[quest].name;
    const reason = name !== questNames[0] ? questNames[0] + ' is unavailable on this patch.'
      : preferSleigh ? 'Take Solstice Sleigh to help you and '
        + (alliedAdc.name ?? alliedAdc.id) + ' stay out of reach when the enemy closes in.'
      : carryProtection ? 'Take Bloodsong if you can weave in one safe attack at a time and help your team focus the same target.'
      : canUseBloodsong ? 'Take Bloodsong when your team gives you time to keep hitting their frontline with Q and attacks.'
      : usesDamageItems ? 'Take Bloodsong. This build gives you a reason to take more auto-attack trades.'
      : 'Take Bloodsong as your default support upgrade. Look for safe hits when your team focuses a target.';
    itemReasons.push([name, reason]);
  }
  if (rushExecutioners) {
    itemReasons.push([items[3123].name, 'Rush this if your team still lacks anti-heal. Use Q or attacks to cut healing from '
      + new Intl.ListFormat('en').format(healers) + '.']);
  }
  for (const id of core) {
    const name = items[id].name;
    if (id === 6609 && finishExecutioners) {
      itemReasons.push([name, 'Finish Chempunk last if your team still needs you to apply anti-heal.']);
    } else if (id === 6617 && core[2] === id && situationalRanduin) {
      itemReasons.push([name, healingPlans.get(id) + ' If ' + championNames(physicalCarryDivers)
        + ' keep reaching you, buy Randuin\u2019s Omen third and move Moonstone to fourth. Randuin\u2019s is especially valuable if Corki builds crit.']);
    } else if (id === 3143 && armorHealing) {
      itemReasons.push([name, 'Take Randuin\u2019s third to survive the opening dive from '
        + championNames(physicalEngageThreats) + '. Its crit protection also helps against '
        + championNames(critThreats) + ' if they build crit.']);
    } else if (id === 3814) {
      const threats = spellShieldThreats.map(champion => (champion.name ?? champion.id) + ' (' + draftSpellShieldThreat(champion) + ')');
      itemReasons.push([name, 'Take Edge of Night when getting caught by ' + threats.join(' or ')
        + ' could cut your fight short. Watch for other spells that can break your shield first.']);
    } else if (id === antiHeal && rushBotAntiHeal) {
      itemReasons.push([name, 'Finish anti-heal ' + (earlyBotAntiHealSlot === 0 ? 'first' : 'after your defensive item')
        + ' to cut healing from ' + strongBotHealers.join(' and ') + ' during bot lane trades.']);
    } else if (id === antiHeal && finishRoamingAntiHealSecond) {
      itemReasons.push([name, 'Finish anti-heal second to cut healing from ' + earlyFightHealers.join(' and ')
        + ' in early ganks and river fights.']);
    } else if (id === antiHeal && suggestEarlyExecutioners) {
      itemReasons.push([name, 'If you can reliably hit enemies in early fights against ' + earlyFightHealers.join(' and ')
        + ', pick up Executioner\u2019s Calling early. Finish your damage and healing core items before upgrading it.']);
    } else if (id === antiShield) {
      itemReasons.push([name, 'Take shield reduction against ' + [...shielders].join(' and ')
        + (rushBotAntiShield ? '. Prioritize it because you face strong shields in bot lane.' : '.')]);
    } else if (id === antiHeal) {
      const sources = new Set(strongEnemyHealers.map(({ name }) => name));
      itemReasons.push([name, 'Take anti-heal against ' + [...sources].join(' and ') + ' if your team needs you to cover it.']);
    } else if (id === dawncoreReplacement) {
      itemReasons.push([name, healingPlans.get(id)
        + (prioritizeUltShield
          ? ' Skip Dawncore because this build has no other mana regeneration item.'
          : ' Skip Dawncore because this build has fewer than two other mana regeneration items.')]);
    } else if (defensive && id === defensiveItem) {
      const reason = id === 3109 && protectNearbyCarry
        ? 'Fight near ' + (alliedAdc.name ?? alliedAdc.id) + ' and link to them. Expect much of the physical damage after the engage to focus one target.'
        : id === defensiveItems[0]
        ? (groupProtection
          ? groupDamageFollowUp.length
            ? 'Take Locket to shield several allies from follow-up damage by ' + championNames(groupDamageFollowUp) + '.'
            : groupThreats.length
            ? 'Take Locket to cover teammates caught in the same engage. Watch for ' + championNames(groupThreats) + '.'
            : 'Take Locket for magic resistance and a shield you can share with nearby teammates.'
          : 'Take Knight\u2019s Vow to protect your carry directly.' + (physicalHeavy ? ' Its armor helps against this physical-heavy draft.' : ''))
        : items[defensiveItems[0]]?.name
          ? items[defensiveItems[0]].name + ' is unavailable on this patch. Use this defensive item instead.'
          : 'Use this as your defensive item on this patch.';
      if (defensiveHealer && id === defensiveItems[0]) {
        const threats = championNames(defensiveThreats);
        const mix = defensiveThreatPhysicalShare === null ? 'an unclear damage mix'
          : `an estimated ${defensiveThreatPhysicalShare}% physical damage`;
        itemReasons.push([name, id === 3109
          ? `Take Knight’s Vow to protect your carry from ${threats}. These threats deal ${mix}, so armor is valuable.`
          : `Add Locket after your healing opener. Your backline threats are ${threats}, with ${mix}. Use its magic resistance and shield to survive the engage.`]);
      } else if (finishDefenseLast) {
        itemReasons.push([name, reason + ' Finish it last so you can strengthen your R shield after Mikael\u2019s.']);
      } else if (carryProtection && id === 3109) {
        itemReasons.push([name, 'Link to the teammate ' + (targetedDiver.name ?? targetedDiver.id)
          + ' keeps targeting. Knight\u2019s Vow protects that teammate directly. Swap to Locket if the enemy starts catching several of you.']);
      } else if (id === 3190 && coordinatedDive) {
        const carry = alliedAdc?.name ?? alliedAdc?.id ?? 'your ADC';
        const groupThreat = groupDiver.name ?? groupDiver.id;
        const focusThreat = targetedDiver.name ?? targetedDiver.id;
        const swap = isAvailable(3109)
          ? ' Swap to Knight\u2019s Vow if ' + focusThreat + ' keeps focusing ' + carry + '.'
          : '';
        itemReasons.push([name, groupThreat
          + ' can catch several of you.' + swap]);
      } else {
        itemReasons.push([name, reason]);
      }
    } else if (carryProtection && id === carryThirdItem && id === 3190) {
      itemReasons.push([name, 'Keep Knight\u2019s Vow on your carry, then add Locket because '
        + groupDamage.map(({ name, id }) => name ?? id).join(', ') + ' can damage several teammates at once.']);
    } else if (carryProtection && id === 3071) {
      const physicalAllies = allies.filter(champion => draftTeamTraits([champion]).physical)
        .map(({ name, id }) => name ?? id);
      itemReasons.push([name, 'Take Black Cleaver after Knight\u2019s Vow. ' + physicalAllies.join(', ')
        + ' can follow up on your armor reduction.']);
    } else {
      const reason = ultimateHybrid && id === 6617
        ? 'Finish Moonstone first so you can heal your team in early skirmishes while building Umbral Glaive.'
        : ultimateHybrid && id === 3179
          ? 'Add Umbral second for lethality and vision control. Your teammates can follow up when you catch someone out around an objective.'
        : moonstoneBeforeCleaver && id === 6617
        ? 'Finish Moonstone first so your healing comes online while you work toward Black Cleaver.'
        : moonstoneBeforeCleaver && id === 3071
          ? 'Finish Black Cleaver second to help your physical damage dealers wear down the enemy frontline.'
          : damagePlans.get(id) ?? healingPlans.get(id);
      itemReasons.push([name, reason]);
    }
  }
  if (!alliedAntiHeal && !antiHeal && !rushExecutioners && core.length && items[3123]?.gold?.purchasable
    && (strongEnemyHealers.length > 0 || (defensiveHealer && hasDependableDraftProtection(healingSources)))) {
    situationalItems.push(3123);
    const fourthItem = core[3];
    const canUpgrade = needsAntiHeal && isAvailable(6609)
      && (core.length < 4 || [6616, 6621, 3107].includes(fourthItem));
    const upgrade = canUpgrade
      ? ' If you’re still the one applying anti-heal, finish Chempunk Chainsword fourth'
        + (fourthItem ? ' in place of ' + items[fourthItem].name : '') + '.'
      : '';
    itemReasons.push([items[3123].name,
      'If your team still lacks anti-heal, buy this after ' + items[core[0]].name
      + ' to cut healing from ' + new Intl.ListFormat('en').format(healers)
      + '. Apply it with Q or attacks.' + upgrade]);
  }
  if (kaenicAvailable && !core.includes(2504)) {
    situationalItems.push(2504);
    itemReasons.push([items[2504].name, 'If ' + championNames(magicAssassins)
      + ' can kill you in one combo, build Kaenic Rookern after your first healing item.']);
  }

  const sorceryChoice = lanePoke ? 8237 : 8236;
  const useLaneDefense = defensive || resolveLane.pressure;
  const runes = magicalFootwear
    ? { primary: [8992, 8226, 8234, 8236], secondary: [8304, 8347], shards: [5008, 5010, 5011] }
    : spellDamagePage
      ? { primary: [damageKeystone, 8226, 8210, carryProtection ? 8236 : sorceryChoice],
        secondary: [useLaneDefense ? resolveLane.rune : 8463, 8453],
        shards: [carryProtection ? 5005 : 5007, 5010, 5011] }
      : attackBuild
        ? { primary: [8005, 8009, 9104, 8014], secondary: useLaneDefense ? [resolveLane.rune, 8451] : [8226, sorceryChoice], shards: [5005, 5010, 5011] }
        : hybridRunePage
          ? { primary: [8214, 8226, 8210, 8236], secondary: [8304, 8347], shards: [5007, 5010, 5011] }
          : { primary: [8214, useAxiom ? 8224 : 8226, 8210, sorceryChoice],
          secondary: build === 'Defensive Healer' ? [8429, 8453]
            : useLaneDefense ? [resolveLane.rune, 8453] : [8463, 8453],
          shards: [build === 'Defensive Healer' && core[0] === 6620 ? 5005 : 5007, 5010, 5011] };
  const botNames = enemyBotPicks.map(({ id, name }) => name ?? id).join(' and ');
  const keystoneReason = spellDamagePage
    ? damageKeystone === 8229
      ? 'Take Arcane Comet for long-range Q or W poke. Your first three core items include fewer than two AD items.'
      : 'Take Deathfire Touch. At least two of your first three core items give you AD to support its damage.'
    : attackBuild
      ? 'Take Press the Attack. Only one of your first three Defensive AD core items gives you AD, so use repeated attacks to get value from your keystone.'
      : 'Take Aery because you still want to protect teammates with your ' + build + ' build.';
  const runeReasons = [['Keystone', keystoneReason]];
  if (healerBuild) {
    const reason = useAxiom
      ? 'Pick Axiom Arcanist. Your healing opener helps cover mana, so you can use this rune to strengthen your R shield when several allies are fighting.'
      : core.length && !firstCoreHasManaRegen
        ? 'Pick Manaflow Band. You start with ' + items[core[0]].name + ', which gives you no mana regeneration. Take Manaflow so you can keep casting Q until your healing items come in.'
      : expectsFrequentLaneCasts
        ? (prioritizeUltShield ? 'This is an R-focused game, but take' : 'Take')
          + (enemyLanePoke
          ? ' Manaflow Band to heal through ' + championNames(lanePokeSources) + '\u2019s lane poke with repeated Qs.'
          : ' Manaflow Band so you can cast Q more often during lane trades.')
        : 'Take Manaflow Band to keep casting Q through longer fights.';
    runeReasons.push(['Axiom Arcanist vs. Manaflow Band', reason]);
  }
  if (hybridRunePage) {
    runeReasons.push(['Primary runes', 'Take Manaflow Band and Transcendence to keep casting Q, with Gathering Storm for later fights.']);
  } else if (carryProtection && spellDamagePage) {
    runeReasons.push(['Gathering Storm', 'Play for later fights, when your team can make the most of your protection and armor reduction.']);
  } else if (!attackBuild || spellDamagePage || !useLaneDefense) {
    runeReasons.push(['Scorch vs. Gathering Storm', lanePoke
      ? (alliedAdc.name ?? alliedAdc.id) + ' can help pressure ' + botNames + ' early. Take Scorch to make those trades count.'
      : (dangerousBotLane ? botNames + ' can punish you for walking up to poke. '
        : 'You may have fewer chances to poke safely in lane. ') + 'Take Gathering Storm for later fights.']);
  }
  const secondaryReason = magicalFootwear
    ? 'You can wait for boots in this lane. Take Magical Footwear and Cosmic Insight, with Celerity and a Move Speed shard for this Swiftness setup.'
    : hybridRunePage
      ? 'Take Magical Footwear to save gold for your core items and Cosmic Insight for more frequent summoner spells and item actives.'
    : build === 'Defensive Healer'
      ? 'Take Conditioning for extra armor and magic resist in later fights. Pair it with Revitalize to get more out of your heals and shields.'
    : useLaneDefense
    ? resolveLane.reason + (attackBuild && !spellDamagePage
      ? ' Pair it with Overgrowth to stay alive while you attack.'
      : ' Pair it with Revitalize to get more out of your heals and shields.')
    : attackBuild && !spellDamagePage
      ? 'Their bot lane gives you room to play for damage. Take Manaflow Band and your Sorcery pick.'
      : 'You have room to trade in lane. Take Font of Life and Revitalize to put more into keeping your allies healthy.';
  runeReasons.push(['Secondary runes', secondaryReason]);
  if (build === 'Defensive Healer' && core[0] === 6620) {
    runeReasons.push(['Shards', 'Take Attack Speed to fit more hits in between heals when you open with Helia.']);
  } else if (build === 'Defensive Healer' && core[0] === 6617) {
    runeReasons.push(['Shards', 'Take Ability Haste for more frequent casts when you open with Moonstone.']);
  }
  return {
    build, recommended, fallback, reasons, core, boots, bootTiming, quest, runes,
    itemReasons, runeReasons, rushExecutioners, situationalItems, prioritizeUltShield,
    needsAntiHeal,
    defensiveTriggers: { ...defenseTriggers, carryProtection: carryProtectionDraft },
  };
}

function hybridFinisher(allies, available) {
  const teammates = allies.slice(0, 4).flatMap((champion, slot) => champion.id ? [{
    name: champion.name ?? champion.id,
    traits: draftTraitsForChampion(champion),
    adc: slot === draftRoles.indexOf('ADC'),
    marksman: champion.tags?.includes('Marksman'),
  }] : []);
  const nearby = teammates.filter(({ traits }) => !traits.includes('dive') && !traits.includes('directEngage'));
  const divers = teammates.filter(teammate => !nearby.includes(teammate));
  const ardent = teammates.filter(({ adc, marksman, traits }) =>
    (adc || marksman) && (traits.includes('physical') || traits.includes('sustained'))
    || traits.includes('physical') && traits.includes('sustained'));
  const staff = teammates.filter(({ traits }) =>
    traits.includes('magic') && (traits.includes('burst') || traits.includes('sustained') || traits.includes('peel')));
  const preferStaff = staff.length > ardent.length;
  const closeOptions = preferStaff ? [6616, 3504] : [3504, 6616];
  const options = divers.length > nearby.length ? [3107, ...closeOptions] : [...closeOptions, 3107];
  const id = options.find(available);
  const names = group => group.map(({ name }) => name).join(', ');
  const reason = id === 3107
    ? divers.length > nearby.length
      ? `Take Redemption to reach ${names(divers)} when they go past your Q range.`
      : 'Take Redemption so you can heal teammates from farther away.'
    : id === 6616
      ? staff.length ? `Take Staff to give ${names(staff)} an AP buff when you heal or shield them, including with R, and get haste for your casts.`
        : 'Take Staff for more frequent casts and to give nearby allies AP when you heal or shield them.'
      : ardent.length ? `Take Ardent to give ${names(ardent)} attack speed and on-hit damage when you heal or shield them, including with R.`
        : 'Take Ardent if your nearby allies can make use of the attack speed and on-hit damage.';
  return { id, reason };
}

function recommendPreferredSennaDraft(allies, enemies, items, showFallback = false) {
  const classic = recommendSennaDraft(allies, enemies, items);
  const divers = enemies.filter(champion => champion.id && draftTraitsForChampion(champion)
    .some(trait => trait === 'dive' || trait === 'directEngage'));
  const direct = divers.some(champion => draftTraitsForChampion(champion).includes('directEngage'));
  const burstDive = divers.length >= 2 && divers.some(champion => draftTraitsForChampion(champion).includes('burst'));
  const physical = draftDamageEstimate(enemies);
  const defensive = direct || burstDive;
  const recommended = defensive ? 'Defensive Healer' : 'Hybrid Healer';
  const fallback = 'Classic ' + classic.recommended;
  const available = id => items[id]?.gold?.purchasable && items[id]?.maps?.[11] === true;
  const helia = 6620;
  const cleaver = 3071;
  const vow = 3109;
  const locket = 3190;
  const frontline = enemies.filter(champion => draftTraitsForChampion(champion).includes('frontline'));
  const divePhysical = estimateDraftDamage(enemies, divers);
  const preferVow = divePhysical > 50;
  const defenses = preferVow ? [vow, locket] : [locket, vow];
  const cleaverSecond = frontline.length >= 2;
  const cleaverThird = frontline.length === 1 && draftDamageEstimate(allies) >= 50;
  const defensiveCore = cleaverSecond ? [cleaver, ...defenses]
    : cleaverThird ? [defenses[0], cleaver, defenses[1]] : [...defenses, cleaver];
  const chempunk = 6609;
  const useChempunk = defensive && !cleaverSecond && classic.needsAntiHeal && available(chempunk);
  const finisher = defensive ? null : hybridFinisher(allies, available);
  const core = defensive
    ? [helia, ...defensiveCore.map(id => useChempunk && id === cleaver ? chempunk : id)]
    : [helia, cleaver, 3087, finisher.id];
  if (!core.every(available)) return recommendSennaDraft(allies, enemies, items, showFallback);
  if (showFallback) return { ...classic, recommended, fallback };

  const boots = (defensive
    ? [physical !== null && physical >= 55 ? 3047 : 3009, 3009, 3158]
    : [3009, 3158]).find(available);
  const quest = [...supportQuestUpgrades].find(id => items[id]?.maps?.[11] && items[id].name === 'Bloodsong')
    ?? classic.quest;
  const bootTiming = boots ? {
    afterCore: Number(!defensive),
    reason: defensive ? (boots === 3047
      ? 'Upgrade early for armor against their physical damage.'
      : 'Upgrade early so you have more room to position before their dive.')
      : 'Magical Footwear supplies your basic boots. Upgrade once they arrive and you can spare the gold.',
  } : null;
  const reasons = defensive ? [
    divers.map(({name, id}) => name ?? id).join(', ') + ' can reach your backline.',
    cleaverSecond ? 'Build Cleaver second to help your team get through multiple frontliners.'
      : preferVow ? 'Build Knight’s Vow second to help protect your carry against their physical dive.'
      : 'Build Locket second to shield your team against their magic or mixed dive.',
  ] : [
    'Start Helia and Cleaver when you have room to land Qs and autos.',
  ];
  const descriptions = new Map([
    [helia, 'Open with Helia so the hits you land between Q casts contribute to your healing.'],
    [cleaver, 'Add armor shred when you can keep hitting their frontline.'],
    [chempunk, 'Take Chempunk for Grievous Wounds. Their healing is a bigger problem than their frontline.'],
    [vow, 'Link Knight’s Vow to the carry their divers are likely to focus.'],
    [locket, 'Time Locket’s group shield for the enemy engage.'],
    [3087, 'Add Shiv for waveclear after finishing your first two items.'],
    [finisher?.id, finisher?.reason],
  ]);
  const itemReasons = core.map(id => [items[id].name, descriptions.get(id)]);
  if (quest) itemReasons.unshift([items[quest].name, 'Use your Q and attacks to help your team focus a target.']);
  return {
    ...classic, build: recommended, recommended, fallback, reasons, core, boots, bootTiming, quest, itemReasons,
    rushExecutioners: false,
    situationalItems: [...new Set([...classic.situationalItems, ...(classic.rushExecutioners ? [3123] : [])])]
      .filter(id => !core.includes(id)),
    prioritizeUltShield: null,
    runes: {
      primary: [8214, 8226, 8234, 8236],
      secondary: defensive ? [8429, 8453] : [8304, 8316],
      shards: [5005, 5010, 5011],
    },
    runeReasons: [['Secondary runes', defensive
      ? 'Take Conditioning for later fights and Revitalize for your heals and shields.'
      : 'Take Magical Footwear and Jack of All Trades for the mixed item setup.']],
  };
}

export {
  completeDraftCrowdControl, draftChampionTraits, draftCleanseThreat, draftDamageEstimate,
  draftOpeners, draftPokeAdcs, draftPokeSupports, draftProtection, draftRecommendationMode,
  draftRoles, draftTraitsForChampion, recommendPreferredSennaDraft, recommendSennaDraft,
};
