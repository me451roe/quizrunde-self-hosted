// Shared visual/audio timing: third place, second place, then the winner.
export const FINALE = Object.freeze({ first: .8, gap: 1.8, celebration: .7 });
export function revealTime(rank, count) {
  return FINALE.first + (Math.min(3, count) - rank) * FINALE.gap;
}
export function celebrationTime(count) {
  return revealTime(1, count) + FINALE.celebration;
}
