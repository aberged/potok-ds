import { BAIT, DASH, NET, PLAYER, RENDER, RETURN, RULES, WORLD } from './config';
import type { GameSound, SoundDetail } from './audio';
import { baitHit, baitView, baitsAt, type BaitPhase, type BaitView } from './baits';
import {
  COMBO_IDLE,
  comboActive,
  comboRemainingMs,
  comboValue,
  registerPickup,
  type ComboState,
} from './combo';
import { findPointer } from './compass';
import { canEmote, clampEmote } from './emotes';
import { canSendMessage, normalizeMessage } from './messages';
import { findAt, returnedFind, type WorldFind } from './finds';
import { PlayerFish } from './fish';
import { defaultLook, normalizeLook, type FishLook } from './looks';
import { InputController, screenAxesToWorld } from './input';
import { buildLeaderView, type LeaderEntry, type LeaderRow } from './leaderboard';
import { makeRunId } from './hof';
import {
  createPickups,
  dropOnAnchor,
  hidePickup,
  moveToFreeAnchor,
  pickupPhase,
  type ArenaPickup,
} from './pickups';
import {
  parseLiveMessage,
  sampleSnapshots,
  shortestAngleDelta,
  type LiveMsg,
  type RemoteSnapshot,
} from './protocol';
import { PotokScene } from './scene';
import {
  advancePosition,
  currentAt,
  dragBlockedSwim,
  findSpawn,
  nearestAnchor,
  pickupDistanceSquared,
  slowFactorAt,
} from './world';

export type LocalProfile = {
  id: number;
  username: string;
};

// `LeaderRow` comes from the pure leaderboard module, so the HUD ranking can be
// tested without this file (which pulls in three.js).
export type { LeaderRow };

export type HudState = {
  running: boolean;
  score: number;
  rank: number;
  players: number;
  timeMs: number;
  leaderboard: LeaderRow[];
  /** The chain of drops: how long it lasts and what it pays. */
  combo: { chain: number; multiplier: number; remainingMs: number };
  /** Time until the dash is ready again; 0 when it can fire. */
  dashReadyInMs: number;
  /** Time until another accessory can go back to the stream; 0 when it can. */
  returnReadyInMs: number;
  /** The accessory waiting on the water, or `null` between two of them. */
  find: FindHint | null;
};

/**
 * Where the find lies, as the HUD needs it: an arrow that points at it and how
 * far the fish still has to swim. A find sits somewhere in the whole arena, so
 * the chip is the only way to know it is there at all.
 */
export type FindHint = {
  /** Rotation for the HUD arrow: 0 points up the screen, positive is clockwise. */
  angle: number;
  /** Ground distance between the fish and the find, in world units. */
  distance: number;
  /** Index into `ACCESSORIES`, so the HUD can name it. */
  accessory: number;
  /** How long it is still on the water. */
  remainingMs: number;
};

export type GameOptions = {
  host: HTMLElement;
  joystickBase: HTMLElement;
  joystickKnob: HTMLElement;
  seed: number;
  send: (message: LiveMsg) => void;
  onHud: (state: HudState) => void;
  onScore: (score: number, runId: string) => void;
  onSound?: (sound: GameSound, detail?: SoundDetail) => void;
  /** The fish swam into an accessory that was lying on the water. */
  onFind?: (accessory: number) => void;
  /** The line of a fisherman took the fish; the score already paid for it. */
  onHook?: () => void;
  onError: (message: string) => void;
};

type RemotePlayer = {
  profileId: number;
  username: string;
  fish: PlayerFish;
  score: number;
  color: number;
  runId: string;
  snapshots: RemoteSnapshot[];
  lastAt: number;
  visible: boolean;
};

type LocalFish = {
  fish: PlayerFish;
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
};

type Sender = {
  profile_id: number;
  username: string;
};

function moveToward(value: number, target: number, maxDelta: number): number {
  if (value < target) {
    return Math.min(value + maxDelta, target);
  }
  return Math.max(value - maxDelta, target);
}

function pickupValue(kind: ArenaPickup['kind']): number {
  return kind === 'golden' ? RULES.goldenScore : RULES.commonScore;
}

