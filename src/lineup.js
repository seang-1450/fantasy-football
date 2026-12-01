// Lineup helpers: who can fill which slot, and the best possible ("perfect") lineup.

const NON_STARTING = new Set(["BN", "IR", "IR+", "NA"]);
export const isStarter = (p) => !NON_STARTING.has(p.selected);

const FLEX = {
  "W/R/T": ["WR", "RB", "TE"],
  "W/R": ["WR", "RB"],
  "W/T": ["WR", "TE"],
  "Q/W/R/T": ["QB", "WR", "RB", "TE"],
  FLEX: ["WR", "RB", "TE"],
};

/** Yahoo lists flex slots inside a player's eligible positions; fall back to position rules. */
export function canFill(player, slot) {
  if (player.eligible?.length) return player.eligible.includes(slot);
  return slot === player.position || (FLEX[slot] ?? []).includes(player.position);
}

/** Expand [{position:"RB",count:2}] into ["RB","RB"], dropping bench/IR slots. */
export function startingSlots(rosterSlots) {
  return rosterSlots
    .filter((s) => !NON_STARTING.has(s.position))
    .flatMap((s) => Array(s.count).fill(s.position));
}

/**
 * Best lineup for the given points. Players are added highest-first and kept if a valid
 * slot assignment still exists (augmenting-path matching). For this kind of structure
 * that greedy is optimal. Players parked on IR can't start, so they're excluded.
 */
export function perfectLineup(players, rosterSlots) {
  const slots = startingSlots(rosterSlots);
  const pool = players
    .filter((p) => p.selected !== "IR" && p.selected !== "IR+" && p.selected !== "NA")
    .sort((a, b) => b.points - a.points);
  const slotOwner = Array(slots.length).fill(null); // slot index -> pool index

  const tryAssign = (pi, seen) => {
    for (let s = 0; s < slots.length; s++) {
      if (seen.has(s) || !canFill(pool[pi], slots[s])) continue;
      seen.add(s);
      if (slotOwner[s] === null || tryAssign(slotOwner[s], seen)) {
        slotOwner[s] = pi;
        return true;
      }
    }
    return false;
  };
  pool.forEach((_, pi) => tryAssign(pi, new Set()));

  const lineup = slots.map((slot, s) => ({ slot, player: slotOwner[s] === null ? null : pool[slotOwner[s]] }));
  const score = lineup.reduce((sum, l) => sum + (l.player?.points ?? 0), 0);
  return { score, lineup };
}
