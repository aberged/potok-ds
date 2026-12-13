import * as THREE from 'three';
import { FINDS, WORLD } from './config';
import type { BaitView } from './baits';
import { createAccessoryMesh, PlayerFish } from './fish';
import { generateWorld, type WorldLayout } from './world';

type PickupVisual = {
  group: THREE.Group;
  mesh: THREE.Mesh;
  halo: THREE.Sprite;
  baseY: number;
  phase: number;
  haloScale: number;
  /** Scale the drop rests at; a drop that comes back grows up to it. */
  restScale: number;
  /** Seconds the drop started to grow in, `-Infinity` once it is full size. */
  grownAt: number;
};

type LeafVisual = {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  speed: number;
  phase: number;
  rotation: number;
};

type FlowVisual = {
  mesh: THREE.Mesh;
  /** Radians a second the ring turns; 0 for a rapid. */
  spin: number;
  phase: number;
};

/** A dash burst: one ring and a handful of bubbles, reused from a pool. */
type BurstVisual = {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
  bubbles: THREE.Mesh[];
  bubbleMaterial: THREE.MeshBasicMaterial;
  startedAt: number;
};

/** A fisherman on the bank: body, rod, and the line that follows the bait. */
type FisherVisual = {
  id: number;
  rod: THREE.Group;
  rodTip: THREE.Object3D;
  /** The line lives in world space, so its two ends can be set apart. */
  line: THREE.Line;
  linePositions: Float32Array;
  bobber: THREE.Group;
  bobberHalo: THREE.Sprite;
  ripple: THREE.Mesh;
  /** Offsets the idle sway of the rod. */
  phase: number;
  /** The bait being drawn, or `null` between two casts. */
  bait: BaitView | null;
  /** The float a hook is dragging with the fish, or `null` between catches. */
  hook: { baitId: string; x: number; z: number } | null;
  /** A float being reeled back to the rod after a catch. */
  reel: { baitId: string; x: number; z: number; until: number } | null;
  /** Bait pulled out of the water; hidden for the rest of its scheduled life. */
  reeledBaitId: string | null;
  /** Rod pitch now and where it is heading, in radians. */
  angle: number;
  targetAngle: number;
};

/**
 * The two offers that can lie on the water at once: the one the schedule of the
 * world picked and the one a fish made by giving an accessory back.
 */
export type FindSlot = 'schedule' | 'returned';

const FIND_SLOTS: readonly FindSlot[] = ['schedule', 'returned'];

type FindVisual = {
  group: THREE.Group;
  halo: THREE.Sprite;
  haloMaterial: THREE.SpriteMaterial;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
  mesh: THREE.Object3D | null;
  expiresAt: number;
  /** Offsets the bob, so two finds on the water do not move as one. */
  phase: number;
};

const cameraFollow = 5.2;

/** How long a drop takes to grow back into place after it respawns. */
const PICKUP_GROW_SECONDS = 0.28;

/** How long the float takes to come out of the water after a catch. */
const REEL_SECONDS = 0.55;

/** How long a dash leaves its mark on the water. */
const BURST_SECONDS = 0.55;
const BURST_POOL = 8;

// A phone draws the arena every frame on a small battery, so it does not get
// the full pixel ratio a desktop can afford.
function pixelRatioCap(): number {
  const device = window.devicePixelRatio || 1;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  return Math.min(device, coarse ? 1.5 : 2);
}

function canvasTexture(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) {
    draw(context);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function makeWaterTexture(): THREE.CanvasTexture {
  const texture = canvasTexture(256, 512, (context) => {
    const gradient = context.createLinearGradient(0, 0, 0, 512);
    gradient.addColorStop(0, '#0b6265');
    gradient.addColorStop(0.5, '#0b7778');
    gradient.addColorStop(1, '#09595c');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 512);

    for (let line = 0; line < 42; line += 1) {
      const y = (line / 42) * 512 + Math.sin(line * 1.7) * 5;
      context.beginPath();
      context.strokeStyle = `rgba(176, 255, 242, ${0.035 + (line % 5) * 0.012})`;
      context.lineWidth = 1 + (line % 3);
      for (let x = 0; x <= 256; x += 8) {
        const wave = Math.sin(x * 0.045 + line * 1.4) * 4 + Math.sin(x * 0.013 + line) * 7;
        if (x === 0) {
          context.moveTo(x, y + wave);
        } else {
          context.lineTo(x, y + wave);
        }
      }
      context.stroke();
    }

    for (let dot = 0; dot < 90; dot += 1) {
      const x = (dot * 71) % 256;
      const y = (dot * 137) % 512;
      context.fillStyle = `rgba(224, 255, 251, ${0.035 + (dot % 4) * 0.015})`;
      context.fillRect(x, y, 1.5, 5);
    }
  });
  texture.repeat.set(2, 5);
  return texture;
}

