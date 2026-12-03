// Lists support quest upgrades and checks if an item is complete.
// Shares patch-specific Riot item data between build labels and performance tables.

const itemCatalogRequests = new Map();

export function itemPatch(match) {
  return match.gameVersion?.split('.').slice(0, 2).join('.');
}

export async function itemCatalogsForMatches(matches) {
  const patches = new Set(matches.map(itemPatch).filter(Boolean));
  const entries = await Promise.all([...patches].map(async patch => {
    if (!itemCatalogRequests.has(patch)) {
      const request = fetch(`https://ddragon.leagueoflegends.com/cdn/${patch}.1/data/en_US/item.json`)
        .then(response => response.ok ? response.json() : null)
        .then(payload => payload?.data ?? null)
        .catch(() => null);
      itemCatalogRequests.set(patch, request);
    }
    return [patch, await itemCatalogRequests.get(patch)];
  }));
  return new Map(entries);
}

export const supportQuestUpgrades = new Set([3869, 3870, 3871, 3876, 3877]);
const finalUpgrades = new Set([2530, 3040, 3042, 3121, ...supportQuestUpgrades]);
export function isCompletedItem(id, catalog) {
  const item = catalog?.[id];
  if (!item || !item.maps?.[11] || item.tags?.some(tag => tag === 'Consumable' || tag === 'Trinket')) return false;
  if (finalUpgrades.has(id)) return true;
  if (!item.gold?.purchasable || !item.from?.length) return false;
  if (item.tags?.includes('Boots')) return true;
  return !(item.into ?? []).some(next => catalog[next]?.maps?.[11] && catalog[next]?.gold?.purchasable);
}
