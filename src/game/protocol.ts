import { ACCESSORY, EMOTE, LOOK, WORLD } from './config';
import { normalizeMessage } from './messages';

export type LiveStateMessage = {
  t: 's';
  r: string;
  x: number;
  z: number;
  h: number;
  s: number;
  /** Colour of the fish, an index into `LOOK.palette`. */
  c: number;
  /** Worn accessory, an index into `ACCESSORIES`; `-1` for none. */
  a: number;
};

export type LiveTakeMessage = {
  t: 'k';
  r: string;
  a: number;
};

export type LiveEmoteMessage = {
  t: 'e';
  r: string;
  /** Index into the shared palette. */
  i: number;
};

export type LiveDashMessage = {
  t: 'd';
  r: string;
  h: number;
};

export type LiveFindMessage = {
  t: 'a';
  r: string;
  /** Slot of the find that was picked up, as `<bucket>:<accessory>`. */
  s: string;
};

/**
 * A fish gave an accessory back to the stream: the whole room gets the find it
 * made, at the anchor the sender picked.
 */
export type LiveReturnMessage = {
  t: 'r';
  r: string;
  /** Index into `ACCESSORIES`. */
  a: number;
  /** Index into `WorldLayout.pickups`, where the find went back. */
  n: number;
  /** Name of the offer, so a take hides the same find on every client. */
  i: string;
};

export type LiveSayMessage = {
  t: 'm';
  r: string;
  /** The text, already cleaned and capped to `MESSAGE.maxLength`. */
  m: string;
};

export type LiveMsg =
  | LiveStateMessage
  | LiveTakeMessage
  | LiveEmoteMessage
  | LiveDashMessage
  | LiveFindMessage
  | LiveReturnMessage
  | LiveSayMessage;

export type RemoteSnapshot = {
  at: number;
  x: number;
  z: number;
  h: number;
};

export type SampledPosition = {
  x: number;
  z: number;
  h: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeHeading(value: number): number {
  const turn = Math.PI * 2;
  return ((value % turn) + turn) % turn;
}

export function shortestAngleDelta(from: number, to: number): number {
  const turn = Math.PI * 2;
  return ((((to - from + Math.PI) % turn) + turn) % turn) - Math.PI;
}

export function lerpAngle(from: number, to: number, alpha: number): number {
  return normalizeHeading(from + shortestAngleDelta(from, to) * alpha);
}

export function parseLiveMessage(value: unknown): LiveMsg | null {
  if (!isRecord(value)) {
    return null;
  }

  const runId = value.r;
  if (typeof runId !== 'string' || runId.length < 1 || runId.length > 64) {
    return null;
  }

  if (value.t === 's') {
    if (!finiteNumber(value.x) || !finiteNumber(value.z) || !finiteNumber(value.h) || !finiteNumber(value.s)) {
      return null;
    }

    return {
      t: 's',
      r: runId,
      x: clamp(value.x, -WORLD.playX - 2, WORLD.playX + 2),
      z: clamp(value.z, -WORLD.playZ - 2, WORLD.playZ + 2),
      h: normalizeHeading(value.h),
      s: Math.round(clamp(value.s, 0, WORLD.maxScore)),
      // An older client sends neither field; the first colour and no hat are
      // a sensible stand-in.
      c: finiteNumber(value.c) ? Math.round(clamp(value.c, 0, LOOK.palette.length - 1)) : 0,
      a: finiteNumber(value.a) ? Math.round(clamp(value.a, -1, ACCESSORY.count - 1)) : -1,
    };
  }

  if (value.t === 'k') {
    if (!finiteNumber(value.a)) {
      return null;
    }

    return {
      t: 'k',
      r: runId,
      a: Math.round(clamp(value.a, 0, 63)),
    };
  }

  if (value.t === 'e') {
    if (!finiteNumber(value.i)) {
      return null;
    }

    return {
      t: 'e',
      r: runId,
      i: Math.round(clamp(value.i, 0, EMOTE.count - 1)),
    };
  }

  if (value.t === 'd') {
    if (!finiteNumber(value.h)) {
      return null;
    }

    return {
      t: 'd',
      r: runId,
      h: normalizeHeading(value.h),
    };
  }

  if (value.t === 'm') {
    if (typeof value.m !== 'string') {
      return null;
    }

    // A message of pure whitespace has nothing to put in a bubble.
    const text = normalizeMessage(value.m);
    if (!text) {
      return null;
    }

    return {
      t: 'm',
      r: runId,
      m: text,
    };
  }

  if (value.t === 'a') {
    if (typeof value.s !== 'string' || value.s.length < 1 || value.s.length > 64) {
      return null;
    }

    return {
      t: 'a',
      r: runId,
      s: value.s,
    };
  }

  if (value.t === 'r') {
    if (!finiteNumber(value.a) || !finiteNumber(value.n)) {
      return null;
    }

    if (typeof value.i !== 'string' || value.i.length < 1 || value.i.length > 64) {
      return null;
    }

    return {
      t: 'r',
      r: runId,
      a: Math.round(clamp(value.a, 0, ACCESSORY.count - 1)),
      n: Math.round(clamp(value.n, 0, 63)),
      i: value.i,
    };
  }

  return null;
}

export function sampleSnapshots(
  snapshots: readonly RemoteSnapshot[],
  renderAt: number,
): SampledPosition | null {
  if (snapshots.length === 0) {
    return null;
  }

  const first = snapshots[0];
  const last = snapshots[snapshots.length - 1];
  if (!first || !last) {
    return null;
  }

  if (renderAt <= first.at) {
    return { x: first.x, z: first.z, h: first.h };
  }

  if (renderAt >= last.at) {
    return { x: last.x, z: last.z, h: last.h };
  }

  for (let index = 1; index < snapshots.length; index += 1) {
    const after = snapshots[index];
    const before = snapshots[index - 1];
    if (!after || !before || renderAt > after.at) {
      continue;
    }

    const span = after.at - before.at;
    const alpha = span > 0 ? (renderAt - before.at) / span : 1;
    return {
      x: before.x + (after.x - before.x) * alpha,
      z: before.z + (after.z - before.z) * alpha,
      h: lerpAngle(before.h, after.h, alpha),
    };
  }

  return { x: last.x, z: last.z, h: last.h };
}
