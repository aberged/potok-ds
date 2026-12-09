// Rows for the HUD leaderboard. Kept apart from `game.ts` so the ranking can be
// tested without a renderer, a canvas or a clock.

export type LeaderRow = {
  profileId: number;
  username: string;
  score: number;
  /** Colour the player chose, an index into `LOOK.palette`. */
  color: number;
  self: boolean;
};

export type LeaderEntry = {
  profileId: number;
  username: string;
  score: number;
  color: number;
};

export type LeaderView = {
  /** At most `limit` rows; the viewer's own is added when it falls out. */
  rows: LeaderRow[];
  /** The viewer's place among everyone in the room, counted from 1. */
  rank: number;
  /** Everyone in the room, whether shown or not. */
  total: number;
};

/** How many rows the HUD lists before trimming. */
export const LEADER_ROWS = 10;

export function buildLeaderView(
  self: LeaderEntry,
  others: Iterable<LeaderEntry>,
  limit: number = LEADER_ROWS,
): LeaderView {
  const rows: LeaderRow[] = [
    { profileId: self.profileId, username: self.username, score: self.score, color: self.color, self: true },
  ];

  for (const other of others) {
    rows.push({
      profileId: other.profileId,
      username: other.username,
      score: other.score,
      color: other.color,
      self: false,
    });
  }

  rows.sort((left, right) => right.score - left.score || left.username.localeCompare(right.username));

  const rank = rows.findIndex((row) => row.self) + 1;
  const visible = rows.slice(0, limit);
  const mine = rows[rank - 1];
  if (mine && rank > limit) {
    visible.push(mine);
  }

  return { rows: visible, rank, total: rows.length };
}
