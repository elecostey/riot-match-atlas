// Shows the starting items, rune page, and what to buy on the next recall.
// Reads your gold, owned items, and game situation, then asks
// recall-advisor.js to recommend purchases for those choices.
import { supportQuestUpgrades } from '../../shared/league-items.js';
import {
  draftCleanseThreat, draftDamageEstimate, draftOpeners, draftPokeAdcs,
  draftPokeSupports, draftProtection, draftTraitsForChampion,
} from '../draft-advisor/draft-advisor.js';
import {
  recallItemProfiles, recallRecipe, recallShopItem, recommendRecallOpening, recommendRecallPurchase,
} from './recall-advisor.js';

export function mountRecallAdvisor({ items, itemVersion, championVersion }, { int, draftDragon, renderDraftRunes }) {
  const byId = id => document.getElementById(id);
  const gold = byId('recall-gold');
  const situation = byId('recall-situation');
  const picker = byId('recall-owned-picker');
  const ownedList = byId('recall-owned');
  const output = byId('recall-plan');
  const opening = byId('recall-opening');
  let owned = [];
  let allies = [];
  let enemies = [];

  const shopIds = new Set();
  function addRecipe(id) {
    if (shopIds.has(id) || !recallShopItem(items[id])) return;
    shopIds.add(id);
    for (const component of items[id].from ?? []) addRecipe(Number(component));
  }
  for (const id of Object.keys(recallItemProfiles)) addRecipe(Number(id));
  const options = [...shopIds].sort((a, b) => items[a].name.localeCompare(items[b].name));
  picker.append(...options.map(id => new Option(items[id].name, id)));

  const contingencyLabels = {
    self: 'If you keep dying when they engage',
    carry: 'If they start focusing your carry',
    free: 'If you can keep attacking between Q casts',
  };
  const text = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };

  function describeDraft() {
    const knownAllies = allies.filter(champion => champion.id);
    const knownEnemies = enemies.filter(champion => champion.id);
    const alliedProfiles = knownAllies.map(draftTraitsForChampion);
    const enemyProfiles = knownEnemies.map(draftTraitsForChampion);
    const [enemyAdc, enemySupport] = enemies.slice(3);
    const healing = new Set(['allyHealing', 'selfHealing'].flatMap(trait =>
      draftProtection(knownEnemies, trait)
        .filter(({ tier }) => tier === 'strong').map(({ id }) => id)));
    return {
      frontline: alliedProfiles.filter(traits => traits.includes('frontline')).length,
      targets: enemyProfiles.filter(traits =>
        traits.includes('frontline') || (traits.includes('dive') && traits.includes('sustained'))).length,
      direct: enemyProfiles.filter(traits => traits.includes('directEngage')).length,
      burstDive: enemyProfiles.filter(traits => traits.includes('dive') && traits.includes('burst')).length,
      group: enemyProfiles.filter(traits => draftOpeners(traits).some(opener =>
        opener.scope === 'group' && opener.reliability === 'reliable')).length,
      botAllIn: enemySupport?.id && draftOpeners(draftTraitsForChampion(enemySupport))
        .some(opener => opener.reliability === 'reliable'),
      poke: Number(draftPokeAdcs.has(enemyAdc?.id))
        + Number(draftPokeSupports.has(enemySupport?.id) || enemySupport?.id === 'Sona'),
      physical: draftDamageEstimate(enemies),
      allyPhysical: draftDamageEstimate(allies),
      magicAllies: alliedProfiles.filter(traits => traits.includes('magic')).length,
      allyDive: alliedProfiles.filter(traits => traits.includes('dive')).length,
      healing: healing.size,
      cleanseable: knownEnemies.filter(draftCleanseThreat).length,
    };
  }

  function draftItemSteps(plan) {
    const steps = document.createElement('ol');
    for (const { id } of plan) {
      const item = items[id];
      const li = document.createElement('li');
      const icon = document.createElement('img');
      icon.src = `${draftDragon}/cdn/${itemVersion}/img/item/${id}.png`;
      icon.alt = '';
      li.append(icon, item.name);
      steps.append(li);
    }
    return steps;
  }

  function renderOpening() {
    opening.hidden = !enemies.some(champion => champion.id);
    if (opening.hidden) {
      opening.replaceChildren();
      return;
    }
    const context = describeDraft();
    const { support, order, runes, runeReason } = recommendRecallOpening(context, items, supportQuestUpgrades);
    const provisional = [...allies, ...enemies].filter(champion => champion.id).length < 9;
    const runePage = text('div', 'Loading patch runes...');
    opening.replaceChildren(text('h5', provisional ? 'Provisional starting build' : 'Starting build'));
    if (support) opening.append(text('h6', 'Support item'), draftItemSteps([{ id: support }]));
    opening.append(text('h6', 'Completion order'), draftItemSteps(order),
      text('h6', 'Rune page'), runePage, text('p', runeReason));
    void renderDraftRunes(runePage, runes, championVersion, new Set());
  }

  function renderPlan() {
    if (!enemies.some(champion => champion.id) && situation.value === 'draft') {
      output.replaceChildren(text('p', 'Select an enemy champion to start a recall plan.'));
      return;
    }
    const context = describeDraft();
    const budget = Number.isFinite(gold.valueAsNumber) ? Math.max(0, Math.floor(gold.valueAsNumber)) : null;
    const { plan, purchase, contingency } = recommendRecallPurchase(context, items, owned, situation.value, budget);
    if (!plan.length) {
      output.replaceChildren(text('p', 'No eligible purchase for your current inventory and patch.'));
      return;
    }
    const target = plan[0];
    const targetName = items[target.id].name;
    const heading = purchase
      ? `Next buy · ${items[purchase.id].name} · ${int(purchase.cost)}g`
      : `Save for ${targetName}`;
    const reason = `Build toward ${targetName} to ${target.reason}.`;
    output.replaceChildren(text('h5', heading), text('p', reason), draftItemSteps(plan));
    if (purchase && purchase.id !== target.id) {
      const inventoryAfterPurchase = [...recallRecipe(purchase.id, owned, items).remaining, purchase.id];
      const remaining = recallRecipe(target.id, inventoryAfterPurchase, items).cost;
      output.append(text('p', `${int(remaining)}g left to finish ${targetName} after this buy.`));
    }
    if (contingency) {
      output.append(text('p', `${contingencyLabels[contingency.mode]}, consider ${items[contingency.item.id].name} next.`));
    }
    if ([...allies, ...enemies].filter(champion => champion.id).length < 9) {
      output.append(text('p', 'Provisional plan based on the champions picked so far.'));
    }
  }

  function renderInventory() {
    picker.disabled = owned.length >= 5;
    ownedList.replaceChildren(...owned.map((id, index) => {
      const button = text('button', items[id].name + ' ×');
      button.type = 'button';
      button.setAttribute('aria-label', 'Remove ' + items[id].name);
      button.addEventListener('click', () => {
        owned.splice(index, 1);
        renderInventory();
        picker.focus();
      });
      return button;
    }));
    renderPlan();
  }
  picker.addEventListener('change', () => {
    if (!picker.value || owned.length >= 5) return;
    owned.push(Number(picker.value));
    picker.value = '';
    renderInventory();
  });
  gold.addEventListener('input', renderPlan);
  situation.addEventListener('change', renderPlan);

  return {
    render(team, opponent) {
      allies = team;
      enemies = opponent;
      renderOpening();
      renderPlan();
    },
    reset() {
      owned = [];
      gold.value = '';
      situation.value = 'draft';
      renderInventory();
    },
  };
}
