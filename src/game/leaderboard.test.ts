import { describe, expect, it } from 'vitest';
import { buildLeaderView, type LeaderEntry } from './leaderboard';

const ana: LeaderEntry = { profileId: 1, username: 'Ana', score: 12, color: 0 };
const boris: LeaderEntry = { profileId: 2, username: 'Boris', score: 30, color: 3 };
const ceca: LeaderEntry = { profileId: 3, username: 'Ceca', score: 12, color: 7 };

describe('buildLeaderView', () => {
  it('ranks the viewer among everyone and puts the best score first', () => {
    const view = buildLeaderView(ana, [boris, ceca]);

    expect(view.rank).toBe(2);
    expect(view.total).toBe(3);
    expect(view.rows.map((row) => `${row.username}:${row.score}:${row.self}`)).toEqual([
      'Boris:30:false',
      'Ana:12:true',
      'Ceca:12:false',
    ]);
  });

  it('orders equal scores by name', () => {
    const view = buildLeaderView(boris, [ceca, ana]);
    expect(view.rows.map((row) => row.username)).toEqual(['Boris', 'Ana', 'Ceca']);
  });

  it('adds the viewer below a full list, but counts everyone', () => {
    const others: LeaderEntry[] = [1, 2, 3, 4].map((index) => ({
      profileId: 10 + index,
      username: `Igrac${index}`,
      score: 100 + index,
      color: index,
    }));

    const view = buildLeaderView({ profileId: 99, username: 'Ti', score: 1, color: 2 }, others, 2);

    expect(view.rank).toBe(5);
    expect(view.total).toBe(5);
    expect(view.rows.map((row) => row.username)).toEqual(['Igrac4', 'Igrac3', 'Ti']);
    expect(view.rows[2]?.self).toBe(true);
    expect(view.rows[2]?.color).toBe(2);
  });

  it('handles an empty room', () => {
    const view = buildLeaderView(ana, []);
    expect(view.rank).toBe(1);
    expect(view.total).toBe(1);
    expect(view.rows).toEqual([{ profileId: 1, username: 'Ana', score: 12, color: 0, self: true }]);
  });
});
