// Recommends what to buy at the start of the game and on each trip to the shop.
// Uses the matchup, your gold, and the items you own to find what you can buy next.
// Relative contributions for Senna. Prices and recipes come from the active item catalog.
const recallItemProfiles = {
  6617: { healing: 4, group: 2, mana: 1 },
  6620: { healing: 2, trades: 4, mana: 1 },
  6616: { healing: 2, mana: 1, magicAllies: 3 },
  6621: { healing: 3, group: 2, scaling: 4 },
  3107: { healing: 2, group: 2, remote: 4 },
  3190: { group: 5, armor: 2, resist: 2 },
  3109: { carry: 5, armor: 3 },
  2504: { resist: 5 },
  3143: { armor: 5 },
  3071: { shred: 5, trades: 2 },
  3179: { trades: 3, utility: 3 },
  3123: { antiHeal: 5 },
  6609: { antiHeal: 5, armor: 1 },
  3009: { mobility: 5 },
  3047: { armor: 3, mobility: 3 },
  3111: { resist: 3, mobility: 3, tenacity: 3 },
  3158: { healing: 1, mobility: 3, utility: 2 },
};

const recallBoots = new Set([3009, 3047, 3111, 3158]);
const recallNeedLabels = {
  healing: 'keep your allies healthy through repeated trades',
  group: 'protect several allies when their team commits',
  mana: 'cover the mana cost of repeated Q casts in lane',
  trades: 'make use of the hits you can land between Q casts',
  magicAllies: 'give your magic damage allies a stronger follow-up',
  scaling: 'build on the mana regeneration you already bought',
  remote: 'reach teammates who dive beyond your Q range',
  armor: 'survive physical damage when enemies reach you',
  resist: 'survive magic damage when enemies reach you',
  carry: 'protect your carry when they are the focus',
  shred: 'help your physical damage allies cut through their frontline',
  utility: 'give you more ways to contribute between fights',
  antiHeal: 'cut healing your team is struggling to deal with',
  mobility: 'reposition before the enemy can catch you',
  tenacity: 'shorten removable crowd control',
};

function recallNeeds(context, situation, owned) {
  const physical = (context.physical ?? 50) / 100;
  const pressure = context.direct + context.burstDive * 0.6;
  const canTrade = situation === 'free' || (situation !== 'self'
    && context.targets > 0 && (context.frontline > 0 || pressure < 1));
  return {
    healing: 1.6 + context.poke * 0.45,
    group: 0.6 + context.group * 1.1,
    mana: context.poke ? 1.1 : 0.4,
    trades: canTrade ? 1.65 : 0.12,
    magicAllies: context.magicAllies >= 2 ? 0.9 : 0.2,
    scaling: owned.filter(id => [6617, 6620, 6616, 3107].includes(id)).length >= 2 ? 0.8 : 0,
    remote: context.allyDive >= 2 ? 0.9 : 0.15,
    armor: (0.4 + pressure * 0.5 + (situation === 'self' ? 5 : 0)) * physical,
    resist: (0.4 + pressure * 0.5 + (situation === 'self' ? 5 : 0)) * (1 - physical),
    carry: 0.3 + context.direct * 0.75 + (situation === 'carry' ? 4 : 0),
    shred: context.targets >= 2 && context.allyPhysical >= 45 && canTrade ? 1.7 : 0,
    utility: 0.35,
    antiHeal: situation === 'healing' ? 4 : context.healing >= 2 ? 1.9 : 0,
    mobility: 0.55 + context.poke * 0.25 + (situation === 'self' ? 0.7 : 0),
    tenacity: context.cleanseable >= 2 ? 0.85 : 0,
  };
}

function recallShopItem(item) {
  return item?.gold?.purchasable && item.inStore !== false && item.maps?.[11] !== false
    && item.gold.total > 0;
}

// Match owned components to one recipe path each, including nested recipes.
function recallRecipe(id, owned, items) {
  const remaining = [...owned];
  function visit(component) {
    const index = remaining.indexOf(component);
    if (index >= 0) {
      remaining.splice(index, 1);
      return 0;
    }
    const item = items[component];
    if (!item?.from?.length) return item?.gold?.total ?? 0;
    return item.gold.base + item.from.reduce((sum, part) => sum + visit(Number(part)), 0);
  }
  return { cost: visit(id), remaining };
}