function makeGroundTexture(base: string, fleckA: string, fleckB: string): THREE.CanvasTexture {
  const texture = canvasTexture(192, 192, (context) => {
    context.fillStyle = base;
    context.fillRect(0, 0, 192, 192);
    for (let dot = 0; dot < 500; dot += 1) {
      const x = (dot * 47) % 192;
      const y = (dot * 89) % 192;
      const size = 1 + (dot % 3);
      context.fillStyle = dot % 2 === 0 ? fleckA : fleckB;
      context.globalAlpha = 0.25 + (dot % 4) * 0.12;
      context.fillRect(x, y, size, size);
    }
    context.globalAlpha = 1;
  });
  texture.repeat.set(3, 12);
  return texture;
}

function makeHaloTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (context) => {
    const gradient = context.createRadialGradient(64, 64, 2, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    gradient.addColorStop(0.22, 'rgba(255, 255, 255, 0.42)');
    gradient.addColorStop(0.6, 'rgba(255, 255, 255, 0.08)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  });
}

// Streaks of foam for the moving water. The canvas starts transparent, so only
// the streaks glow and the water texture shows through.
function makeFlowTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (context) => {
    for (let streak = 0; streak < 34; streak += 1) {
      const x = (streak * 97) % 256;
      const y = (streak * 61) % 256;
      const length = 24 + (streak % 5) * 20;
      context.strokeStyle = `rgba(198, 255, 246, ${0.06 + (streak % 4) * 0.025})`;
      context.lineWidth = 1 + (streak % 2);
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + Math.sin(streak * 1.7) * 5, y + length);
      context.stroke();
    }
  });
}

export class PotokScene {
  readonly layout: WorldLayout;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.OrthographicCamera;
  readonly scene: THREE.Scene;

  private readonly host: HTMLElement;
  private readonly onError: ((message: string) => void) | undefined;
  private readonly resizeObserver: ResizeObserver;
  private readonly pickupVisuals = new Map<number, PickupVisual>();
  private readonly leaves: LeafVisual[] = [];
  private readonly flowVisuals: FlowVisual[] = [];
  private readonly bursts: BurstVisual[] = [];
  private readonly fishers: FisherVisual[] = [];
  private nextBurst = 0;
  /** Both offers on the water, each with its own ring and halo. */
  private readonly finds = new Map<FindSlot, FindVisual>();
  /** Scratch vectors for the rods and their lines, so a frame allocates none. */
  private readonly rodTipWorld = new THREE.Vector3();
  private readonly baitWorld = new THREE.Vector3();
  /** Materials whose foam texture scrolls; `speed` is in UV a second. */
  private readonly flowMaterials: { material: THREE.MeshBasicMaterial; speed: number }[] = [];
  private readonly foamMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly waterTexture: THREE.CanvasTexture;
  private readonly target = new THREE.Vector3(0, 0, 0);
  private readonly desired = new THREE.Vector3(0, 0, 0);
  private readonly offset = new THREE.Vector3(WORLD.cameraOffset.x, WORLD.cameraOffset.y, WORLD.cameraOffset.z);
  private readonly clockStart = performance.now();
  /** The last `time` of `update`, in seconds: what a drop grows in from. */
  private lastTime = Number.NEGATIVE_INFINITY;
  private idle = true;
  private paused = false;
  private contextLost = false;

  constructor(host: HTMLElement, seed: number, onError?: (message: string) => void) {
    this.host = host;
    this.onError = onError;
    this.layout = generateWorld(seed);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(pixelRatioCap());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setClearColor(0x082f31);
    this.renderer.domElement.className = 'game-canvas';
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x082f31);
    this.scene.fog = new THREE.Fog(0x0a3f40, 58, 128);

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const aspect = width / height;
    const viewHeight = Math.max(WORLD.baseViewHeight, WORLD.minViewWidth / aspect);
    this.camera = new THREE.OrthographicCamera(
      (-viewHeight * aspect) / 2,
      (viewHeight * aspect) / 2,
      viewHeight / 2,
      -viewHeight / 2,
      0.1,
      320,
    );
    this.camera.position.copy(this.offset);
    this.camera.lookAt(this.target);
    this.scene.add(this.camera);

    const hemisphere = new THREE.HemisphereLight(0xc6fff8, 0x174b44, 1.55);
    this.scene.add(hemisphere);

    const sun = new THREE.DirectionalLight(0xfff2cf, 2.05);
    sun.position.set(-28, 48, 18);
    this.scene.add(sun);

    this.waterTexture = makeWaterTexture();
    this.buildWater();
    this.buildBanks();
    this.buildRocks();
    this.buildTrees();
    this.buildFishers();
    this.buildLilies();
    this.buildLeaves();
    this.buildCurrents();
    this.buildBursts();
    this.buildPickups();

