// Loads patch data, shows the champion pickers, and saves picks in the URL.
// Displays the build, runes, and team comparison from the draft rules.
// Connects the Draft Advisor and Recall Advisor tabs.
import { buildColorClass } from '../performance/performance.js';
import { createChampionFilter } from '../match-filters/match-filters.js';
import { mountRecallAdvisor } from '../recall-advisor/recall-advisor-view.js';
import {
  completeDraftCrowdControl, draftChampionTraits, draftDamageEstimate, draftOpeners,
  draftProtection, draftRecommendationMode, draftRoles, draftTraitsForChampion,
  recommendPreferredSennaDraft,
} from './draft-advisor.js';

const draftQueryKeys = { allies: 'draftAllies', enemies: 'draftEnemies' };

export function readDraftPicks(params, champions) {
  const used = new Set(['Senna']);
  return Object.fromEntries(Object.entries(draftQueryKeys).map(([side, key]) => {
    const ids = (params.get(key) ?? '').split(',').slice(0, side === 'allies' ? 4 : 5);
    return [side, ids.map(id => {
      if (!Object.prototype.hasOwnProperty.call(champions, id) || used.has(id)) return '';
      used.add(id);
      return champions[id].name;
    })];
  }));
}

export function saveDraftPicks(url, ids) {
  for (const [side, key] of Object.entries(draftQueryKeys)) {
    const slots = side === 'allies' ? ids.slice(0, 4) : ids.slice(5);
    if (slots.some(Boolean)) url.searchParams.set(key, slots.join(',').replace(/,+$/, ''));
    else url.searchParams.delete(key);
  }
  return url;
}

