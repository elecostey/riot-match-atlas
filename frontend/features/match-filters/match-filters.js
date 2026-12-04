// Uses the champion, enemy composition and rank filters for the build cards.
// Filters the summary cards and Match History when you pick a build card
// or click a row in a Performance tab, such as a Full Build, First Item,
// rune page, keystone, boots, or support item.
// Victory and Defeat narrow the match list and the summary Support Impact score.
// Handles searching and selecting options in the dropdowns.
import { allyCompositionTraits, enemyCompositionTraits } from './team-composition.js';

const championKey = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const championSearchAliases = { drmundo: 'mundo' };

const championsForFilter = (match, field) => [match[field]].flat().filter(Boolean);

function createMatchFilterState() {
  return { matchupIds: null, buildType: null, itemKey: null, secondaryKeys: new Map() };
}

function selectMatchupMatches(matches, championSelections, rank, compositions = {}) {
  const compositionFilters = [
    [compositions.enemy ?? [], enemyCompositionTraits],
    [compositions.ally ?? [], allyCompositionTraits],
  ].filter(([selected]) => selected.length);
  const queries = championSelections.map(({ field, selected }) => ({
    field, key: championKey(selected),
  })).filter(query => query.key);
  const matchesChampions = match => queries.every(({ field, key }) =>
    championsForFilter(match, field).some(champion => championKey(champion) === key)
  );
  const higherTiers = ['emerald', 'diamond', 'master', 'grandmaster', 'challenger'];
  const allowedTiers = rank.endsWith('+') ? higherTiers.slice(higherTiers.indexOf(rank.slice(0, -1))) : [rank];
  const matchupMatches = matches.filter(match => {
    if (!matchesChampions(match)) return false;
    for (const [selected, classify] of compositionFilters) {
      const traits = classify(match);
      if (!selected.every(trait => traits.includes(trait))) return false;
    }
    if (!rank) return true;
    const tier = (match.importedLobbyRank?.trim().split(/\s+/)[0]
      || (!match.lobbyRank?.historical ? match.lobbyRank?.tier : ''))?.toLowerCase();
    return rank === 'platinum-and-below' ? !higherTiers.includes(tier) : allowedTiers.includes(tier);
  });
  const hasChampionFilter = Boolean(queries.length || compositionFilters.length);
  return { matches: matchupMatches, filtered: hasChampionFilter || Boolean(rank), hasChampionFilter };
}

function selectHistoryMatches(matches, { matchupIds, buildType, performanceRecords, showVictories, showDefeats }) {
  const overviewMatches = [];
  const visibleMatches = [];
  for (const match of matches) {
    if (match.remake) continue;
    const matchesFilters = !(
      (matchupIds && !matchupIds.has(match.matchId))
      || (buildType && match.buildType !== buildType)
      || performanceRecords.some(record => !record.matchIds.has(match.matchId))
    );
    if (matchesFilters) overviewMatches.push(match);
    if (matchesFilters && (match.win ? showVictories : showDefeats)) visibleMatches.push(match);
  }
  return { overviewMatches, visibleMatches };
}

function createChampionFilter(id, field, {
  choices,
  onSelect,
  initialChampion = '',
  blurOnClear = false,
  matchChoice = (choice, query) => {
    const key = championKey(choice);
    return key.startsWith(query) || championSearchAliases[key]?.startsWith(query);
  },
} = {}) {
  const input = document.getElementById(`${id}-filter`);
  const menu = document.getElementById(`${id}-champions`);
  let active = -1;
  let selected = initialChampion;
  input.value = selected;
  let typingTimer;

  function close() {
    clearTimeout(typingTimer);
    typingTimer = undefined;
    menu.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function select(champion, notify = true) {
    input.value = champion;
    close();
    if (selected === champion) return;
    selected = champion;
    if (notify) onSelect();
  }

  function open() {
    const query = championKey(input.value);
    const champions = new Set(choices());
    const options = [...champions]
      .filter(champion => matchChoice(champion, query))
      .sort((a, b) => a.localeCompare(b))
      .map((champion, index) => {
        const option = document.createElement('li');
        option.id = `${id}-option-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.textContent = champion;
        option.addEventListener('click', () => select(champion));
        return option;
      });
    close();
    menu.replaceChildren(...options);
    menu.scrollTop = 0;
    menu.hidden = !options.length;
    input.setAttribute('aria-expanded', String(options.length > 0));
  }

  input.addEventListener('focus', open);
  input.addEventListener('click', () => { if (menu.hidden) open(); });
  input.addEventListener('input', () => {
    close();
    typingTimer = setTimeout(() => {
      if (!input.value && selected) select('');
      open();
    }, 250);
  });
  if (blurOnClear) {
    input.addEventListener('search', () => {
      if (input.value) return;
      select('');
      input.blur();
    });
  }
  input.addEventListener('blur', () => {
    input.value = selected;
    close();
  });
  menu.addEventListener('mousedown', event => event.preventDefault());
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (!menu.hidden || input.value !== selected)) {
      event.preventDefault();
      input.value = selected;
      close();
      return;
    }
    if (event.key === 'Enter' && typingTimer !== undefined) open();
    if (event.key === 'Enter' && !menu.hidden && (active >= 0 || menu.children.length === 1)) {
      event.preventDefault();
      select(menu.children[Math.max(active, 0)].textContent);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (menu.hidden) open();
    const options = menu.children;
    if (!options.length) return;
    if (active >= 0) options[active].setAttribute('aria-selected', 'false');
    active = event.key === 'ArrowDown'
      ? Math.min(active + 1, options.length - 1)
      : active < 0 ? options.length - 1 : Math.max(active - 1, 0);
    const option = options[active];
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  });

  return {
    field, input, get selected() { return selected; },
    clear(notify = true) { select('', notify); },
    refresh() { if (!menu.hidden) open(); },
  };
}

export {
  championKey, championsForFilter, createMatchFilterState, selectMatchupMatches, selectHistoryMatches, createChampionFilter,
};