    // The finds on the water: one ring and halo per slot, reused for whichever
    // accessory is up. The phases keep two finds from bobbing in step.
    FIND_SLOTS.forEach((slot, index) => {
      this.finds.set(slot, this.buildFind(index * 1.7));
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  // A lost context (a GPU reset, a phone reclaiming memory) leaves the canvas
  // black for good unless the browser is allowed to restore it; three uploads
  // the resources again on the first frame after the restore.
  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.onError?.('Grafika je na trenutak stala. Čekam da se scena vrati…');
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.resize();
  };

  addFish(fish: PlayerFish): void {
    this.scene.add(fish.group);
  }

  removeFish(fish: PlayerFish): void {
    this.scene.remove(fish.group);
  }

  /** Puts a drop on the water at `x`/`z` and grows it back to full size. */
  showPickup(id: number, x: number, z: number): void {
    const visual = this.pickupVisuals.get(id);
    if (!visual) {
      return;
    }

    visual.group.position.set(x, visual.baseY, z);
    visual.group.visible = true;
    visual.grownAt = this.lastTime;
  }

  hidePickup(id: number): void {
    const visual = this.pickupVisuals.get(id);
    if (visual) {
      visual.group.visible = false;
    }
  }

  /** Builds the ring, halo and group one find slot is drawn with. */
  private buildFind(phase: number): FindVisual {
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xffe4a1,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.86, 32), ringMaterial);
    ring.rotation.x = -Math.PI / 2;

