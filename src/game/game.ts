import { NET, PLAYER, RENDER, RULES, WORLD } from './config';
import { PlayerFish } from './fish';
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
import { findSpawn, pickupDistanceSquared, resolvePosition } from './world';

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
};

export type GameOptions = {
  host: HTMLElement;
  joystickBase: HTMLElement;
  joystickKnob: HTMLElement;
  seed: number;
  send: (message: LiveMsg) => void;
  onHud: (state: HudState) => void;
  onScore: (score: number, runId: string) => void;
  onError: (message: string) => void;
};

type RemotePlayer = {
  profileId: number;
  username: string;
  fish: PlayerFish;
  score: number;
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
  private running = false;
  private paused = false;
  private roomCount = 0;
  private startTime = 0;
  private lastFrame = performance.now();
  private lastSend = 0;
  private lastHud = 0;
  private lastIdleFrame = 0;
  private hudDirty = true;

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
    this.running = true;
    this.paused = false;
    this.roomCount = Math.max(this.roomCount, 1);
    this.startTime = now;
    this.lastSend = 0;
    this.lastHud = 0;
    this.hudDirty = true;

    const spawn = findSpawn(this.scene.layout, profile.id);
    const fish = new PlayerFish(profile.id, profile.username, true);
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
        const fish = new PlayerFish(sender.profile_id, sender.username, false);
        fish.setPosition(message.x, message.z);
        this.scene.addFish(fish);
        player = {
          profileId: sender.profile_id,
          username: sender.username,
          fish,
          score: message.s,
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
      player.fish.setScore(message.s);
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

  private readonly frame = (now: number): void => {
    const delta = Math.min(Math.max((now - this.lastFrame) / 1000, 0), 0.1);
    this.lastFrame = now;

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

    if (Math.hypot(axes.x, axes.y) > 0.03) {
      local.vx = moveToward(local.vx, desiredVx, PLAYER.acceleration * delta);
      local.vz = moveToward(local.vz, desiredVz, PLAYER.acceleration * delta);
    } else {
      const damp = Math.exp(-PLAYER.drag * delta);
      local.vx *= damp;
      local.vz *= damp;
    }

    const requestedX = local.x + local.vx * delta;
    const requestedZ = local.z + local.vz * delta;
    const resolved = resolvePosition(requestedX, requestedZ, WORLD.fishRadius, this.scene.layout.rocks);

    if (Math.abs(resolved.x - requestedX) > 0.001) {
      local.vx *= 0.28;
    }
    if (Math.abs(resolved.z - requestedZ) > 0.001) {
      local.vz *= 0.28;
    }

    local.x = resolved.x;
    local.z = resolved.z;

    const speed = Math.hypot(local.vx, local.vz);
    if (speed > 0.35) {
      const targetHeading = Math.atan2(local.vx, local.vz);
      const turn = Math.min(1, PLAYER.turnSpeed * delta);
      local.heading += shortestAngleDelta(local.heading, targetHeading) * turn;
    }

    local.fish.setPosition(local.x, local.z);
    local.fish.setHeading(local.heading);
    local.fish.setScore(this.score);
    local.fish.update(now / 1000, speed);

    this.scene.setFocus(local.x + local.vx * 0.14, local.z + local.vz * 0.14);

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
  }

  private collectPickup(drop: ArenaPickup, now: number): void {
    hidePickup(drop, now);
    this.scene.hidePickup(drop.id);
    this.score = Math.min(WORLD.maxScore, this.score + pickupValue(drop.kind));
    this.local?.fish.setScore(this.score);
    this.hudDirty = true;
    this.options.onScore(this.score, this.runId);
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
      });
    }

    const leader = buildLeaderView(
      { profileId: this.localProfile.id, username: this.localProfile.username, score: this.score },
      others,
    );

    this.options.onHud({
      running: true,
      score: this.score,
      rank: leader.rank,
      players: Math.max(this.roomCount, leader.total),
      timeMs: now - this.startTime,
      leaderboard: leader.rows,
    });
    this.lastHud = now;
    this.hudDirty = false;
  }
}