function rankRecallItems(context, items, owned, situation) {
  const needs = recallNeeds(context, situation, owned);
  const covered = {};
  for (const id of owned) {
    for (const [need, strength] of Object.entries(recallItemProfiles[id] ?? {})) {
      covered[need] = (covered[need] ?? 0) + strength;
    }
  }
  return Object.entries(recallItemProfiles).flatMap(([key, profile]) => {
    const id = Number(key);
    if (!recallShopItem(items[id]) || owned.includes(id)
        || (recallBoots.has(id) && owned.some(item => recallBoots.has(item)))
        || (id === 6621 && !needs.scaling)
        || (id === 6609 && !needs.antiHeal && !owned.includes(3123))) return [];
    const contributions = Object.entries(profile)
      .map(([need, strength]) => [need, strength * needs[need] / (1 + (covered[need] ?? 0) * 0.6)])
      .sort((a, b) => b[1] - a[1]);
    const value = contributions.reduce((sum, [, contribution]) => sum + contribution, 0);
    const { cost, remaining } = recallRecipe(id, owned, items);
    return value > 0 && remaining.length < 5 ? [{
      id, cost, reason: recallNeedLabels[contributions[0][0]],
      score: value / Math.sqrt(Math.max(cost, 600) / 2200),
    }] : [];
  }).sort((a, b) => b.score - a.score || a.cost - b.cost || a.id - b.id);
}

function recommendRecallOpening(context, items, supportIds) {
  const ranked = rankRecallItems(context, items, [], 'draft');
  const boots = ranked.find(({ id }) => recallBoots.has(id));
  const core = [];
  for (let slot = 0; slot < 4; slot++) {
    const next = rankRecallItems(context, items, core.map(item => item.id), 'draft')
      .find(({ id }) => !recallBoots.has(id) && id !== 3123);
    if (!next) break;
    core.push(next);
  }
  const earlyBoots = boots && (boots.id === ranked[0]?.id || context.botAllIn || context.poke >= 2);
  const order = boots ? earlyBoots ? [boots, ...core] : [...core.slice(0, 1), boots, ...core.slice(1)] : core;
  const groupShield = context.group > 0 && (context.frontline < 2 || context.group >= 2);
  const hasAttackWindow = recallNeeds(context, 'draft', []).trades > 1;
  const supportNames = groupShield ? ['Dream Maker', 'Solstice Sleigh', 'Bloodsong']
    : hasAttackWindow ? ['Bloodsong', 'Dream Maker', 'Solstice Sleigh']
    : ['Solstice Sleigh', 'Dream Maker', 'Bloodsong'];
  const support = supportNames.map(name => [...supportIds].find(id => items[id]?.maps?.[11] && items[id].name === name))
    .find(Boolean);
  const firstCore = core[0]?.id;
  const useAxiom = groupShield && !context.poke && Boolean(recallItemProfiles[firstCore]?.mana);
  const laneRune = context.poke ? 8444 : context.botAllIn ? 8473 : 8429;
  return {
    support,
    order,
    runes: {
      primary: [8214, useAxiom ? 8224 : 8226, 8210, hasAttackWindow && !groupShield && !context.poke ? 8237 : 8236],
      secondary: [laneRune, 8453],
      shards: [firstCore === 6620 ? 5005 : 5007, 5010, 5011],
    },
    runeReason: useAxiom ? 'Take Axiom Arcanist to strengthen R against their group engage.'
      : context.poke ? 'Take Manaflow Band and Second Wind to stay in lane through repeated poke.'
      : context.botAllIn ? 'Take Bone Plating for their bot lane all-in and Manaflow Band to keep casting Q.'
      : 'Take Manaflow Band for repeated Q casts and Conditioning for later fights.',
  };
}

function recommendRecallPurchase(context, items, owned, situation, gold) {
  const plan = [];
  let inventory = [...owned];
  for (let slot = 0; slot < 3; slot++) {
    const target = rankRecallItems(context, items, inventory, situation)[0];
    if (!target) break;
    plan.push(target);
    inventory = [...recallRecipe(target.id, inventory, items).remaining, target.id];
  }

  const target = plan[0];
  let purchase = target ?? null;
  if (target && gold !== null && target.cost > gold) {
    function affordableParts(id, inventory) {
      const options = [];
      for (const part of items[id].from ?? []) {
        const component = Number(part);
        const index = inventory.indexOf(component);
        if (index >= 0) {
          inventory.splice(index, 1);
          continue;
        }
        if (!recallShopItem(items[component])) continue;
        const { cost, remaining } = recallRecipe(component, owned, items);
        if (cost <= gold && remaining.length < 5) {
          options.push({ id: component, cost });
        } else {
          options.push(...affordableParts(component, [...inventory]));
        }
      }
      return options;
    }
    const components = affordableParts(target.id, [...owned]).sort((a, b) => b.cost - a.cost);
    purchase = components[0] ?? null;
  }
  const contingency = situation === 'draft' && target
    ? ['self', 'carry', 'free'].map(mode => ({ mode, item: rankRecallItems(context, items, owned, mode)[0] }))
      .find(({ item }) => item && item.id !== target.id) : null;
  return { plan, purchase, contingency };
}

export { recallItemProfiles, recallRecipe, recallShopItem, recommendRecallOpening, recommendRecallPurchase };
