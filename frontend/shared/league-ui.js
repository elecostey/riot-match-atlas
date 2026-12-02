// Shows item icons, champion portraits, and rune pages in several features.
// Loads rune names and images from Riot once per patch, and formats numbers
// and match times for display.
const int = value => Number(value || 0).toLocaleString();
const pad = n => String(n).padStart(2, '0');
const duration = seconds => `${Math.floor(seconds / 60)}:${pad(Math.round(seconds) % 60)}`;

function makeItemIcon(id, name, patch, completedAt) {
  const item = document.createElement('span');
  item.className = 'match-item';
  item.title = completedAt == null ? name : `${name} at ${duration(Math.floor(completedAt / 1000))}`;
  if (!patch) {
    item.textContent = name;
    return item;
  }

  const icon = document.createElement('img');
  icon.width = 32;
  icon.height = 32;
  icon.loading = 'lazy';
  icon.alt = item.title;
  icon.addEventListener('error', () => { item.textContent = name; }, { once: true });
  icon.src = `https://ddragon.leagueoflegends.com/cdn/${patch}.1/img/item/${id}.png`;
  item.appendChild(icon);
  return item;
}

function makeChampionPortrait(champion, patch, size = 28) {
  const portrait = document.createElement('span');
  portrait.className = 'matchup-icon';
  portrait.textContent = champion ? champion.slice(0, 2) : '?';
  portrait.setAttribute('aria-label', champion || 'Unknown champion');
  portrait.setAttribute('role', 'img');
  if (champion && patch) {
    const key = champion === 'FiddleSticks' ? 'Fiddlesticks' : champion;
    const image = document.createElement('img');
    image.width = size;
    image.height = size;
    image.loading = 'lazy';
    image.alt = '';
    image.addEventListener('load', () => portrait.replaceChildren(image), { once: true });
    image.addEventListener('error', () => image.remove(), { once: true });
    portrait.appendChild(image);
    image.src = `https://ddragon.leagueoflegends.com/cdn/${patch}.1/img/champion/${encodeURIComponent(key)}.png`;
  }

  return portrait;
}

const runeCatalogs = new Map();
const statShards = {
  5001: ['Scaling Health', 'HealthPlus'],
  5005: ['Attack Speed', 'AttackSpeed'],
  5007: ['Ability Haste', 'CDRScaling'],
  5008: ['Adaptive Force', 'AdaptiveForce'],
  5010: ['Movement Speed', 'MovementSpeed'],
  5011: ['Flat Health', 'HealthScaling'],
  5013: ['Tenacity and Slow Resist', 'Tenacity'],
};

function runeCatalog(patch) {
  if (!patch) return Promise.resolve(new Map());
  if (!runeCatalogs.has(patch)) {
    const catalog = fetch(`https://ddragon.leagueoflegends.com/cdn/${patch}.1/data/en_US/runesReforged.json`)
      .then(response => {
        if (!response.ok) throw new Error('Rune catalog unavailable');
        return response.json();
      })
      .then(trees => new Map(trees.flatMap(tree =>
        tree.slots.flatMap(slot => slot.runes.map(rune => [rune.id, rune]))
      )))
      .catch(() => new Map());
    runeCatalogs.set(patch, catalog);
  }
  return runeCatalogs.get(patch);
}

function setRuneIcon(element, name, icon) {
  element.title = name;
  element.setAttribute('aria-label', name);
  if (!icon) return;
  const image = document.createElement('img');
  image.alt = '';
  image.loading = 'lazy';
  image.addEventListener('error', () => image.remove(), { once: true });
  element.appendChild(image);
  image.src = `https://ddragon.leagueoflegends.com/cdn/img/${icon}`;
}

function makeRuneRow(perks, patch, catalog) {
  const row = document.createElement('div');
  row.className = 'match-runes';

  function addGroup(label, ids, shard = false) {
    if (!ids.length) return;
    const group = document.createElement('div');
    group.className = 'rune-group';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    for (const [index, id] of ids.entries()) {
      const rune = document.createElement('span');
      rune.className = label === 'Primary runes' && index === 0 ? 'rune-icon rune-keystone' : 'rune-icon';
      rune.setAttribute('role', 'img');
      rune.textContent = '?';
      setRuneIcon(rune, `${shard ? 'Stat shard' : 'Rune'} #${id}`);
      if (shard) {
        const info = statShards[id];
        if (info) setRuneIcon(rune, info[0], `perk-images/StatMods/StatMods${info[1]}Icon.png`);
      } else {
        (catalog ?? runeCatalog(patch)).then(catalog => {
          const info = catalog.get(id);
          if (info) setRuneIcon(rune, info.name, info.icon);
        });
      }
      group.appendChild(rune);
    }
    row.appendChild(group);
  }

  for (const style of perks.styles ?? []) {
    const label = style.description === 'primaryStyle' ? 'Primary runes' : 'Secondary runes';
    addGroup(label, (style.selections ?? []).map(selection => selection.perk).filter(Boolean));
  }
  addGroup('Stat shards', ['offense', 'flex', 'defense']
    .map(slot => perks.statPerks?.[slot]).filter(Boolean), true);
  return row;
}

export { int, duration, makeItemIcon, makeChampionPortrait, makeRuneRow, runeCatalog, setRuneIcon };
