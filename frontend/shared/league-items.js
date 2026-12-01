// Lists support quest upgrades and checks if an item is complete.
// Used by the draft recommendations and item performance tables.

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
