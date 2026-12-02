// A season history file: each finished week's lineups and points, plus every transaction seen so far.
// The connector only returns a league's newest ~100 moves and has no past-week points, so history is
// built up one week at a time; each run reads the previous file, adds its week, and writes it back.
import { isStarter } from "./lineup.js";

export const newHistory = (leagueKey) => ({ version: 1, leagueKey, weeks: {}, transactions: [] });

/** Yahoo fantasy week number for a unix-seconds timestamp (weeks run Tue-Mon; week1Start is a Tuesday). */
export function weekOfTimestamp(seconds, week1Start = "2026-09-08") {
  const start = Date.parse(`${week1Start}T00:00:00Z`);
  return Math.floor((seconds * 1000 - start) / (7 * 86400e3)) + 1;
}

/**
 * Returns a new history with `raw`'s week (lineups, points) added or replaced, and `raw`'s transactions merged
 * in (deduplicated by key). `raw` is the object adaptLeagueLoom() returns.
 */
export function addWeek(history, raw, { week1Start } = {}) {
  const h = structuredClone(history ?? newHistory(raw.leagueKey));
  const teamInfo = new Map(raw.teams.map((t) => [t.key, t]));
  const scores = new Map(raw.matchups.flatMap((m) => m.teams.map((t) => [t.key, t.points])));

  const teams = {};
  for (const [key, roster] of Object.entries(raw.rosters)) {
    const info = teamInfo.get(key);
    teams[key] = {
      name: info?.name ?? roster.teamName,
      manager: info?.manager ?? null,
      points: scores.get(key) ?? null,
      lineup: roster.players.map((p) => ({
        id: p.key, name: p.name, position: p.position, slot: p.selected, starter: isStarter(p),
        points: p.points ?? null, projected: p.projected ?? null,
      })),
    };
  }
  h.weeks[String(raw.week)] = { teams };

  const have = new Set(h.transactions.map((t) => t.key));
  for (const t of raw.transactions) {
    if (have.has(t.key)) continue;
    h.transactions.push({
      key: t.key, type: t.type, status: t.status, timestamp: t.timestamp,
      week: weekOfTimestamp(t.timestamp, week1Start), faab: t.faab,
      players: t.players.map((p) => ({
        id: p.key, name: p.name, position: p.position, action: p.action,
        fromTeamKey: p.fromTeamKey ?? null, fromTeam: p.fromTeam ?? null,
        toTeamKey: p.toTeamKey ?? null, toTeam: p.toTeam ?? null,
      })),
    });
  }
  h.transactions.sort((a, b) => a.timestamp - b.timestamp);
  return h;
}

export const weeksIn = (history) => Object.keys(history?.weeks ?? {}).map(Number).sort((a, b) => a - b);