export class PotokGame {
  private readonly options: GameOptions;
  private readonly scene: PotokScene;
  private readonly input: InputController;
  private readonly remote = new Map<number, RemotePlayer>();
  private readonly pickups: ArenaPickup[];
  private local: LocalFish | null = null;
  private localProfile: LocalProfile | null = null;
  private runId = '';
  private score = 0;
  private combo: ComboState = COMBO_IDLE;
  private look: FishLook | null = null;
  private find: WorldFind | null = null;
  private findCheckedAt = 0;
  private readonly findTaken = new Set<string>();
  /**
   * The find a return left behind: the whole room sees it, but the fish that
   * made it cannot take it back, or the points would loop.
   */
  private returned: { find: WorldFind; ownerId: number } | null = null;
  private returnedTaken = false;
  private returnedSerial = 0;
  private dashUntil = 0;
  private dashReadyAt = 0;
  private dashX = 0;
  private dashZ = 0;
  private returnReadyAt = 0;
  private running = false;
  private paused = false;
  private roomCount = 0;
  private startTime = 0;
  private lastFrame = performance.now();
  private lastSend = 0;
  private lastHud = 0;
  private lastIdleFrame = 0;
  private lastEmoteAt = 0;
  private lastMessageAt = 0;
  private hudDirty = true;
  /** Baits in the air or on the water this frame, as the schedule has them. */
  private baits: BaitView[] = [];
  /** The phase of each bait last frame, for the landing splash and sound. */
  private readonly baitPhases = new Map<string, BaitPhase>();
  /** Baits that already caught this fish, so one float cannot hook it twice. */
  private readonly hookedBaits = new Set<string>();
  private hookedUntil = 0;
  private baitSafeUntil = 0;
  /** Where the hook holds the fish, so the line can reel it to that bank. */
  private hookedAt: { x: number; z: number } | null = null;
  /** Which fisherman and float have the fish, for the reel animation. */
  private hookedFisher = -1;
  private hookedBaitId = '';