    const haloMaterial = new THREE.SpriteMaterial({
      map: makeHaloTexture(),
      color: 0xffe4a1,
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Sprite(haloMaterial);
    halo.scale.setScalar(2.4);

    const group = new THREE.Group();
    group.add(halo, ring);
    group.visible = false;
    this.scene.add(group);

    return { group, halo, haloMaterial, ring, ringMaterial, mesh: null, expiresAt: 0, phase };
  }

  /** Puts a find on the water; it stays until `hideFind` or its expiry. */
  showFind(slot: FindSlot, accessory: number, x: number, z: number, expiresAt: number): void {
    const visual = this.finds.get(slot);
    if (!visual) {
      return;
    }

    if (visual.mesh) {
      visual.mesh.removeFromParent();
      visual.mesh = null;
    }

    const mesh = createAccessoryMesh(accessory);
    if (mesh) {
      mesh.scale.multiplyScalar(2.4);
      visual.group.add(mesh);
      visual.mesh = mesh;
    }

    visual.group.position.set(x, 0.85, z);
    visual.group.visible = true;
    visual.expiresAt = expiresAt;
  }

  hideFind(slot: FindSlot): void {
    const visual = this.finds.get(slot);
    if (!visual) {
      return;
    }

    visual.group.visible = false;
    visual.expiresAt = 0;
  }

  /** A ring and bubbles where a fish dashed; the pool recycles the oldest. */
  spawnBurst(x: number, z: number, heading: number, color: number): void {
    if (this.bursts.length === 0) {
      return;
    }

    const burst = this.bursts[this.nextBurst % this.bursts.length];
    this.nextBurst += 1;
    if (!burst) {
      return;
    }

    burst.group.position.set(x, 0.07, z);
    burst.group.rotation.y = heading;
    burst.group.visible = true;
    burst.ringMaterial.color.setHex(color);
    burst.bubbleMaterial.color.setHex(color);
    burst.ringMaterial.opacity = 0.55;
    burst.bubbleMaterial.opacity = 0.5;
    burst.startedAt = this.lastTime;
  }

  setFocus(x: number, z: number): void {
    this.idle = false;
    this.desired.set(x, 0, z);
  }

  setIdle(): void {
    this.idle = true;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /** Places the floats of the current casts and points the rods at them. */
  setBaits(views: readonly BaitView[]): void {
    const byFisher = new Map(views.map((view) => [view.fisher, view]));

    this.fishers.forEach((visual, index) => {
      const fisher = this.layout.fishers[index];
      const view = fisher ? byFisher.get(fisher.id) ?? null : null;
      visual.bait = view;

      // A float that was already reeled in stays hidden, so its rod does not
      // keep pointing at the water.
      if (view && view.id !== visual.reeledBaitId) {
        visual.targetAngle = view.phase === 'cast' ? -0.55 + view.flight * 0.95 : 0.18;
      } else {
        visual.targetAngle = -0.55;
      }
    });
  }

  /**
   * The hook took a fish: the float rides with it, so the line shortens as the
   * line hauls the fish toward the bank. Called every frame of the catch.
   */
  reelBait(fisher: number, baitId: string, x: number, z: number): void {
    const visual = this.findFisher(fisher);
    if (!visual) {
      return;
    }

    visual.hook = { baitId, x, z };
    visual.reel = null;
    visual.targetAngle = 0.7;
  }

  /**
   * The fish is off the hook: the float leaves the water on a short reel back
   * to the rod, then stays hidden until the schedule has used up that bait.
   */
  releaseBait(fisher: number, baitId: string): void {
    const visual = this.findFisher(fisher);
    if (!visual) {
      return;
    }

    if (visual.hook && visual.hook.baitId === baitId) {
      visual.reel = {
        baitId,
        x: visual.hook.x,
        z: visual.hook.z,
        until: this.sceneNow() + REEL_SECONDS,
      };
    }

    visual.hook = null;
    visual.reeledBaitId = baitId;
    visual.targetAngle = -0.55;
  }

  /** Scene time in seconds, so a float can finish its reel before the next frame. */
  private sceneNow(): number {
    return Number.isFinite(this.lastTime) ? this.lastTime : performance.now() / 1000;
  }

  private findFisher(id: number): FisherVisual | undefined {
    return this.fishers.find((visual) => visual.id === id);
  }

  update(dt: number, time: number): void {
    if (this.paused) {
      return;
    }

    this.lastTime = time;
    this.waterTexture.offset.y -= dt * 0.045;

    for (const foam of this.foamMaterials) {
      foam.opacity = 0.2 + Math.sin(time * 1.8) * 0.055;
    }

    for (const visual of this.pickupVisuals.values()) {
      const grow = Math.min(1, Math.max(0, (time - visual.grownAt) / PICKUP_GROW_SECONDS));
      visual.group.scale.setScalar(visual.restScale * (1 - (1 - grow) ** 3));
      visual.group.position.y = visual.baseY + Math.sin(time * 2.1 + visual.phase) * 0.11;
      visual.mesh.rotation.y += dt * 1.35;
      visual.mesh.rotation.x = Math.sin(time * 1.4 + visual.phase) * 0.1;
      visual.halo.scale.setScalar(visual.haloScale + Math.sin(time * 2.4 + visual.phase) * 0.12);
    }

    for (const leaf of this.leaves) {
      leaf.z += leaf.speed * dt;
      if (leaf.z > WORLD.playZ + 4) {
        leaf.z = -WORLD.playZ - 4;
      }
      leaf.mesh.position.x = leaf.x + Math.sin(time * 0.45 + leaf.phase) * 0.18;
      leaf.mesh.position.z = leaf.z;
      leaf.mesh.rotation.z = leaf.rotation + Math.sin(time * 0.5 + leaf.phase) * 0.25;
    }

    // The foam of the stream runs downstream, so the texture scrolls with it.
    for (const flow of this.flowMaterials) {
      const map = flow.material.map;
      if (map) {
        map.offset.y -= flow.speed * dt;
      }
    }

    for (const visual of this.flowVisuals) {
      visual.mesh.rotation.z += visual.spin * dt;
      visual.mesh.scale.setScalar(1 + Math.sin(time * 0.8 + visual.phase) * 0.03);
    }

    for (const visual of this.finds.values()) {
      if (!visual.group.visible) {
        continue;
      }

      const left = visual.expiresAt - Date.now();
      if (left <= 0) {
        visual.group.visible = false;
        visual.expiresAt = 0;
        continue;
      }

      // The ring closes as the find runs out, so its time is visible.
      const life = Math.min(1, left / FINDS.lifetimeMs);
      const bob = Math.sin(time * 2.4 + visual.phase);
      visual.group.rotation.y += dt * 0.9;
      visual.group.position.y = 0.85 + bob * 0.08;
      visual.halo.scale.setScalar(2.2 + Math.sin(time * 3.1 + visual.phase) * 0.16);
      visual.haloMaterial.opacity = 0.5 + life * 0.4;
      visual.ring.scale.setScalar(0.45 + life * 0.75);
      visual.ringMaterial.opacity = 0.18 + life * 0.35;
    }

    for (const burst of this.bursts) {
      if (!burst.group.visible) {
        continue;
      }

      // A burst spawned before the first frame has no start time yet.
      const started = Number.isFinite(burst.startedAt) ? burst.startedAt : time;
      const age = (time - started) / BURST_SECONDS;
      if (age >= 1) {
        burst.group.visible = false;
        burst.ringMaterial.opacity = 0;
        burst.bubbleMaterial.opacity = 0;
        continue;
      }

      const fade = 1 - age;
      burst.ringMaterial.opacity = 0.55 * fade;
      burst.bubbleMaterial.opacity = 0.5 * fade;
      burst.ring.scale.setScalar(0.75 + age * 1.9);

      const spread = 0.45 + age * 1.35;
      for (let index = 0; index < burst.bubbles.length; index += 1) {
        const bubble = burst.bubbles[index];
        if (!bubble) {
          continue;
        }

        const angle = (index / burst.bubbles.length) * Math.PI * 2;
        bubble.position.set(
          Math.cos(angle) * spread * 0.9,
          0.16 + age * 0.45,
          Math.sin(angle) * spread * 0.55,
        );
        bubble.scale.setScalar(1 - age * 0.65);
      }
    }

    // The rods, the lines and the floats that follow the cast schedule. The
    // scene only draws them; the schedule itself lives in `baits.ts`.
    for (const fisher of this.fishers) {
      fisher.angle += (fisher.targetAngle - fisher.angle) * (1 - Math.exp(-12 * dt));
      const shownBait =
        fisher.bait && fisher.bait.id !== fisher.reeledBaitId ? fisher.bait : null;
      const sway =
        fisher.hook || fisher.reel || shownBait ? 0 : Math.sin(time * 0.8 + fisher.phase) * 0.05;
      fisher.rod.rotation.x = fisher.angle + sway;

      let x = 0;
      let y = 0;
      let z = 0;
      let ripple = false;

      if (fisher.hook) {
        // The hook drags the float with the fish, toward the bank.
        x = fisher.hook.x;
        y = 0.24 + Math.sin(time * 14 + fisher.phase) * 0.05;
        z = fisher.hook.z;
      } else if (fisher.reel) {
        // The line comes out of the water: the float runs up to the rod.
        const started = fisher.reel.until - REEL_SECONDS;
        const age = Math.min(1, Math.max(0, (time - started) / REEL_SECONDS));
        if (age >= 1) {
          fisher.reel = null;
          fisher.bobber.visible = false;
          fisher.line.visible = false;
          continue;
        }

        fisher.rodTip.getWorldPosition(this.rodTipWorld);
        const eased = age * age * (3 - 2 * age);
        x = fisher.reel.x + (this.rodTipWorld.x - fisher.reel.x) * eased;
        y = 0.2 + (this.rodTipWorld.y - 0.2) * eased + Math.sin(age * Math.PI) * 0.6;
        z = fisher.reel.z + (this.rodTipWorld.z - fisher.reel.z) * eased;
      } else if (shownBait) {
        fisher.rodTip.getWorldPosition(this.rodTipWorld);
        ripple = shownBait.phase === 'float';

        if (shownBait.phase === 'cast') {
          // The float rides a simple arc from the rod tip to the water.
          const eased = shownBait.flight * shownBait.flight * (3 - 2 * shownBait.flight);
          const arc = Math.sin(shownBait.flight * Math.PI) * 1.4;
          x = this.rodTipWorld.x + (shownBait.x - this.rodTipWorld.x) * eased;
          y = 0.22 + (this.rodTipWorld.y - 0.22) * (1 - eased) + arc;
          z = this.rodTipWorld.z + (shownBait.z - this.rodTipWorld.z) * eased;
        } else {
          x = shownBait.x + Math.sin(time * 1.3 + fisher.phase) * 0.06;
          y = 0.2 + Math.sin(time * 2.2 + fisher.phase) * 0.05;
          z = shownBait.z + Math.cos(time * 1.1 + fisher.phase) * 0.06;
        }
      } else {
        fisher.bobber.visible = false;
        fisher.line.visible = false;
        continue;
      }

      fisher.rodTip.getWorldPosition(this.rodTipWorld);
      fisher.bobber.visible = true;
      fisher.line.visible = true;
      this.baitWorld.set(x, y, z);
      fisher.bobber.position.copy(this.baitWorld);
      fisher.ripple.visible = ripple;
      fisher.ripple.scale.setScalar(1 + Math.sin(time * 2.6 + fisher.phase) * 0.14);
      fisher.bobberHalo.scale.setScalar(0.8 + Math.sin(time * 3.4 + fisher.phase) * 0.08);

      const positions = fisher.linePositions;
      positions[0] = this.rodTipWorld.x;
      positions[1] = this.rodTipWorld.y;
      positions[2] = this.rodTipWorld.z;
      positions[3] = this.baitWorld.x;
      positions[4] = this.baitWorld.y;
      positions[5] = this.baitWorld.z;
      const attribute = fisher.line.geometry.getAttribute('position');
      if (attribute instanceof THREE.BufferAttribute) {
        attribute.needsUpdate = true;
      }
    }

    if (this.idle) {
      const idleTime = (performance.now() - this.clockStart) / 1000;
      this.desired.set(Math.sin(idleTime * 0.08) * 2.5, 0, Math.cos(idleTime * 0.06) * 4);
    }

    const follow = 1 - Math.exp(-cameraFollow * dt);
    this.target.lerp(this.desired, follow);
    this.camera.position.set(
      this.target.x + this.offset.x,
      this.offset.y,
      this.target.z + this.offset.z,
    );
    this.camera.lookAt(this.target);
  }

  render(): void {
    if (this.paused || this.contextLost) {
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const aspect = width / height;
    const viewHeight = Math.max(WORLD.baseViewHeight, WORLD.minViewWidth / aspect);

    this.renderer.setPixelRatio(pixelRatioCap());
    this.renderer.setSize(width, height, false);
    this.camera.left = (-viewHeight * aspect) / 2;
    this.camera.right = (viewHeight * aspect) / 2;
    this.camera.top = viewHeight / 2;
    this.camera.bottom = -viewHeight / 2;
    this.camera.updateProjectionMatrix();
  }

  private buildWater(): void {
    const texture = this.waterTexture;
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      color: 0xb7fff4,
      roughness: 0.28,
      metalness: 0.08,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.waterWidth, WORLD.waterLength + 2), material);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    this.scene.add(water);

    const foamMaterial = new THREE.MeshBasicMaterial({
      color: 0xc9fff8,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.foamMaterials.push(foamMaterial);

    for (const side of [-1, 1]) {
      const foam = new THREE.Mesh(new THREE.PlaneGeometry(0.65, WORLD.waterLength + 2), foamMaterial);
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(side * (WORLD.waterWidth / 2 - 0.4), 0.025, 0);
      this.scene.add(foam);
    }
  }

  private buildBanks(): void {
    const sand = makeGroundTexture('#c7a56a', '#e5c88a', '#8f7445');
    const grass = makeGroundTexture('#42704c', '#6d9a61', '#2d543d');

    const sandMaterial = new THREE.MeshStandardMaterial({ map: sand, roughness: 1 });
    const grassMaterial = new THREE.MeshStandardMaterial({ map: grass, roughness: 1 });

    for (const side of [-1, 1]) {
      const sandStrip = new THREE.Mesh(new THREE.PlaneGeometry(10, WORLD.waterLength + 8), sandMaterial);
      sandStrip.rotation.x = -Math.PI / 2;
      sandStrip.position.set(side * (WORLD.waterWidth / 2 + 5), 0.2, 0);
      this.scene.add(sandStrip);

      const grassStrip = new THREE.Mesh(new THREE.PlaneGeometry(28, WORLD.waterLength + 10), grassMaterial);
      grassStrip.rotation.x = -Math.PI / 2;
      grassStrip.position.set(side * (WORLD.waterWidth / 2 + 24), 0.34, 0);
      this.scene.add(grassStrip);

      const lipMaterial = new THREE.MeshStandardMaterial({ color: 0x5e5338, roughness: 1 });
      const lip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, WORLD.waterLength + 8), lipMaterial);
      lip.position.set(side * (WORLD.waterWidth / 2 + 0.7), 0.12, 0);
      this.scene.add(lip);

      const shore = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, WORLD.waterLength + 8), sandMaterial);
      shore.position.set(side * (WORLD.waterWidth / 2 + 1.7), 0.28, 0);
      this.scene.add(shore);
    }
  }

  private buildRocks(): void {
    const geometry = new THREE.DodecahedronGeometry(1, 0);

    for (const rock of this.layout.rocks) {
      const color = new THREE.Color().setHSL(0.55, 0.035, 0.44 + rock.tint * 0.1);
      const material = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.95 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(rock.x, rock.height * 0.36, rock.z);
      mesh.scale.set(rock.radius, rock.height, rock.radius * 0.9);
      mesh.rotation.set(rock.rotation * 0.3, rock.rotation, rock.rotation * 0.15);
      this.scene.add(mesh);

      const foamMaterial = new THREE.MeshBasicMaterial({
        color: 0xc9fff8,
        transparent: true,
        opacity: 0.17,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.foamMaterials.push(foamMaterial);
      const foam = new THREE.Mesh(
        new THREE.RingGeometry(rock.radius * 0.92, rock.radius * 1.25, 18),
        foamMaterial,
      );
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(rock.x, 0.035, rock.z);
      this.scene.add(foam);
    }

    const bankGeometry = new THREE.DodecahedronGeometry(1, 0);
    const bankMaterial = new THREE.MeshStandardMaterial({
      color: 0x6f7568,
      flatShading: true,
      roughness: 1,
    });

    for (const rock of this.layout.bankRocks) {
      const mesh = new THREE.Mesh(bankGeometry, bankMaterial);
      mesh.position.set(rock.x, 0.35 + rock.scale * 0.25, rock.z);
      mesh.scale.set(rock.scale * 1.2, rock.scale * 0.9, rock.scale);
      mesh.rotation.y = rock.rotation;
      this.scene.add(mesh);
    }
  }

  private buildTrees(): void {
    const trunkGeometry = new THREE.CylinderGeometry(0.18, 0.28, 1.7, 5);
    const pineGeometry = new THREE.ConeGeometry(0.95, 2.5, 6);
    const bushGeometry = new THREE.IcosahedronGeometry(1.05, 0);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x684a32, roughness: 1 });
    const pineMaterial = new THREE.MeshStandardMaterial({ color: 0x1f5c4a, flatShading: true, roughness: 0.9 });
    const bushMaterial = new THREE.MeshStandardMaterial({ color: 0x4d8d58, flatShading: true, roughness: 0.9 });

    for (const tree of this.layout.trees) {
      const group = new THREE.Group();
      group.position.set(tree.x, 0.39, tree.z);
      group.rotation.y = tree.rotation;
      group.scale.setScalar(tree.scale);

      const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
      trunk.position.y = 0.85;
      group.add(trunk);

      if (tree.pine) {
        const lower = new THREE.Mesh(pineGeometry, pineMaterial);
        lower.position.y = 2.05;
        group.add(lower);
        const upper = new THREE.Mesh(pineGeometry, pineMaterial);
        upper.position.y = 2.75;
        upper.scale.setScalar(0.63);
        group.add(upper);
      } else {
        const canopy = new THREE.Mesh(bushGeometry, bushMaterial);
        canopy.position.y = 2.0;
        canopy.scale.set(1.05, 0.95, 1.05);
        group.add(canopy);
      }

      this.scene.add(group);
    }
  }

  private buildFishers(): void {
    const legsGeometry = new THREE.BoxGeometry(0.62, 0.5, 0.34);
    const bodyGeometry = new THREE.CylinderGeometry(0.34, 0.44, 1.15, 7);
    const headGeometry = new THREE.SphereGeometry(0.28, 8, 6);
    const hatBrimGeometry = new THREE.CylinderGeometry(0.5, 0.55, 0.09, 9);
    const hatCrownGeometry = new THREE.CylinderGeometry(0.24, 0.3, 0.28, 8);
    const rodGeometry = new THREE.CylinderGeometry(0.035, 0.02, 3.8, 5);
    const bobberGeometry = new THREE.SphereGeometry(0.14, 7, 6);
    const rippleGeometry = new THREE.RingGeometry(0.3, 0.46, 18);

    const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xd6a073, roughness: 0.85 });
    const trouserMaterial = new THREE.MeshStandardMaterial({ color: 0x3f4a5a, roughness: 0.95 });
    const rodMaterial = new THREE.MeshStandardMaterial({ color: 0x5b3a21, roughness: 0.9 });
    const hatMaterial = new THREE.MeshStandardMaterial({ color: 0xd8b25e, roughness: 0.9 });
    const bobberMaterial = new THREE.MeshStandardMaterial({
      color: 0xff6b4a,
      emissive: 0xff3a1f,
      emissiveIntensity: 0.75,
      roughness: 0.4,
    });
    const lineMaterial = new THREE.LineBasicMaterial({
      color: 0xdff8ff,
      transparent: true,
      opacity: 0.5,
    });
    const rippleMaterial = new THREE.MeshBasicMaterial({
      color: 0xc9fff8,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const halo = makeHaloTexture();
    const shirtMaterials = [
      new THREE.MeshStandardMaterial({ color: 0x3d5a80, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x7c4b32, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x4f7a5a, roughness: 0.9 }),
    ] as const;

    for (const fisher of this.layout.fishers) {
      const shirt = shirtMaterials[fisher.id % shirtMaterials.length] ?? shirtMaterials[0];
      const group = new THREE.Group();
      group.position.set(fisher.x, 0.3, fisher.z);
      // Local +z looks at the water, whatever bank the fisherman stands on.
      group.rotation.y = fisher.side === 1 ? -Math.PI / 2 : Math.PI / 2;

      const legs = new THREE.Mesh(legsGeometry, trouserMaterial);
      legs.position.y = 0.25;
      group.add(legs);

      const body = new THREE.Mesh(bodyGeometry, shirt);
      body.position.y = 1.05;
      group.add(body);

      const head = new THREE.Mesh(headGeometry, skinMaterial);
      head.position.y = 1.8;
      group.add(head);

      const brim = new THREE.Mesh(hatBrimGeometry, hatMaterial);
      brim.position.y = 2.02;
      group.add(brim);

      const crown = new THREE.Mesh(hatCrownGeometry, hatMaterial);
      crown.position.y = 2.16;
      group.add(crown);

      // The arm holds the rod, which pivots at the hand rather than at the body.
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.8), skinMaterial);
      arm.position.set(0.3, 1.35, 0.3);
      group.add(arm);

      const rod = new THREE.Group();
      rod.position.set(0.34, 1.48, 0.35);
      const stick = new THREE.Mesh(rodGeometry, rodMaterial);
      stick.rotation.x = Math.PI / 2;
      stick.position.z = 1.9;
      rod.add(stick);

      const rodTip = new THREE.Object3D();
      rodTip.position.set(0, 0, 3.85);
      rod.add(rodTip);

      group.add(rod);
      this.scene.add(group);

      // The line and the float are drawn in world space, so their ends can sit
      // apart: one on the rod tip, the other on the water.
      const linePositions = new Float32Array(6);
      const lineGeometry = new THREE.BufferGeometry();
      lineGeometry.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
      const line = new THREE.Line(lineGeometry, lineMaterial);
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);

      const bobber = new THREE.Group();
      bobber.visible = false;
      bobber.add(new THREE.Mesh(bobberGeometry, bobberMaterial));

      const haloMaterial = new THREE.SpriteMaterial({
        map: halo,
        color: 0xffa07a,
        transparent: true,
        depthWrite: false,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
      });
      const bobberHalo = new THREE.Sprite(haloMaterial);
      bobberHalo.scale.setScalar(0.9);
      bobber.add(bobberHalo);

      const ripple = new THREE.Mesh(rippleGeometry, rippleMaterial);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = -0.19;
      bobber.add(ripple);
      this.scene.add(bobber);

      const resting = -0.55;
      rod.rotation.x = resting;

      this.fishers.push({
        id: fisher.id,
        rod,
        rodTip,
        line,
        linePositions,
        bobber,
        bobberHalo,
        ripple,
        phase: fisher.phase,
        bait: null,
        hook: null,
        reel: null,
        reeledBaitId: null,
        angle: resting,
        targetAngle: resting,
      });
    }
  }

  private buildLilies(): void {
    const material = new THREE.MeshStandardMaterial({
      color: 0x3f8c5d,
      side: THREE.DoubleSide,
      roughness: 0.86,
    });
    const geometry = new THREE.CircleGeometry(0.8, 7);
    // The ring under a pad is the drag it puts on a fish swimming over it.
    const rippleMaterial = new THREE.MeshBasicMaterial({
      color: 0xd3fff8,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rippleGeometry = new THREE.RingGeometry(0.86, 0.98, 18);

    for (const lily of this.layout.lilies) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = lily.rotation;
      mesh.position.set(lily.x, 0.06, lily.z);
      mesh.scale.setScalar(lily.scale);
      this.scene.add(mesh);

      const ripple = new THREE.Mesh(rippleGeometry, rippleMaterial);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.set(lily.x, 0.05, lily.z);
      ripple.scale.setScalar(lily.scale);
      this.scene.add(ripple);
    }
  }

  private buildLeaves(): void {
    const geometry = new THREE.CircleGeometry(0.22, 5);
    const material = new THREE.MeshStandardMaterial({
      color: 0xd5a13f,
      side: THREE.DoubleSide,
      roughness: 0.8,
    });

    for (const leaf of this.layout.leaves) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = leaf.rotation;
      mesh.position.set(leaf.x, 0.055, leaf.z);
      mesh.scale.set(leaf.scale, leaf.scale * 0.55, leaf.scale);
      this.scene.add(mesh);
      this.leaves.push({
        mesh,
        x: leaf.x,
        z: leaf.z,
        speed: leaf.speed,
        phase: leaf.phase,
        rotation: leaf.rotation,
      });
    }
  }

  private buildCurrents(): void {
    const stream = makeFlowTexture();
    stream.repeat.set(2, 6);
    const streamMaterial = new THREE.MeshBasicMaterial({
      map: stream,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.flowMaterials.push({ material: streamMaterial, speed: 0.1 });

    // One long ribbon down the middle of the river: the matica the fish ride.
    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD.waterWidth * 0.9, WORLD.waterLength),
      streamMaterial,
    );
    ribbon.rotation.x = -Math.PI / 2;
    ribbon.position.y = 0.03;
    this.scene.add(ribbon);

    for (const zone of this.layout.currents) {
      if (zone.kind === 'whirl') {
        const material = new THREE.MeshBasicMaterial({
          color: 0xbdfcf2,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        this.foamMaterials.push(material);

        const mesh = new THREE.Mesh(
          new THREE.RingGeometry(zone.radius * 0.42, zone.radius * 0.66, 44),
          material,
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(zone.x, 0.045, zone.z);
        this.scene.add(mesh);
        // A positive strength turns one way, a negative one the other.
        this.flowVisuals.push({ mesh, spin: -zone.strength * 0.22, phase: zone.x + zone.z });
        continue;
      }

      const texture = makeFlowTexture();
      texture.repeat.set(2, 3);
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.flowMaterials.push({ material, speed: 0.18 });

      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(zone.radius * 0.85, zone.radius * 1.3),
        material,
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(zone.x, 0.05, zone.z);
      this.scene.add(mesh);
      this.flowVisuals.push({ mesh, spin: 0, phase: zone.x - zone.z });
    }
  }

  private buildBursts(): void {
    const ringGeometry = new THREE.RingGeometry(0.55, 0.86, 24);
    const bubbleGeometry = new THREE.SphereGeometry(0.16, 6, 5);

    for (let index = 0; index < BURST_POOL; index += 1) {
      const group = new THREE.Group();

      const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0xffe4a1,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      group.add(ring);

      const bubbleMaterial = new THREE.MeshBasicMaterial({
        color: 0xffe4a1,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const bubbles: THREE.Mesh[] = [];
      for (let bubble = 0; bubble < 5; bubble += 1) {
        const mesh = new THREE.Mesh(bubbleGeometry, bubbleMaterial);
        bubbles.push(mesh);
        group.add(mesh);
      }

      group.visible = false;
      this.scene.add(group);
      this.bursts.push({
        group,
        ring,
        ringMaterial,
        bubbles,
        bubbleMaterial,
        startedAt: Number.NEGATIVE_INFINITY,
      });
    }
  }

  private buildPickups(): void {
    const halo = makeHaloTexture();
    const commonGeometry = new THREE.OctahedronGeometry(0.35, 0);
    const commonMaterial = new THREE.MeshStandardMaterial({
      color: 0x7ff6ff,
      emissive: 0x16bfd0,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.1,
    });
    const goldenMaterial = new THREE.MeshStandardMaterial({
      color: 0xffdb70,
      emissive: 0xff9f28,
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.12,
    });

    for (const pickup of this.layout.pickups) {
      const group = new THREE.Group();
      const baseY = 0.78 + pickup.scale * 0.08;
      group.position.set(pickup.x, baseY, pickup.z);
      group.scale.setScalar(pickup.scale);

      const material = pickup.kind === 'golden' ? goldenMaterial : commonMaterial;
      const mesh = new THREE.Mesh(commonGeometry, material);
      group.add(mesh);

      const haloMaterial = new THREE.SpriteMaterial({
        map: halo,
        color: pickup.kind === 'golden' ? 0xffc650 : 0x7ff6ff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(haloMaterial);
      sprite.scale.setScalar(pickup.kind === 'golden' ? 1.9 : 1.35);
      group.add(sprite);

      this.scene.add(group);
      this.pickupVisuals.set(pickup.id, {
        group,
        mesh,
        halo: sprite,
        baseY,
        phase: pickup.phase,
        haloScale: pickup.kind === 'golden' ? 1.9 : 1.35,
        restScale: pickup.scale,
        grownAt: Number.NEGATIVE_INFINITY,
      });
    }
  }
}