export function initializeAdvisorPanel({ int, makeRuneRow }) {
  const byId = id => document.getElementById(id);

  const draftDragon = 'https://ddragon.leagueoflegends.com';
  const draftCacheKey = 'match-atlas-draft-euw-v1';

  // Reviewed abilities cover effects that are conditional or easy to miss in Riot's tooltips.
  const draftCrowdControlAbilities = {
    Thresh: [['Q', 1.25, ['cc', 'hard']], ['E', 1.5, ['hard', 'slow']], ['R', 0.25, ['slow']]],
    Ivern: [['Q', 1, ['cc']], ['E', 0.25, ['slow']], ['R (Daisy)', 1.5, ['hard']]],
    Senna: [['Q', 0.25, ['slow']], ['W', 1.25, ['cc']]],
    Renekton: [['W', 1, ['cc']]],
    Sejuani: [['Q', 1.25, ['hard']], ['W', 0.25, ['slow']], ['E', 1, ['cc']], ['R', 1.5, ['cc', 'slow']]],
    Ekko: [['Q', 0.25, ['slow']], ['W', 0.75, ['cc', 'slow']]],
    Sivir: [],
    Nami: [['Q', 1.25, ['hard']], ['E', 0.25, ['slow']], ['R', 1.5, ['hard', 'slow']]],
    Yone: [['Q3', 1.25, ['hard']], ['R', 1.5, ['hard']]],
    Hecarim: [['E', 1.25, ['hard']], ['R', 1.5, ['cc']]],
    Vladimir: [['E', 0.25, ['slow']]],
    Smolder: [['W', 0.25, ['slow']]],
    Rakan: [['W', 1.25, ['hard']], ['R', 1.5, ['cc']]],
    Rell: [['Q', 1.25, ['cc']], ['W (Crash Down)', 1.5, ['hard', 'cc']],
      ['W (Mount Up)', 1.25, ['hard', 'cc']], ['R', 1.5, ['hard']]],
    Ezreal: [],
  };
  const draftCrowdControlRequests = new Map();

  function estimateDraftAbilityControl(ability) {
    const description = (ability.tooltip || ability.description || '').replace(/<[^>]*>/g, ' ');
    const patterns = [
      [/\b(?:knocks?\s+(?:up|back|aside|away)|knocks?\b[^.!?]{1,65}\b(?:up|back|aside|away)|airborne|suppresses?|pulls?\s+(?:the target|enemies))/i, 1.25, 'hard'],
      [/\b(?:stuns?|roots?|fears?|charms?|taunts?|sleeps?|polymorphs?|silences?|grounds?)\b/i, 1, 'cc'],
      [/\bslows?\b/i, 0.25, 'slow'],
    ];
    const matches = patterns.filter(([pattern]) => pattern.test(description));
    if (!matches.length) return null;
    const [, weight] = matches[0];
    const area = weight >= 1
      && /\b(?:all|nearby|multiple) enem(?:ies|y champions)|\benemies (?:hit|caught|in the area)/i.test(description);
    return [ability.name, weight + (area ? 0.25 : 0), matches.map(([, , type]) => type)];
  }

  function loadDraftChampionControl(id, version) {
    if (Object.prototype.hasOwnProperty.call(draftCrowdControlAbilities, id)) {
      return Promise.resolve(draftCrowdControlAbilities[id]);
    }
    const key = version + '/' + id;
    if (!draftCrowdControlRequests.has(key)) {
      const request = fetchDraftJson(draftDragon + '/cdn/' + version + '/data/en_US/champion/' + encodeURIComponent(id) + '.json')
        .then(({ data }) => {
          const { passive, spells } = data[id];
          const abilities = [passive, ...spells].map(estimateDraftAbilityControl).filter(Boolean);
          return completeDraftCrowdControl(id, abilities);
        })
        .catch(() => {
          draftCrowdControlRequests.delete(key);
          return completeDraftCrowdControl(id, []);
        });
      draftCrowdControlRequests.set(key, request);
    }
    return draftCrowdControlRequests.get(key);
  }

  function makeDraftThreatRow(label, level, names) {
    const line = document.createElement('div');
    line.className = 'draft-threat-row';
    const heading = document.createElement('strong');
    heading.textContent = label;
    const meter = document.createElement('span');
    meter.className = 'draft-threat-meter';
    meter.setAttribute('aria-hidden', 'true');
    const filledSegments = level >= 4 ? level - 1 : level;
    for (let index = 0; index < 4; index++) {
      const segment = document.createElement('span');
      if (index < filledSegments) segment.className = 'filled';
      meter.append(segment);
    }
    const rating = document.createElement('span');
    rating.textContent = ['None', 'Low', 'Moderate', 'Strong', 'Extreme'][filledSegments] ?? 'Unavailable';
    line.append(heading, meter, rating);
    const champions = document.createElement('small');
    champions.textContent = names.join(', ');
    line.append(champions);
    return line;
  }

  function makeDraftTeamSummary(team, version, side) {
    const summary = document.createElement('div');
    summary.className = 'draft-team-summary';
    const title = document.createElement('h4');
    title.textContent = side + ' damage mix';
    summary.append(title);

    const physical = draftDamageEstimate(team);
    if (physical !== null) {
      const bar = document.createElement('div');
      bar.className = 'draft-team-damage';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `Estimated damage mix: ${physical}% physical, ${100 - physical}% magic`);
      bar.title = bar.getAttribute('aria-label');
      for (const [type, percent] of [['physical', physical], ['magic', 100 - physical]]) {
        if (!percent) continue;
        const segment = document.createElement('span');
        segment.className = 'draft-team-damage-' + type;
        segment.style.flexGrow = percent;
        segment.textContent = percent + '%';
        bar.append(segment);
      }
      summary.append(bar);
    }

    const ratings = [
      ['Frontline', ({ tags }, traits) => {
        if (!traits.includes('frontline')) return 0;
        return tags?.includes('Tank') ? 2 : 1;
      }],
      ['Engage', (_, traits) => {
        const openers = draftOpeners(traits);
        if (openers.some(opener => opener.reliability === 'reliable')) return 2;
        if (openers.length) return openers.some(opener => opener.reliability === 'conditional') ? 1 : 0.5;
        if (!traits.includes('engage')) return 0;
        if (traits.includes('directEngage') || traits.includes('reliableGroupEngage')) return 2;
        return traits.includes('engageSetup') ? 0.5 : 1;
      }],
    ];
    const profiles = team.map(champion => [champion, draftTraitsForChampion(champion)]);
    for (const [label, pointsFor] of ratings) {
      const contributors = profiles.filter(([champion, traits]) => pointsFor(champion, traits) > 0);
      const total = contributors.reduce((sum, [champion, traits]) => sum + pointsFor(champion, traits), 0);
      const reliableInitiators = label === 'Engage'
        ? contributors.filter(([champion, traits]) => pointsFor(champion, traits) === 2).length
        : 0;
      const independentInitiators = label === 'Engage' ? reliableInitiators + contributors.filter(([champion, traits]) => {
        if (pointsFor(champion, traits) !== 1) return false;
        const openers = draftOpeners(traits);
        return openers.length ? openers.some(opener => opener.reliability === 'conditional')
          : traits.includes('conditionalGroupEngage') && traits.includes('frontline');
      }).length : 0;
      let maxLevel = 5;
      if (label === 'Engage' && reliableInitiators < 2
        && !(reliableInitiators === 1 && independentInitiators >= 3)) {
        maxLevel = reliableInitiators === 1 && independentInitiators >= 2 ? 4 : 3;
      }
      if (label === 'Engage' && !contributors.some(([, traits]) => {
        if (traits.includes('directEngage')) return true;
        const openers = draftOpeners(traits);
        return openers.length ? openers.some(({ scope, reliability }) => scope === 'group' && reliability !== 'followup')
          : ['groupDive', 'reliableGroupEngage', 'conditionalGroupEngage', 'terrainEngage'].some(trait => traits.includes(trait));
      })) maxLevel = 2;
      const row = makeDraftThreatRow(label, Math.min(maxLevel, Math.ceil(total)),
        contributors.map(([{ name, id }]) => name ?? id));
      if (label === 'Engage') {
        const details = contributors.flatMap(([{ name, id }, traits]) => draftOpeners(traits)
          .map(({ ability, setup }) => (name ?? id) + ' (' + ability + '). ' + setup + '.'));
        if (details.length) row.title = details.join('\n');
      }
      summary.append(row);
    }

    const pending = makeDraftThreatRow('Crowd control', -1, []);
    pending.children[2].textContent = 'Loading…';
    summary.append(pending);
    const protectionWeights = { strong: 2, moderate: 1, situational: 0.5 };
    const protectionByChampion = new Map();
    let hasAllyProtection = false;
    for (const trait of ['allyHealing', 'allyShielding', 'selfHealing', 'selfShielding']) {
      for (const source of draftProtection(team, trait)) {
        if (trait === 'allyHealing' || trait === 'allyShielding') hasAllyProtection = true;
        const previous = protectionByChampion.get(source.id);
        protectionByChampion.set(source.id, {
          name: source.name,
          points: Math.max(previous?.points ?? 0, protectionWeights[source.tier]),
        });
      }
    }
    const protection = [...protectionByChampion.values()];
    const protectionTotal = protection.reduce((total, { points }) => total + points, 0);
    const protectionCap = hasAllyProtection ? 5 : 3;
    summary.append(makeDraftThreatRow('Healing / shielding', Math.min(protectionCap, Math.ceil(protectionTotal)),
      protection.map(({ name }) => name)));
    Promise.all(team.map(({ id }) => loadDraftChampionControl(id, version))).then(abilities => {
      const contributors = abilities.flatMap((spells, index) => spells?.length
        ? [{ name: team[index].name ?? team[index].id, spells }]
        : []);
      const weights = contributors.flatMap(({ spells }) => spells.map(([, weight]) => weight));
      const hardControl = weights.reduce((sum, weight) => sum + (weight >= 0.75 ? weight : 0), 0);
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      const level = abilities.includes(null) ? -1
        : hardControl >= 9 ? 5 : total > 6 ? 4 : total > 4 ? 3 : total > 2 ? 2 : total > 0 ? 1 : 0;
      const row = makeDraftThreatRow('Crowd control', level, contributors.map(({ name }) => name));
      pending.replaceWith(row);
    });
    return summary;
  }

  function makeDraftComparison(allies, enemies, version) {
    const teams = [allies, enemies];
    const wrapper = document.createElement('div');
    wrapper.className = 'draft-comparison';
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const name of ['Draft trait', 'Allied team', 'Enemy team']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = name;
      header.append(cell);
    }
    const body = table.createTBody();
    function addRow(label, values) {
      if (!values.some(Boolean)) return;
      const row = body.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      for (const value of values) {
        const cell = row.insertCell();
        if (value) cell.append(value);
        else {
          cell.className = 'draft-empty-trait';
          cell.textContent = '—';
        }
      }
      return row;
    }

    const mark = (text, favorable) => {
      const value = document.createElement('span');
      value.className = favorable ? 'build-rate-positive' : 'build-rate-negative';
      value.textContent = text;
      return value;
    };

    const withNames = champions => champions.length + ' ('
      + champions.map(({ name, id }) => name ?? id).join(', ') + ')';

    function compareCounts(championsByTeam, minimum = 0, gap) {
      return championsByTeam.map((champions, index) => {
        const count = champions.length;
        const difference = count - championsByTeam[1 - index].length;
        const names = count ? withNames(champions) : '';
        const label = gap && count < minimum ? [gap, names].filter(Boolean).join(' / ') : names;
        if (difference > 0 || difference <= -2) return mark(label || '0', difference > 0);
        return label || (difference ? '0' : null);
      });
    }

    for (const [trait, label, minimum, gap] of [
      ['frontline', 'Frontline', 2, 'Thin frontline'],
      ['engage', 'Engage', 1, 'Limited initiation'],
      ['dive', 'Backline access', 2],
      ['peel', 'Peel', 1, 'Limited dedicated peel'],
      ['burst', 'Burst damage', 2],
      ['sustained', 'Sustained damage', 2, 'Limited sustained damage'],
      ['situationalShield', 'Situational shielding', 1],
      ['antiCcPeel', 'Anti-CC peel', 1],
      ['counterEngage', 'Counter-engage', 1],
    ]) {
      const championsByTeam = teams.map(team =>
        team.filter(champion => draftTraitsForChampion(champion).includes(trait)));
      addRow(label, compareCounts(championsByTeam, minimum, gap));
    }
    const damageEstimates = teams.map(draftDamageEstimate);
    addRow('Damage mix (estimate)', damageEstimates.map(physical => {
      if (physical === null) return null;
      const value = document.createElement('span');
      const magic = document.createElement('span');
      magic.className = 'draft-damage-magic';
      magic.textContent = (100 - physical) + '% magic';
      value.append(mark(physical + '% physical', false), ' / ', magic);
      value.title = 'Estimated from champion kits and roles. Actual damage varies with builds and play. True damage is outside this split.';
      return value;
    }));
    const controlByTeam = Promise.all(teams.map(team => Promise.all(team.map(async champion => ({
      name: champion.name ?? champion.id,
      abilities: await loadDraftChampionControl(champion.id, version),
    })))));
    for (const [type, label] of [['slow', 'Slows'], ['cc', 'CC'], ['hard', 'Hard CC']]) {
      const row = addRow(label, ['Loading…', 'Loading…']);
      controlByTeam.then(teamProfiles => {
        const counts = teamProfiles.map(profiles => {
          if (profiles.some(({ abilities }) => abilities === null)) return null;
          const contributors = profiles.map(({ name, abilities }) => ({
            name,
            count: abilities.filter(([, , types]) => types.includes(type)).length,
          })).filter(({ count }) => count);
          return {
            total: contributors.reduce((sum, { count }) => sum + count, 0),
            names: contributors.map(({ name }) => name),
          };
        });
        counts.forEach((count, index) => {
          const cell = row.cells[index + 1];
          const other = counts[1 - index];
          const difference = count && other ? count.total - other.total : 0;
          const value = count ? count.total + (count.names.length ? ' (' + count.names.join(', ') + ')' : '') : 'Unavailable';
          cell.replaceChildren(difference > 0 || difference <= -2 ? mark(value, difference > 0) : value);
        });
      });
    }
    for (const [target, label] of [['ally', 'Ally healing / shielding'], ['self', 'Self-healing / shielding']]) {
      addRow(label, teams.map(team => {
        const sources = new Map();
        const allyProviders = target === 'self' ? new Set(
          [...draftProtection(team, 'allyHealing'), ...draftProtection(team, 'allyShielding')]
            .filter(({ tier }) => tier !== 'situational').map(({ id }) => id)
        ) : new Set();
        for (const [kind, traitSuffix] of [['healing', 'Healing'], ['shielding', 'Shielding']]) {
          for (const { id, name, tier } of draftProtection(team, target + traitSuffix)) {
            if (allyProviders.has(id) && draftChampionTraits[id].includes('ally' + traitSuffix)) continue;
            if (!sources.has(id)) {
              const source = document.createElement('span');
              source.className = 'draft-protection-source';
              source.append(name);
              sources.set(id, source);
            }
            const icon = document.createElement('span');
            icon.className = 'draft-protection-icon draft-protection-icon--' + kind + ' draft-tier--' + tier;
            icon.setAttribute('role', 'img');
            icon.setAttribute('aria-label', tier + ' ' + kind);
            icon.title = tier + ' ' + kind;
            sources.get(id).append(icon);
          }
        }
        if (!sources.size) return null;
        const list = document.createElement('div');
        list.className = 'draft-protection-sources';
        list.append(...sources.values());
        return list;
      }));
    }
    wrapper.append(table);
    return wrapper;
  }

  async function fetchDraftJson(url, cache = 'default') {
    const response = await fetch(url, { cache });
    if (!response.ok) throw new Error('Data Dragon request failed');
    return response.json();
  }

  async function loadDraftCatalog() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(draftCacheKey)); } catch { /* Storage is optional. */ }
    const valid = catalog => catalog?.championVersion && catalog?.itemVersion
      && catalog.champions?.Senna && Object.keys(catalog.items ?? {}).length;
    try {
      const realm = await fetchDraftJson(draftDragon + '/realms/euw.json', 'no-cache');
      const championVersion = realm.n.champion;
      const itemVersion = realm.n.item;
      if (valid(saved) && saved.championVersion === championVersion && saved.itemVersion === itemVersion) return saved;
      const [champions, items] = await Promise.all([
        fetchDraftJson(draftDragon + '/cdn/' + championVersion + '/data/en_US/champion.json'),
        fetchDraftJson(draftDragon + '/cdn/' + itemVersion + '/data/en_US/item.json'),
      ]);
      const catalog = { championVersion, itemVersion, champions: champions.data, items: items.data };
      if (!valid(catalog)) throw new Error('Data Dragon catalog is incomplete');
      try { localStorage.setItem(draftCacheKey, JSON.stringify(catalog)); } catch { /* Storage is optional. */ }
      return catalog;
    } catch (error) {
      if (valid(saved)) return { ...saved, cached: true };
      throw error;
    }
  }

  const draftRuneCatalogs = new Map();

  async function renderDraftRunes(parent, page, version, changedSlots) {
    if (!draftRuneCatalogs.has(version)) {
      const request = fetchDraftJson(draftDragon + '/cdn/' + version + '/data/en_US/runesReforged.json')
        .catch(() => {
          draftRuneCatalogs.delete(version);
          return null;
        });
      draftRuneCatalogs.set(version, request);
    }
    const trees = await draftRuneCatalogs.get(version);
    if (!trees) {
      parent.textContent = 'Rune data is unavailable for this patch.';
      return;
    }
    const runes = new Map(trees.flatMap(tree => tree.slots.flatMap(slot => slot.runes.map(rune => [rune.id, rune]))));
    const perks = {
      styles: [
        { description: 'primaryStyle', selections: page.primary.map(perk => ({ perk })) },
        { description: 'subStyle', selections: page.secondary.map(perk => ({ perk })) },
      ],
      statPerks: { offense: page.shards[0], flex: page.shards[1], defense: page.shards[2] },
    };
    const row = makeRuneRow(perks, version, Promise.resolve(runes));
    row.classList.add('draft-rune-icons');
    for (const [index, icon] of [...row.querySelectorAll('.rune-icon')].entries()) {
      if (changedSlots.has(index)) icon.classList.add('draft-rune-changed');
    }
    parent.replaceChildren(row);
  }

  function mountDraftAdvisor(catalog) {
    const { champions, items, championVersion, itemVersion, cached } = catalog;
    const status = byId('draft-status');
    const results = byId('draft-result');
    const recallResults = byId('recall-result');
    const tabs = [byId('draft-advisor-tab'), byId('recall-advisor-tab')];
    const recall = mountRecallAdvisor(catalog, { int, draftDragon, renderDraftRunes });
    let activeTab = 0;
    function selectTab(index) {
      activeTab = index;
      tabs.forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
      });
      render();
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => selectTab(index));
      tab.addEventListener('keydown', event => {
        const target = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        selectTab(target);
        tabs[target].focus();
      });
    });
    const roster = Object.values(champions).sort((a, b) => a.name.localeCompare(b.name));
    const picks = [];
    let clearingDraft = false;
    let showFallback = false;
    let previousDraftRunes;
    const saved = readDraftPicks(new URLSearchParams(location.search), champions);
    const byName = new Map(roster.map(champion => [champion.name, champion]));
    for (const side of ['allies', 'enemies']) {
      const team = byId('draft-' + side);
      for (let slot = 0; slot < draftRoles.length; slot++) {
        const id = 'draft-' + side + '-' + slot;
        const label = document.createElement('label');
        label.htmlFor = id + '-filter';
        label.textContent = draftRoles[slot];
        const wrap = document.createElement('div');
        wrap.className = 'input-wrap opponent-picker';
        const field = document.createElement('div');
        field.className = 'opponent-field';
        const input = document.createElement('input');
        input.id = label.htmlFor;
        input.type = 'search';
        input.autocomplete = 'off';
        input.placeholder = 'Select champion';
        const menu = document.createElement('ul');
        menu.id = id + '-champions';
        menu.hidden = true;
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('aria-label', (side === 'allies' ? 'Allied ' : 'Enemy ') + label.textContent + ' champions');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-controls', menu.id);
        input.setAttribute('aria-expanded', 'false');
        const portrait = document.createElement('img');
        portrait.className = 'draft-picker-portrait';
        portrait.alt = '';
        function showPortrait(championName) {
          const image = byName.get(championName)?.image?.full;
          portrait.hidden = !image;
          field.classList.toggle('has-draft-portrait', Boolean(image));
          if (image) portrait.src = draftDragon + '/cdn/' + championVersion + '/img/champion/' + encodeURIComponent(image);
          else portrait.removeAttribute('src');
        }
        field.append(input, portrait, menu);
        wrap.append(label, field);
        team.append(wrap);
        if (side === 'allies' && slot === 4) {
          input.value = 'Senna';
          input.disabled = true;
          showPortrait('Senna');
          picks.push({ selected: 'Senna' });
          continue;
        }
        const picker = createChampionFilter(id, null, {
          initialChampion: saved[side][slot],
          blurOnClear: true,
          choices: () => {
            const unavailable = new Set(picks.filter(pick => pick !== picker).map(pick => pick.selected));
            return roster.filter(champion => !unavailable.has(champion.name)).map(champion => champion.name);
          },
          onSelect: () => {
            showPortrait(picker.selected);
            if (clearingDraft) return;
            showFallback = false;
            const ids = picks.map(pick => byName.get(pick.selected)?.id ?? '');
            const url = saveDraftPicks(new URL(location.href), ids);
            history.replaceState(history.state, '', url);
            render();
          },
        });
        showPortrait(picker.selected);
        picks.push(picker);
      }
    }

    const patch = championVersion === itemVersion ? championVersion : championVersion + ' champions / ' + itemVersion + ' items';
    function render() {
      const selected = picks.map(pick => pick.selected);
      const mode = draftRecommendationMode(selected);
      const ready = mode === 'complete';
      status.textContent = (cached ? 'Cached EUW catalog ' : 'EUW patch ') + patch;
      recallResults.hidden = activeTab !== 1;
      results.hidden = activeTab !== 0 || mode === 'hidden';
      if (activeTab === 1) {
        const team = selected.map(name => byName.get(name) ?? { id: '' });
        recall.render(team.slice(0, 4), team.slice(5));
        return;
      }
      if (results.hidden) {
        previousDraftRunes = undefined;
        return;
      }
      const unknownChampion = { id: '', name: '', tags: [] };
      const allies = selected.slice(0, 4).map(name => byName.get(name) ?? unknownChampion);
      const enemies = selected.slice(5).map(name => byName.get(name) ?? unknownChampion);
      const { build, recommended, fallback, reasons, core, boots, bootTiming, quest, runes, itemReasons, runeReasons, rushExecutioners, situationalItems, prioritizeUltShield } =
        recommendPreferredSennaDraft(allies, enemies, items, showFallback);
      const runeSlots = [...runes.primary, ...runes.secondary, ...runes.shards];
      const changedSlots = new Set(runeSlots.flatMap((id, index) =>
        previousDraftRunes && previousDraftRunes[index] !== id ? [index] : []));
      previousDraftRunes = runeSlots;
      const runeHeading = document.createElement('h5');
      runeHeading.textContent = ready ? 'Rune page' : 'Provisional rune page';
      const runePage = document.createElement('div');
      runePage.textContent = 'Loading patch runes...';
      renderDraftRunes(runePage, runes, championVersion, changedSlots);
      const runeDetails = [runeHeading, runePage];
      if (changedSlots.size) {
        const change = document.createElement('p');
        change.setAttribute('role', 'status');
        change.textContent = changedSlots.size === 1 ? '1 rune slot changed' : changedSlots.size + ' rune slots changed';
        runeDetails.push(change);
      }
      if (!ready) {
        const pending = document.createElement('p');
        pending.textContent = 'Based on current picks. Runes may change as the draft fills in.';
        results.replaceChildren(...runeDetails, pending);
        return;
      }
      const title = document.createElement('h4');
      title.textContent = build;
      title.className = buildColorClass(build);
      const list = document.createElement('ul');
      for (const reason of reasons) {
        const li = document.createElement('li');
        li.textContent = reason;
        list.append(li);
      }
      const heading = document.createElement('div');
      heading.className = 'draft-recommendation-heading';
      const backup = document.createElement('button');
      backup.type = 'button';
      backup.id = 'draft-build-switch';
      backup.className = 'draft-fallback';
      backup.textContent = showFallback ? 'Back to ' + recommended : 'View fallback: ' + fallback;
      backup.addEventListener('click', () => {
        showFallback = !showFallback;
        render();
        byId('draft-build-switch').focus();
      });
      heading.append(title, backup);
      const alliedTeam = [...allies, champions.Senna];
      const breakdown = makeDraftComparison(alliedTeam, enemies, championVersion);
      const itemIcon = id => {
        if (!id) return document.createTextNode('—');
        const icon = document.createElement('img');
        icon.alt = items[id].name;
        icon.title = items[id].name;
        icon.src = draftDragon + '/cdn/' + itemVersion + '/img/item/' + id + '.png';
        return icon;
      };
      const buildItems = document.createElement('div');
      buildItems.className = 'draft-build-items';
      const supportGroup = document.createElement('div');
      const supportLabel = document.createElement('h5');
      supportLabel.textContent = 'Support item';
      supportGroup.append(supportLabel, itemIcon(quest));
      buildItems.append(supportGroup);
      const coreGroup = document.createElement('div');
      const coreLabel = document.createElement('h5');
      coreLabel.textContent = 'Item completion order';
      const coreList = document.createElement('ol');
      coreList.className = 'draft-core';
      const purchaseOrder = [...core];
      if (boots) purchaseOrder.splice(bootTiming?.afterCore ?? 0, 0, boots);
      if (rushExecutioners) purchaseOrder.unshift(3123);
      for (const id of purchaseOrder) {
        const item = document.createElement('li');
        if (coreList.children.length) {
          const arrow = document.createElement('span');
          arrow.setAttribute('aria-hidden', 'true');
          arrow.textContent = '→';
          item.append(arrow);
        }
        const icon = itemIcon(id);
        if (id === boots && bootTiming) icon.title += ' \u2014 ' + bootTiming.reason;
        item.append(icon);
        coreList.append(item);
      }
      coreGroup.append(coreLabel, purchaseOrder.length ? coreList : itemIcon());
      buildItems.append(coreGroup);
      if (situationalItems.length) {
        const situationalGroup = document.createElement('div');
        const label = document.createElement('h5');
        label.textContent = 'Situational';
        const icons = document.createElement('div');
        icons.className = 'draft-core';
        icons.append(...situationalItems.map(id => itemIcon(id)));
        situationalGroup.append(label, icons);
        buildItems.append(situationalGroup);
      }
      const orderedItemReasons = [...itemReasons];
      if (bootTiming) {
        const bootLabel = items[boots].name + ' — ' + (bootTiming.afterCore ? 'after first core item'
          : rushExecutioners ? 'after Executioner’s Calling' : 'before first core item');
        const bootIndex = Number(Boolean(quest)) + Number(bootTiming.afterCore) + Number(Boolean(rushExecutioners));
        orderedItemReasons.splice(bootIndex, 0, [bootLabel, bootTiming.reason]);
      }
      const itemExplanation = document.createElement('dl');
      itemExplanation.className = 'draft-item-explanation';
      for (const [name, reason] of orderedItemReasons) {
        const label = document.createElement('dt');
        label.textContent = name;
        const description = document.createElement('dd');
        description.textContent = reason;
        itemExplanation.append(label, description);
      }
      const runeExplanation = document.createElement('dl');
      runeExplanation.className = 'draft-rune-explanation';
      for (const [group, reason] of runeReasons) {
        const label = document.createElement('dt');
        label.textContent = group;
        const description = document.createElement('dd');
        description.textContent = reason;
        runeExplanation.append(label, description);
      }
      const setup = document.createElement('div');
      setup.className = 'draft-recommendation-setup';
      const itemPanel = document.createElement('div');
      itemPanel.className = 'draft-item-panel';
      itemPanel.append(buildItems);
      const runePanel = document.createElement('div');
      const runeHeader = document.createElement('div');
      runeHeader.className = 'draft-rune-header';
      runeHeader.append(runeHeading);
      runePanel.append(runeHeader, ...runeDetails.slice(1));
      setup.append(itemPanel, runePanel);
      const explanations = [
        [itemExplanation, 'draft-item-reasons'],
        [runeExplanation, 'draft-rune-reasons'],
      ].filter(([explanation]) => explanation.childElementCount);
      if (explanations.length) {
        const divider = document.createElement('div');
        divider.className = 'draft-explanation-divider';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'draft-explanation-toggle';
        toggle.textContent = 'Why these items and runes?';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', explanations.map(([, id]) => id).join(' '));
        divider.append(toggle);
        setup.append(divider);
        for (const [explanation, id] of explanations) {
          explanation.id = id;
          explanation.hidden = true;
          setup.append(explanation);
        }
        toggle.addEventListener('click', () => {
          const expanded = toggle.getAttribute('aria-expanded') === 'false';
          toggle.setAttribute('aria-expanded', String(expanded));
          for (const [explanation] of explanations) explanation.hidden = !expanded;
        });
      }
      const overview = document.createElement('div');
      overview.className = 'draft-recommendation-overview';
      const recommendation = document.createElement('div');
      recommendation.className = 'draft-recommendation-card';
      recommendation.append(heading);
      if (['Healer', 'Defensive Healer', 'Hybrid Healer'].includes(build)) {
        const fightType = document.createElement('p');
        fightType.className = 'draft-fight-type';
        fightType.textContent = prioritizeUltShield ? 'R-focused · Shield the engage' : 'Q-focused · Heal repeatedly';
        recommendation.append(fightType);
      }
      recommendation.append(list);
      setup.prepend(recommendation);
      overview.append(makeDraftTeamSummary(alliedTeam, championVersion, 'Ally'),
        makeDraftTeamSummary(enemies, championVersion, 'Enemy'));
      results.replaceChildren(setup, overview, breakdown);
      if ([...allies, ...enemies].some(champion => !draftChampionTraits[champion.id])) {
        const note = document.createElement('p');
        note.textContent = 'Treat this recommendation as a starting point. Some of your picks only have broad class profiles.';
        results.append(note);
      }
    }

    byId('draft-clear-all').addEventListener('click', () => {
      clearingDraft = true;
      for (const picker of picks) picker.clear?.();
      clearingDraft = false;
      showFallback = false;
      previousDraftRunes = undefined;
      history.replaceState(history.state, '', saveDraftPicks(new URL(location.href), []));
      recall.reset();
      render();
    });
    byId('draft-teams').hidden = false;
    tabs[0].parentElement.hidden = false;
    render();
  }

  const draftAdvisor = byId('draft-advisor');
  let draftCatalogLoading = false;
  async function loadAdvisorPanel() {
    if (!draftAdvisor.open || draftCatalogLoading || !byId('draft-teams').hidden) return;
    draftCatalogLoading = true;
    const status = byId('draft-status');
    status.textContent = 'Loading EUW champions and items...';
    try {
      mountDraftAdvisor(await loadDraftCatalog());
    } catch {
      status.textContent = 'Riot data could not load. Close and reopen Draft Advisor to try again.';
    } finally {
      draftCatalogLoading = false;
    }
  }
  draftAdvisor.addEventListener('toggle', loadAdvisorPanel);
  void loadAdvisorPanel();
}