  constructor(options: GameOptions) {
    this.options = options;
    this.scene = new PotokScene(options.host, options.seed, options.onError);
    this.input = new InputController(options.joystickBase, options.joystickKnob);
    this.pickups = createPickups(this.scene.layout.pickups);
    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);
  }

  get currentRunId(): string {
    return this.runId;
  }

  get currentScore(): number {
    return this.score;
  }

  start(profile: LocalProfile): void {
    this.stop();

    const now = performance.now();
    this.localProfile = profile;
    this.runId = makeRunId();
    this.score = 0;
    this.combo = COMBO_IDLE;
    this.dashUntil = 0;
    this.dashReadyAt = 0;
    this.dashX = 0;
    this.dashZ = 0;
    this.returnReadyAt = 0;
    this.running = true;
    this.paused = false;
    this.roomCount = Math.max(this.roomCount, 1);
    this.startTime = now;
    this.lastSend = 0;
    this.lastHud = 0;
    this.lastEmoteAt = 0;
    this.lastMessageAt = 0;
    this.hudDirty = true;
    this.hookedUntil = 0;
    this.baitSafeUntil = 0;
    this.hookedAt = null;
    this.hookedFisher = -1;
    this.hookedBaitId = '';
    this.hookedBaits.clear();
    this.baitPhases.clear();

    // The find schedule is wall-clock, so a new run re-reads it from scratch.
    this.find = null;
    this.findCheckedAt = 0;
    this.findTaken.clear();
    this.clearReturned();
    this.scene.hideFind('schedule');
    this.scene.hideFind('returned');

    const spawn = findSpawn(this.scene.layout, profile.id);
    const look = this.look ?? defaultLook(profile.id);
    const fish = new PlayerFish(profile.id, profile.username, true, look);
    fish.setPosition(spawn.x, spawn.z);
    this.scene.addFish(fish);
    this.local = { fish, x: spawn.x, z: spawn.z, vx: 0, vz: 0, heading: 0 };
    this.scene.setFocus(spawn.x, spawn.z);
    this.input.attach();
    this.input.clear();

    // The drops keep their timers across runs of this page, so leaving and
    // coming straight back does not refill the arena.
    for (const drop of this.pickups) {
      if (pickupPhase(drop.awayUntil, now) === 'away') {
        this.scene.hidePickup(drop.id);
        continue;
      }

      drop.awayUntil = 0;
      this.scene.showPickup(drop.id, drop.x, drop.z);
    }

    this.sendState();
    this.emitHud(now, true);
  }

  stop(): void {
    if (!this.running && !this.local) {
      return;
    }

    this.running = false;
    this.input.detach();
    this.input.clear();

    if (this.local) {
      this.scene.removeFish(this.local.fish);
      this.local.fish.dispose();
      this.local = null;
    }

    for (const player of this.remote.values()) {
      this.scene.removeFish(player.fish);
      player.fish.dispose();
    }
    this.remote.clear();
    this.score = 0;
    this.combo = COMBO_IDLE;
    if (this.hookedBaitId) {
      this.scene.releaseBait(this.hookedFisher, this.hookedBaitId);
      this.hookedBaitId = '';
      this.hookedFisher = -1;
    }
    this.hookedUntil = 0;
    this.baitSafeUntil = 0;
    this.hookedAt = null;
    this.hookedBaits.clear();
    this.find = null;
    this.findTaken.clear();
    this.clearReturned();
    this.scene.hideFind('schedule');
    this.scene.hideFind('returned');
    this.localProfile = null;
    this.runId = '';
    this.roomCount = 0;
    this.scene.setIdle();
    this.emitHud(performance.now(), true);
  }

  setPresence(profiles: readonly { profile_id: number; username: string }[]): void {
    const present = new Set<number>();
    for (const profile of profiles) {
      present.add(profile.profile_id);

      const player = this.remote.get(profile.profile_id);
      if (player && player.username !== profile.username) {
        player.username = profile.username;
        player.fish.setName(profile.username);
      }
    }

    this.roomCount = profiles.length;

    for (const [profileId, player] of this.remote) {
      if (!present.has(profileId)) {
        this.scene.removeFish(player.fish);
        player.fish.dispose();
        this.remote.delete(profileId);
      }
    }

    this.hudDirty = true;
  }

  handleMessage(data: unknown, sender: Sender): void {
    if (!this.running || !this.localProfile || sender.profile_id === this.localProfile.id) {
      return;
    }

    const message = parseLiveMessage(data);
    if (!message) {
      return;
    }

    const now = performance.now();

    if (message.t === 's') {
      let player = this.remote.get(sender.profile_id);
      if (!player) {
        const fish = new PlayerFish(sender.profile_id, sender.username, false, {
          color: message.c,
          accessory: message.a,
        });
        fish.setPosition(message.x, message.z);
        this.scene.addFish(fish);
        player = {
          profileId: sender.profile_id,
          username: sender.username,
          fish,
          score: message.s,
          color: message.c,
          runId: message.r,
          snapshots: [],
          lastAt: now,
          visible: true,
        };
        this.remote.set(sender.profile_id, player);
      }

      if (player.runId !== message.r) {
        player.runId = message.r;
        player.snapshots = [];
        player.score = message.s;
        player.fish.setPosition(message.x, message.z);
      }

      if (sender.username && player.username !== sender.username) {
        player.username = sender.username;
        player.fish.setName(sender.username);
      }

      player.score = message.s;
      player.color = message.c;
      player.fish.setScore(message.s);
      // The look rides along with the state, so it heals itself if a message
      // was dropped.
      player.fish.setLook({ color: message.c, accessory: message.a });
      player.fish.setVisible(true);
      player.snapshots.push({ at: now, x: message.x, z: message.z, h: message.h });
      if (player.snapshots.length > 10) {
        player.snapshots.shift();
      }
      player.lastAt = now;
      player.visible = true;
      this.hudDirty = true;
      return;
    }

    if (message.t === 'e') {
      const player = this.remote.get(sender.profile_id);
      player?.fish.showEmote(message.i, now / 1000);
      return;
    }

    if (message.t === 'm') {
      // Same as an emote: a fish this client has not seen yet has nowhere to
      // put the bubble, so the message is dropped rather than queued.
      const player = this.remote.get(sender.profile_id);
      player?.fish.showMessage(message.m, now / 1000);
      return;
    }

    if (message.t === 'd') {
      const player = this.remote.get(sender.profile_id);
      if (player) {
        const position = player.fish.group.position;
        this.scene.spawnBurst(position.x, position.z, message.h, 0xc8fff4);
      }
      return;
    }

    if (message.t === 'r') {
      // A fish gave an accessory back: the find it made is the room's.
      const point = this.scene.layout.pickups[message.n];
      if (point) {
        const find = returnedFind(message.i, message.a, message.n, Date.now());
        this.returned = { find, ownerId: sender.profile_id };
        this.returnedTaken = false;
        this.scene.showFind('returned', message.a, point.x, point.z, find.expiresAt);
        this.hudDirty = true;
      }
      return;
    }

    if (message.t === 'a') {
      // Someone picked a find up: it is gone for everyone until the next one.
      if (message.s === this.find?.id) {
        this.findTaken.add(message.s);
        this.scene.hideFind('schedule');
      }

      if (message.s === this.returned?.find.id) {
        this.returnedTaken = true;
        this.scene.hideFind('returned');
      }
      return;
    }

    const drop = dropOnAnchor(this.pickups, message.a);
    if (drop && drop.awayUntil <= 0) {
      hidePickup(drop, now);
      this.scene.hidePickup(drop.id);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.scene.setPaused(paused);
    this.lastFrame = performance.now();
    if (paused) {
      this.input.clear();
    }
  }

  clearInput(): void {
    this.input.clear();
  }

  /** Recolours the local fish and tells the room on the next state message. */
  setLook(look: FishLook): void {
    this.look = normalizeLook(look);
    this.local?.fish.setLook(this.look);
    this.hudDirty = true;
    this.sendState();
  }

  /** The dash button and the keyboard both land here. */
  dash(): void {
    this.input.queueAction();
  }

  /** A finger or key that stays down keeps the dash firing on its cooldown. */
  setDashHeld(held: boolean): void {
    if (held) {
      this.input.holdAction();
    } else {
      this.input.releaseAction();
    }
  }

  /** One emote per cooldown, so a held key cannot flood the room. */
  sendEmote(index: number): void {
    if (!this.running || !this.local || !this.runId) {
      return;
    }

    const now = performance.now();
    if (!canEmote(this.lastEmoteAt, now)) {
      return;
    }

    this.lastEmoteAt = now;
    const glyph = clampEmote(index);
    this.local.fish.showEmote(glyph, now / 1000);
    this.options.send({ t: 'e', r: this.runId, i: glyph });
    this.options.onSound?.('emote');
  }

  /**
   * Puts a message above the fish and sends it to the room. `false` means it
   * did not leave: blank text, no run, or the sender is still inside the
   * cooldown, which the caller keeps the typed text for.
   */
  sendMessage(text: string): boolean {
    if (!this.running || !this.local || !this.runId) {
      return false;
    }

    const message = normalizeMessage(text);
    if (!message) {
      return false;
    }

    const now = performance.now();
    if (!canSendMessage(this.lastMessageAt, now)) {
      return false;
    }

    this.lastMessageAt = now;
    this.local.fish.showMessage(message, now / 1000);
    this.options.send({ t: 'm', r: this.runId, m: message });
    return true;
  }

  /**
   * Hands one copy of the worn accessory back to the stream: the score pays
   * `RULES.returnScore`, the copy becomes a find the whole room shares, and the
   * fish wears what the wardrobe in `main.ts` says is left. `false` when there
   * is nothing to give back or the cooldown is still running, so the caller
   * leaves its wardrobe untouched.
   */
  returnAccessory(look: FishLook): boolean {
    const worn = this.look?.accessory ?? -1;
    if (!this.running || !this.local || !this.runId || worn < 0) {
      return false;
    }

    const now = performance.now();
    if (now < this.returnReadyAt) {
      return false;
    }

    this.returnReadyAt = now + RETURN.cooldownMs;
    this.look = normalizeLook(look);
    this.local.fish.setLook(this.look);
    this.score = Math.min(WORLD.maxScore, this.score + RULES.returnScore);
    this.local.fish.setScore(this.score);
    this.hudDirty = true;
    this.options.onScore(this.score, this.runId);
    this.options.onSound?.('return');
    this.placeReturned(worn);
    this.sendState();
    return true;
  }

  /**
   * The find a return leaves behind: on the anchor closest to the fish, named
   * so that a take hides the same offer on every client.
   */
  private placeReturned(accessory: number): void {
    const local = this.local;
    if (!local) {
      return;
    }

    const layout = this.scene.layout;
    const anchor = nearestAnchor(layout, local.x, local.z);
    const point = anchor >= 0 ? layout.pickups[anchor] : null;
    if (!point) {
      return;
    }

    this.returnedSerial += 1;
    const id = `${this.runId.slice(0, 8)}:${accessory}:${this.returnedSerial}`;
    const find = returnedFind(id, accessory, anchor, Date.now());
    this.returned = { find, ownerId: this.localProfile?.id ?? 0 };
    this.returnedTaken = false;
    this.scene.showFind('returned', accessory, point.x, point.z, find.expiresAt);
    this.options.send({ t: 'r', r: this.runId, a: accessory, n: anchor, i: id });
    this.hudDirty = true;
  }

  private readonly frame = (now: number): void => {
    const delta = Math.min(Math.max((now - this.lastFrame) / 1000, 0), 0.1);
    this.lastFrame = now;

    // The fishermen cast on the start screen too, so the schedule is read even
    // while nobody plays; the hook itself only matters inside a run.
    if (!this.paused) {
      this.refreshBaits();
    }

    if (this.running && !this.paused) {
      this.updateGame(delta, now);
    }

    // On the start screen the arena only drifts, so it does not need every
    // frame: a slow tick keeps the GPU quiet until somebody plays.
    if (!this.running && now - this.lastIdleFrame < 1000 / RENDER.idleFps) {
      requestAnimationFrame(this.frame);
      return;
    }

    this.lastIdleFrame = now;
    this.scene.update(delta, now / 1000);
    this.scene.render();

    if (this.hudDirty || now - this.lastHud > 180) {
      this.emitHud(now, this.hudDirty);
    }

    requestAnimationFrame(this.frame);
  };

  private updateGame(delta: number, now: number): void {
    if (!this.local) {
      return;
    }

    const axes = this.input.getAxes();
    const direction = screenAxesToWorld(axes.x, axes.y);
    const desiredVx = direction.x * PLAYER.maxSpeed;
    const desiredVz = direction.z * PLAYER.maxSpeed;
    const local = this.local;

    // A float can take the fish before it paddles away this frame.
    this.checkBaits(local, now);
    const hooked = now < this.hookedUntil;

    // A held key or button asks again every frame, and the cooldown inside
    // `tryDash` decides when that turns into a dash. A fish on the hook cannot
    // dash out of it.
    if (!hooked && (this.input.takeAction() || this.input.isActionHeld())) {
      this.tryDash(direction, now);
    }

    const dashing = now < this.dashUntil;

    if (hooked) {
      // The line holds the fish: it keeps no paddle speed of its own.
      const damp = Math.exp(-PLAYER.drag * 3 * delta);
      local.vx *= damp;
      local.vz *= damp;
    } else if (Math.hypot(axes.x, axes.y) > 0.03) {
      local.vx = moveToward(local.vx, desiredVx, PLAYER.acceleration * delta);
      local.vz = moveToward(local.vz, desiredVz, PLAYER.acceleration * delta);
    } else {
      const damp = Math.exp(-PLAYER.drag * delta);
      local.vx *= damp;
      local.vz *= damp;
    }

    // Swimming and the stream are added apart: the stream keeps pushing while
    // the fish stops paddling, and a lily pad only drags on the paddling.
    const layout = this.scene.layout;
    const flow = currentAt(layout, local.x, local.z);
    const slow = slowFactorAt(layout, local.x, local.z);
    let driftX = local.vx * slow + flow.x;
    let driftZ = local.vz * slow + flow.z;
    if (dashing) {
      // A dash replaces the paddling for its moment; the stream still carries.
      driftX = this.dashX * DASH.speed + flow.x;
      driftZ = this.dashZ * DASH.speed + flow.z;
    }
    if (hooked) {
      // The line hauls the fish toward the bank of the fisherman that took it;
      // the stream is ignored for the moment, but rocks still stop it.
      const bank = local.x >= 0 ? 1 : -1;
      const baitZ = this.hookedAt?.z ?? local.z;
      const pullZ = Math.max(-1, Math.min(1, (baitZ - local.z) * 0.3));
      driftX = bank * BAIT.pullSpeed;
      driftZ = pullZ * BAIT.pullSpeed;
    }
    const drift = Math.hypot(driftX, driftZ);
    // The stream never carries a fish faster than the drift limit; a dash may.
    if (!dashing && drift > RULES.maxDriftSpeed) {
      const scale = RULES.maxDriftSpeed / drift;
      driftX *= scale;
      driftZ *= scale;
    }

    // A long step (a dash, or a frame that arrived late) is walked in pieces,
    // so the endpoint cannot land on the far side of a rock.
    const moved = advancePosition(
      local.x,
      local.z,
      driftX,
      driftZ,
      delta,
      WORLD.fishRadius,
      layout.rocks,
    );

    // Only the axis that was stopped loses speed, and only when the fish was
    // swimming into it; a stream pushing a fish onto a bank must not pin it.
    local.vx = dragBlockedSwim(local.vx, driftX, moved.blockedX);
    local.vz = dragBlockedSwim(local.vz, driftZ, moved.blockedZ);

    local.x = moved.x;
    local.z = moved.z;

    const speed = Math.hypot(driftX, driftZ);
    if (speed > 0.35) {
      const targetHeading = Math.atan2(driftX, driftZ);
      const turn = Math.min(1, PLAYER.turnSpeed * delta);
      local.heading += shortestAngleDelta(local.heading, targetHeading) * turn;
    }

    local.fish.setPosition(local.x, local.z);
    local.fish.setHeading(local.heading);
    local.fish.setScore(this.score);
    local.fish.update(now / 1000, speed);

    // The float rides with the hooked fish and is reeled out when it is free.
    if (hooked) {
      this.scene.reelBait(this.hookedFisher, this.hookedBaitId, local.x, local.z);
    } else if (this.hookedBaitId) {
      this.scene.releaseBait(this.hookedFisher, this.hookedBaitId);
      this.hookedBaitId = '';
      this.hookedFisher = -1;
    }

    this.scene.setFocus(local.x + driftX * 0.14, local.z + driftZ * 0.14);

    this.refreshFind(now);
    this.refreshReturned();

    for (const drop of this.pickups) {
      const phase = pickupPhase(drop.awayUntil, now);
      if (phase === 'away') {
        continue;
      }

      if (phase === 'back') {
        // It comes back on another anchor, so a fish parked on the old spot
        // gains nothing; every anchor of the world is clear of rocks.
        drop.awayUntil = 0;
        moveToFreeAnchor(this.pickups, drop, this.scene.layout.pickups, Math.random);
        this.scene.showPickup(drop.id, drop.x, drop.z);
      }

      const distance = pickupDistanceSquared(local.x, local.z, drop);
      const hitRadius = WORLD.pickupRadius + WORLD.fishRadius + drop.scale * 0.25;
      if (distance <= hitRadius * hitRadius) {
        this.collectPickup(drop, now);
      }
    }

    // Both offers on the water can be taken: the scheduled find and a returned
    // one, whichever the fish swims into.
    this.checkFinds(local);

    for (const player of this.remote.values()) {
      const stale = now - player.lastAt > NET.staleMs;
      if (stale) {
        if (player.visible) {
          player.visible = false;
          player.fish.setVisible(false);
          this.hudDirty = true;
        }
        continue;
      }

      const sampled = sampleSnapshots(player.snapshots, now - NET.interpolationMs);
      if (!sampled) {
        continue;
      }

      player.fish.setPosition(sampled.x, sampled.z);
      player.fish.setHeading(sampled.h);
      player.fish.setScore(player.score);
      const previous = player.snapshots[player.snapshots.length - 2];
      const latest = player.snapshots[player.snapshots.length - 1];
      // Messages can be dropped, so the tail wag follows the gap between the
      // two snapshots rather than the nominal state rate.
      const stepSeconds = previous && latest ? (latest.at - previous.at) / 1000 : 0;
      const moveSpeed =
        previous && latest && stepSeconds > 0
          ? Math.hypot(latest.x - previous.x, latest.z - previous.z) / stepSeconds
          : 0;
      player.fish.update(now / 1000, moveSpeed);
    }

    if (this.lastSend === 0 || now - this.lastSend >= 1000 / NET.stateHz) {
      this.sendState();
      this.lastSend = now;
    }

    // The chain lapses on its own, and the chip in the HUD has to go with it.
    if (this.combo.chain > 0 && !comboActive(this.combo, now)) {
      this.combo = COMBO_IDLE;
      this.hudDirty = true;
    }
  }

  private tryDash(direction: { x: number; z: number }, now: number): void {
    if (!this.local || !this.runId || now < this.dashReadyAt) {
      return;
    }

    // A dash follows the stick when it is pushed, otherwise the way the fish looks.
    const aimed = Math.hypot(direction.x, direction.z) > 0.01;
    const heading = aimed ? Math.atan2(direction.x, direction.z) : this.local.heading;
    this.dashX = Math.sin(heading);
    this.dashZ = Math.cos(heading);
    this.dashUntil = now + DASH.durationMs;
    this.dashReadyAt = now + DASH.cooldownMs;
    this.local.heading = heading;
    this.scene.spawnBurst(this.local.x, this.local.z, heading, 0xffe4a1);
    this.options.send({ t: 'd', r: this.runId, h: heading });
    this.options.onSound?.('dash');
    this.hudDirty = true;
  }

  /**
   * Reads the cast schedule of the world and hands it to the scene. The
   * schedule is the same on every client, so a float that lands here lands
   * there too; the splash and the quiet sound of it are local.
   */
  private refreshBaits(): void {
    const wall = Date.now();
    const views: BaitView[] = [];
    for (const bait of baitsAt(this.scene.layout, wall)) {
      const view = baitView(bait, wall);
      if (view) {
        views.push(view);
      }
    }

    this.baits = views;
    this.scene.setBaits(views);

    const alive = new Set<string>();
    for (const view of views) {
      alive.add(view.id);
      const previous = this.baitPhases.get(view.id);
      if (previous === view.phase) {
        continue;
      }

      this.baitPhases.set(view.id, view.phase);
      if (view.phase !== 'float' || previous !== 'cast' || !this.running || this.paused) {
        continue;
      }

      // A bait just hit the water: a splash, and a soft sound for fish nearby.
      this.scene.spawnBurst(view.x, view.z, 0, 0x9fe8ff);
      const local = this.local;
      if (local && Math.hypot(local.x - view.x, local.z - view.z) < 26) {
        this.options.onSound?.('bait');
      }
    }

    // Only the casts still around have to be remembered: a long run would
    // otherwise collect every window of the session.
    for (const id of this.baitPhases.keys()) {
      if (!alive.has(id)) {
        this.baitPhases.delete(id);
      }
    }
    for (const id of this.hookedBaits) {
      if (!alive.has(id)) {
        this.hookedBaits.delete(id);
      }
    }
  }

  /**
   * Picks up the find that is on the water right now. The schedule is the same
   * on every client, so the id in the message names the same offer for all.
   */
  private refreshFind(now: number): void {
    if (now - this.findCheckedAt < 500) {
      return;
    }
    this.findCheckedAt = now;

    const layout = this.scene.layout;
    const next = findAt(layout.seed, Date.now(), layout.pickups.length);
    if (next?.id === this.find?.id) {
      return;
    }

    this.find = next;
    this.findTaken.clear();

    if (!next) {
      this.scene.hideFind('schedule');
      return;
    }

    const anchor = layout.pickups[next.anchor];
    if (!anchor) {
      this.scene.hideFind('schedule');
      return;
    }

    this.scene.showFind('schedule', next.accessory, anchor.x, anchor.z, next.expiresAt);
    this.hudDirty = true;
  }

  /** The find the fish is swimming into right now, of either slot. */
  private checkFinds(local: LocalFish): void {
    const layout = this.scene.layout;
    const wall = Date.now();
    const hitRadius = WORLD.pickupRadius + WORLD.fishRadius + 0.35;

    const schedule = this.find;
    if (schedule && !this.findTaken.has(schedule.id) && wall < schedule.expiresAt) {
      const anchor = layout.pickups[schedule.anchor];
      if (anchor && pickupDistanceSquared(local.x, local.z, anchor) <= hitRadius * hitRadius) {
        this.collectFind(schedule);
      }
    }

    const returned = this.returned;
    // The fish that gave the copy back cannot take its own find again, or the
    // points of a return would loop straight back into the wardrobe.
    if (
      returned &&
      !this.returnedTaken &&
      returned.ownerId !== this.localProfile?.id &&
      wall < returned.find.expiresAt
    ) {
      const anchor = layout.pickups[returned.find.anchor];
      if (anchor && pickupDistanceSquared(local.x, local.z, anchor) <= hitRadius * hitRadius) {
        this.collectFind(returned.find);
      }
    }
  }

  /**
   * The bait the fish is swimming into right now. One bait can take a fish
   * once, and a fish that just came off the hook gets a moment of immunity.
   */
  private checkBaits(local: LocalFish, now: number): void {
    if (!this.runId || now < this.baitSafeUntil || now < this.hookedUntil) {
      return;
    }

    for (const view of this.baits) {
      if (view.phase !== 'float' || this.hookedBaits.has(view.id)) {
        continue;
      }

      if (baitHit(local.x, local.z, view)) {
        this.getHooked(view, local, now);
        return;
      }
    }
  }

  /**
   * Pays for a bait: the score drops by `RULES.baitPenalty`, the chain breaks
   * and the line reels the fish toward its bank for `BAIT.hookedMs`.
   */
  private getHooked(view: BaitView, local: LocalFish, now: number): void {
    this.hookedBaits.add(view.id);
    this.hookedUntil = now + BAIT.hookedMs;
    this.baitSafeUntil = now + BAIT.hookedMs + BAIT.immunityMs;
    this.hookedAt = { x: view.x, z: view.z };
    this.hookedFisher = view.fisher;
    this.hookedBaitId = view.id;
    this.scene.reelBait(view.fisher, view.id, local.x, local.z);
    this.combo = COMBO_IDLE;
    this.score = Math.max(0, this.score - RULES.baitPenalty);
    local.fish.setScore(this.score);
    local.fish.setHooked(now / 1000, BAIT.hookedMs);
    this.scene.spawnBurst(local.x, local.z, 0, 0xffb27a);
    this.options.onSound?.('hook');
    this.options.onHook?.();
    this.options.onScore(this.score, this.runId);
    this.hudDirty = true;
    this.sendState();
  }

  /** Forgets a returned find once it was taken or has run out. */
  private refreshReturned(): void {
    const returned = this.returned;
    if (!returned) {
      return;
    }

    if (this.returnedTaken || Date.now() >= returned.find.expiresAt) {
      this.clearReturned();
      this.scene.hideFind('returned');
      this.hudDirty = true;
    }
  }

  private clearReturned(): void {
    this.returned = null;
    this.returnedTaken = false;
  }

  private collectFind(find: WorldFind): void {
    // A find is named by its slot, so a take hides the same offer everywhere.
    if (this.returned?.find.id === find.id) {
      this.returnedTaken = true;
      this.scene.hideFind('returned');
    } else {
      this.findTaken.add(find.id);
      this.scene.hideFind('schedule');
    }

    this.hudDirty = true;
    this.options.onFind?.(find.accessory);
    this.options.onSound?.('find');
    // A find only fills the wardrobe; the score pays for giving a copy back.
    this.options.send({ t: 'a', r: this.runId, s: find.id });
  }

  /**
   * The nearest offer the HUD pointer can name, or `null` when nothing is on
   * the water. A returned find is skipped for the fish that made it, because
   * that fish cannot take it back.
   */
  private findHint(): FindHint | null {
    const local = this.local;
    if (!local) {
      return null;
    }

    const wall = Date.now();
    const candidates: WorldFind[] = [];

    const schedule = this.find;
    if (schedule && !this.findTaken.has(schedule.id)) {
      candidates.push(schedule);
    }

    const returned = this.returned;
    if (returned && !this.returnedTaken && returned.ownerId !== this.localProfile?.id) {
      candidates.push(returned.find);
    }

    let best: FindHint | null = null;
    for (const find of candidates) {
      const remainingMs = find.expiresAt - wall;
      const anchor = this.scene.layout.pickups[find.anchor];
      if (remainingMs <= 0 || !anchor) {
        continue;
      }

      const pointer = findPointer({ x: local.x, z: local.z }, anchor);
      if (best && best.distance <= pointer.distance) {
        continue;
      }

      best = {
        angle: pointer.angle,
        distance: pointer.distance,
        accessory: find.accessory,
        remainingMs,
      };
    }

    return best;
  }

  private collectPickup(drop: ArenaPickup, now: number): void {
    hidePickup(drop, now);
    this.scene.hidePickup(drop.id);
    this.combo = registerPickup(this.combo, now);
    const gained = comboValue(pickupValue(drop.kind), this.combo.multiplier);
    this.score = Math.min(WORLD.maxScore, this.score + gained);
    this.local?.fish.setScore(this.score);
    this.hudDirty = true;
    this.options.onScore(this.score, this.runId);
    this.options.onSound?.(drop.kind === 'golden' ? 'golden' : 'pickup', {
      chain: this.combo.chain,
    });
    // The index names the anchor that was emptied: drops move between anchors.
    this.options.send({ t: 'k', r: this.runId, a: drop.anchor });
    this.sendState();
  }

  private sendState(): void {
    if (!this.running || !this.local || !this.runId) {
      return;
    }

    this.options.send({
      t: 's',
      r: this.runId,
      x: this.local.x,
      z: this.local.z,
      h: this.local.heading,
      s: this.score,
      c: this.look?.color ?? 0,
      a: this.look?.accessory ?? -1,
    });
  }

  private emitHud(now: number, force = false): void {
    if (!this.running || !this.localProfile) {
      if (force) {
        this.options.onHud({
          running: false,
          score: 0,
          rank: 0,
          players: 0,
          timeMs: 0,
          leaderboard: [],
          combo: { chain: 0, multiplier: 1, remainingMs: 0 },
          dashReadyInMs: 0,
          returnReadyInMs: 0,
          find: null,
        });
      }
      return;
    }

    if (!force && now - this.lastHud < 180) {
      return;
    }

    const others: LeaderEntry[] = [];
    for (const player of this.remote.values()) {
      others.push({
        profileId: player.profileId,
        username: player.username,
        score: player.score,
        color: player.color,
      });
    }

    const leader = buildLeaderView(
      {
        profileId: this.localProfile.id,
        username: this.localProfile.username,
        score: this.score,
        color: this.look?.color ?? 0,
      },
      others,
    );

    this.options.onHud({
      running: true,
      score: this.score,
      rank: leader.rank,
      players: Math.max(this.roomCount, leader.total),
      timeMs: now - this.startTime,
      leaderboard: leader.rows,
      combo: {
        chain: this.combo.chain,
        multiplier: this.combo.multiplier,
        remainingMs: comboRemainingMs(this.combo, now),
      },
      dashReadyInMs: Math.max(0, this.dashReadyAt - now),
      returnReadyInMs: Math.max(0, this.returnReadyAt - now),
      find: this.findHint(),
    });
    this.lastHud = now;
    this.hudDirty = false;
  }
}
