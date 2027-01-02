// Allocate the field before sorting by qualifying time. The first six
// opponents in a GT race complement the player's car. Each further group
// of seven has one of each model, including when the field fills offline.
export function rivalModel(player, index) {
  if (!Number.isInteger(player) || player < 1 || player > 8) return 0;
  if (player === 1) return 1;
  return 2 + (player - 2 + index + 1) % 7;
}
