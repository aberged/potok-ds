import * as THREE from 'three';
import { EMOTE, MESSAGE, RULES, WORLD } from './config';
import { clampEmote, EMOTE_GLYPHS } from './emotes';
import { defaultLook, normalizeLook, paletteHue, type FishLook } from './looks';
import { hashUnit } from './rng';

/**
 * The body is a sphere turned into an ellipsoid and nudged forward, so anything
 * worn has to sit outside that shape to be seen at all.
 */
export const FISH_BODY = {
  radius: 0.8,
  scale: { x: 0.82, y: 0.56, z: 1.12 },
  centerZ: 0.1,
} as const;

const bodyGeometry = new THREE.SphereGeometry(FISH_BODY.radius, 10, 7);
const tailGeometry = new THREE.ConeGeometry(0.55, 1.1, 4);
const finGeometry = new THREE.ConeGeometry(0.28, 0.75, 3);
const sideFinGeometry = new THREE.ConeGeometry(0.18, 0.6, 3);
const eyeGeometry = new THREE.SphereGeometry(0.13, 8, 6);
const pupilGeometry = new THREE.SphereGeometry(0.065, 6, 5);
const shadowGeometry = new THREE.CircleGeometry(0.95, 22);
const ringGeometry = new THREE.RingGeometry(1.02, 1.14, 32);

function makeLabelTexture(username: string, local: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) {
    return new THREE.CanvasTexture(canvas);
  }

  const text = username.trim().slice(0, 22) || 'Ribica';
  context.clearRect(0, 0, canvas.width, canvas.height);

  const fontSize = 46;
  context.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  const measured = Math.min(context.measureText(text).width, 420);
  const width = Math.max(140, measured + 64);
  const left = (canvas.width - width) / 2;
  const top = 26;
  const height = 76;
  const radius = 30;

  context.beginPath();
  if (typeof context.roundRect === 'function') {
    context.roundRect(left, top, width, height, radius);
  } else {
    const right = left + width;
    const bottom = top + height;
    context.moveTo(left + radius, top);
    context.arcTo(right, top, right, bottom, radius);
    context.arcTo(right, bottom, left, bottom, radius);
    context.arcTo(left, bottom, left, top, radius);
    context.arcTo(left, top, right, top, radius);
    context.closePath();
  }
  context.fillStyle = local ? 'rgba(255, 238, 184, 0.94)' : 'rgba(3, 35, 37, 0.78)';
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = local ? 'rgba(255, 255, 255, 0.9)' : 'rgba(160, 239, 226, 0.55)';
  context.stroke();

  context.fillStyle = local ? '#073336' : '#f4fbf5';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, canvas.width / 2, top + height / 2 + 2, 420);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

// One bubble per palette slot, drawn once and shared by every fish: the glyph
// itself comes from the system emoji font, so there is no asset to ship.
const emoteTextures = new Map<number, THREE.CanvasTexture>();

function makeEmoteTexture(glyph: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    context.beginPath();
    if (typeof context.roundRect === 'function') {
      context.roundRect(8, 8, 112, 112, 34);
    } else {
      context.arc(64, 64, 56, 0, Math.PI * 2);
    }
    context.fillStyle = 'rgba(255, 252, 240, 0.95)';
    context.fill();
    context.lineWidth = 5;
    context.strokeStyle = 'rgba(12, 92, 88, 0.35)';
    context.stroke();

    context.font = '68px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#083336';
    context.fillText(glyph, 64, 70);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function emoteTexture(index: number): THREE.CanvasTexture {
  const cached = emoteTextures.get(index);
  if (cached) {
    return cached;
  }

  const texture = makeEmoteTexture(EMOTE_GLYPHS[index] ?? '❓');
  emoteTextures.set(index, texture);
  return texture;
}

// A message carries text, so its bubble is drawn per message instead of being
// shared like an emote texture. Its density is kept apart from the name label's,
// because a message has to be read and the name only recognised.
const MESSAGE_BUBBLE = {
  /**
   * Texture pixels per world unit. The name label uses 100, but a message has
   * to be read from the same camera: at 100 the text lands at about seven
   * screen pixels, so the bubble is drawn at 40 and comes out around 19.
   */
  pixelsPerUnit: 40,
  padding: 36,
  fontSize: 40,
  lineHeight: 50,
  maxWidth: 720,
  maxLines: 4,
  radius: 30,
  stroke: 5,
} as const;

/** Cuts text down to the bubble width, marking the cut with an ellipsis. */
function trimToWidth(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  const characters = [...text];
  while (characters.length > 0 && context.measureText(`${characters.join('')}…`).width > maxWidth) {
    characters.pop();
  }

  return `${characters.join('').trimEnd()}…`;
}

/**
 * Greedy word wrap, so a message keeps its spaces and never leaves the bubble.
 * A word wider than a line is cut by characters (a long link still fits), and
 * anything past `maxLines` is dropped with an ellipsis to keep the texture
 * size bounded.
 */
function wrapMessage(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let line = '';

  for (const word of text.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line) {
      lines.push(line);
      line = '';
    }

    let rest = word;
    while (rest && context.measureText(rest).width > maxWidth) {
      const characters = [...rest];
      let cut = characters.length;
      while (cut > 1 && context.measureText(characters.slice(0, cut).join('')).width > maxWidth) {
        cut -= 1;
      }
      lines.push(characters.slice(0, cut).join(''));
      rest = characters.slice(cut).join('');
    }

    line = rest;
  }

  if (line) {
    lines.push(line);
  }

  if (lines.length <= maxLines) {
    return lines;
  }

  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = trimToWidth(context, kept[maxLines - 1] ?? '', maxWidth);
  return kept;
}

/** The speech bubble for one message, sized to its wrapped text. */
function makeMessageTexture(text: string): {
  texture: THREE.CanvasTexture;
  width: number;
  height: number;
} {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  if (!context) {
    canvas.width = 2;
    canvas.height = 2;
    return { texture: new THREE.CanvasTexture(canvas), width: 0.02, height: 0.02 };
  }

  const font = `600 ${MESSAGE_BUBBLE.fontSize}px ui-sans-serif, system-ui, sans-serif`;
  context.font = font;
  const lines = wrapMessage(context, text, MESSAGE_BUBBLE.maxWidth, MESSAGE_BUBBLE.maxLines);
  const widest = Math.max(...lines.map((line) => context.measureText(line).width), 120);

  canvas.width = Math.ceil(Math.min(MESSAGE_BUBBLE.maxWidth, widest) + MESSAGE_BUBBLE.padding * 2);
  canvas.height = Math.ceil(
    lines.length * MESSAGE_BUBBLE.lineHeight + MESSAGE_BUBBLE.padding * 2,
  );

  // Resizing the canvas resets its state, so everything is set again here.
  context.font = font;
  context.clearRect(0, 0, canvas.width, canvas.height);

  const inset = MESSAGE_BUBBLE.stroke / 2 + 2;
  const left = inset;
  const top = inset;
  const right = canvas.width - inset;
  const bottom = canvas.height - inset;

  context.beginPath();
  if (typeof context.roundRect === 'function') {
    context.roundRect(left, top, right - left, bottom - top, MESSAGE_BUBBLE.radius);
  } else {
    const radius = MESSAGE_BUBBLE.radius;
    context.moveTo(left + radius, top);
    context.arcTo(right, top, right, bottom, radius);
    context.arcTo(right, bottom, left, bottom, radius);
    context.arcTo(left, bottom, left, top, radius);
    context.arcTo(left, top, right, top, radius);
    context.closePath();
  }
  context.fillStyle = 'rgba(255, 252, 240, 0.95)';
  context.fill();
  context.lineWidth = MESSAGE_BUBBLE.stroke;
  context.strokeStyle = 'rgba(12, 92, 88, 0.35)';
  context.stroke();

  context.fillStyle = '#083336';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const firstLineY = MESSAGE_BUBBLE.padding + MESSAGE_BUBBLE.lineHeight / 2;
  lines.forEach((line, index) => {
    context.fillText(line, canvas.width / 2, firstLineY + index * MESSAGE_BUBBLE.lineHeight);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  return {
    texture,
    width: canvas.width / MESSAGE_BUBBLE.pixelsPerUnit,
    height: canvas.height / MESSAGE_BUBBLE.pixelsPerUnit,
  };
}

// The 3D accessories. One prototype per index is built on first use and cloned
// for each fish, so geometries and materials are shared and live as long as the
// page does, exactly like the fish geometry above.
const accessoryPrototypes = new Map<number, THREE.Group>();

function buildAccessory(index: number): THREE.Group | null {
  const group = new THREE.Group();

  switch (index) {
    case 0: {
      // Cilindar
      const felt = new THREE.MeshStandardMaterial({ color: 0x24313f, roughness: 0.7, metalness: 0.08 });
      const ribbon = new THREE.MeshStandardMaterial({ color: 0xb64b4d, roughness: 0.75 });
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 14), felt);
      brim.position.set(0, 0.5, 0.04);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.44, 14), felt);
      crown.position.set(0, 0.74, 0.04);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.08, 14), ribbon);
      band.position.set(0, 0.58, 0.04);
      group.add(brim, crown, band);
      break;
    }
    case 1: {
      // Kačket
      const cloth = new THREE.MeshStandardMaterial({ color: 0x2f7392, roughness: 0.82 });
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        cloth,
      );
      dome.position.set(0, 0.44, 0.06);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.28), cloth);
      visor.position.set(0, 0.46, 0.34);
      group.add(dome, visor);
      break;
    }
    case 2: {
      // Kruna: a gold band around the top of the head with five spikes on its
      // rim. The body top on the centre line sits at y = 0.447, so the band
      // (0.35 x 0.38 across, 0.19 tall) hangs from y = 0.42 and its spikes reach
      // y = 0.88. The band is 0.76 across, over half the body width, and the
      // spikes stand on a ring at 0.74 of the band radius, as before.
      const gold = new THREE.MeshStandardMaterial({
        color: 0xffcf5a,
        emissive: 0x8a5b00,
        emissiveIntensity: 0.5,
        roughness: 0.35,
        metalness: 0.4,
      });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.38, 0.19, 14, 1, true), gold);
      band.position.set(0, 0.515, 0.05);
      group.add(band);

      for (let spike = 0; spike < 5; spike += 1) {
        const angle = (spike / 5) * Math.PI * 2;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.27, 4), gold);
        cone.position.set(Math.cos(angle) * 0.27, 0.745, 0.05 + Math.sin(angle) * 0.27);
        group.add(cone);
      }
      break;
    }
    case 3: {
      // Mašna: a knot and two loops resting on the crown. At z = 0.42 the top of
      // the body sits at y = 0.419 on the centre line and falls to y = 0.369
      // under a loop and y = 0.201 at its outer corner, so the bow is anchored
      // at y = 0.54: the knot sinks a little into the head and the loops sit on
      // the crown. Each loop is 0.40 x 0.30 and the two together span 1.07,
      // over three quarters of the body width, so the bow reads from the fixed
      // camera.
      const silk = new THREE.MeshStandardMaterial({ color: 0xe86f9c, roughness: 0.55 });
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), silk);
      knot.position.set(0, 0.54, 0.42);
      group.add(knot);

      for (const side of [-1, 1]) {
        const bow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.11), silk);
        bow.position.set(side * 0.29, 0.54, 0.42);
        bow.rotation.z = side * 0.5;
        group.add(bow);
      }
      break;
    }
    case 4: {
      // Naočare: two lenses in front of the eyes with tinted glass, a bridge
      // across the nose and two temples. The body is an ellipsoid (0.66 x 0.45
      // x 0.90 around z = 0.1) and the head surface on the centre line sits at
      // z = 0.90, so the frame has to hang at z = 0.90 to be seen at all; the
      // eyes reach z = 0.85 and the pupils 0.895, which keeps them behind the
      // glass. Tinted glass is transparent and does not write depth, so the eye
      // drawn first still shows through.
      const frame = new THREE.MeshStandardMaterial({ color: 0x11181f, roughness: 0.3, metalness: 0.55 });
      const glass = new THREE.MeshStandardMaterial({
        color: 0x0b1a24,
        roughness: 0.15,
        metalness: 0.7,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      for (const side of [-1, 1]) {
        const lens = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.05, 8, 18), frame);
        lens.position.set(side * 0.3, 0.19, 0.9);
        const tint = new THREE.Mesh(new THREE.CircleGeometry(0.145, 18), glass);
        tint.position.set(side * 0.3, 0.19, 0.91);
        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), frame);
        temple.position.set(side * 0.46, 0.24, 0.75);
        group.add(lens, tint, temple);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.05), frame);
      bridge.position.set(0, 0.235, 0.9);
      group.add(bridge);
      break;
    }
    case 5: {
      // Zvonce: a single brass bell hanging just above the crown, like the hats,
      // with no collar. The body top on the centre line at z = 0.14 sits at
      // y = 0.448, so the mouth rings at y = 0.52 and leaves a visible gap over
      // the head instead of sinking into it. The profile is a lathe: wide at the
      // mouth and curving in to a narrow top, with the knob a bell hangs by at
      // y = 0.92; 0.68 across, it sits between the crown and the cylinder hat.
      const brass = new THREE.MeshStandardMaterial({ color: 0xe0b04a, roughness: 0.3, metalness: 0.55 });
      const profile = [
        new THREE.Vector2(0.34, 0),
        new THREE.Vector2(0.31, 0.08),
        new THREE.Vector2(0.24, 0.2),
        new THREE.Vector2(0.14, 0.3),
        new THREE.Vector2(0.06, 0.36),
        new THREE.Vector2(0, 0.38),
      ];
      const bell = new THREE.Mesh(new THREE.LatheGeometry(profile, 14), brass);
      bell.position.set(0, 0.6, 0.14);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), brass);
      knob.position.set(0, 1, 0.14);
      group.add(bell, knob);
      break;
    }
    default:
      return null;
  }

  group.name = `accessory-${index}`;
  return group;
}

/** A fresh accessory group for a fish; `null` when the index is nothing. */
export function createAccessoryMesh(index: number): THREE.Group | null {
  const cached = accessoryPrototypes.get(index);
  if (cached) {
    return cached.clone(true);
  }

  const built = buildAccessory(index);
  if (!built) {
    return null;
  }

  accessoryPrototypes.set(index, built);
  return built.clone(true);
}

export class PlayerFish {
  readonly group: THREE.Group;
  private readonly visual: THREE.Group;
  private readonly tail: THREE.Group;
  private readonly label: THREE.Sprite;
  private readonly labelMaterial: THREE.SpriteMaterial;
  private labelTexture: THREE.CanvasTexture;
  private readonly emote: THREE.Sprite;
  private readonly emoteMaterial: THREE.SpriteMaterial;
  /** Seconds the bubble stays up; `-Infinity` when it is gone. */
  private emoteUntil = Number.NEGATIVE_INFINITY;
  private readonly message: THREE.Sprite;
  private readonly messageMaterial: THREE.SpriteMaterial;
  private messageTexture: THREE.CanvasTexture | null = null;
  /** Seconds the message stays up; `-Infinity` when it is gone. */
  private messageUntil = Number.NEGATIVE_INFINITY;
  /** Where the message bubble floats: its bottom rests above the name. */
  private messageBaseY = 4;
  private messageScale = { x: 4.8, y: 1.4 };
  private readonly materials: THREE.Material[] = [];
  private readonly phase: number;
  private readonly local: boolean;
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly finMaterial: THREE.MeshStandardMaterial;
  private accessoryGroup: THREE.Group | null = null;
  private currentLook: FishLook = { color: 0, accessory: -1 };
  private currentName: string;
  private currentScore = -1;
  /** Seconds until the fish is off the hook; `-Infinity` before the first one. */
  private hookedUntil = Number.NEGATIVE_INFINITY;
  /** Whether the red flash is still painted, so the colour is restored once. */
  private hooked = false;

  constructor(profileId: number, username: string, local: boolean, look?: FishLook) {
    this.group = new THREE.Group();
    this.visual = new THREE.Group();
    this.group.add(this.visual);
    this.phase = hashUnit(profileId) * Math.PI * 2;
    this.local = local;
    this.currentName = username;
    this.currentLook = normalizeLook(look ?? defaultLook(profileId));

    const color = new THREE.Color().setHSL(paletteHue(this.currentLook.color) / 360, 0.68, 0.55);
    const finColor = color.clone().multiplyScalar(0.72);
    this.bodyMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color.clone().multiplyScalar(0.1),
      flatShading: true,
      roughness: 0.48,
      metalness: 0.04,
    });
    this.finMaterial = new THREE.MeshStandardMaterial({
      color: finColor,
      flatShading: true,
      roughness: 0.55,
      metalness: 0.02,
    });
    const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0xf7fff8, roughness: 0.3 });
    const pupilMaterial = new THREE.MeshStandardMaterial({ color: 0x10201f, roughness: 0.2 });
    this.materials.push(this.bodyMaterial, this.finMaterial, eyeMaterial, pupilMaterial);

    const body = new THREE.Mesh(bodyGeometry, this.bodyMaterial);
    body.scale.set(FISH_BODY.scale.x, FISH_BODY.scale.y, FISH_BODY.scale.z);
    body.position.z = FISH_BODY.centerZ;
    this.visual.add(body);

    this.tail = new THREE.Group();
    this.tail.position.z = -0.96;
    const tail = new THREE.Mesh(tailGeometry, this.finMaterial);
    tail.rotation.x = -Math.PI / 2;
    tail.position.z = -0.42;
    this.tail.add(tail);
    this.visual.add(this.tail);

    const dorsal = new THREE.Mesh(finGeometry, this.finMaterial);
    dorsal.position.set(0, 0.52, -0.05);
    dorsal.rotation.z = 0.12;
    this.visual.add(dorsal);

    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(sideFinGeometry, this.finMaterial);
      fin.position.set(side * 0.52, -0.02, 0.18);
      fin.rotation.set(0.35, 0, side * 1.15);
      this.visual.add(fin);

      const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
      eye.position.set(side * 0.3, 0.2, 0.72);
      this.visual.add(eye);

      const pupil = new THREE.Mesh(pupilGeometry, pupilMaterial);
      pupil.position.set(side * 0.33, 0.21, 0.83);
      this.visual.add(pupil);
    }

    const shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x022b2d,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.materials.push(shadowMaterial);
    const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -WORLD.fishY + 0.035;
    shadow.scale.set(1.15, 0.8, 1);
    this.group.add(shadow);

    if (local) {
      const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0xffe4a1,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.materials.push(ringMaterial);
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -WORLD.fishY + 0.045;
      this.group.add(ring);
    } else {
      const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0xc8fff4,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.materials.push(ringMaterial);
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -WORLD.fishY + 0.045;
      this.group.add(ring);
    }

    this.labelTexture = makeLabelTexture(username, local);
    this.labelMaterial = new THREE.SpriteMaterial({
      map: this.labelTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.label = new THREE.Sprite(this.labelMaterial);
    this.label.scale.set(5.1, 1.28, 1);
    this.label.position.y = 2.3;
    this.label.renderOrder = 20;
    this.group.add(this.label);

    // The bubble sits above the name and starts hidden.
    this.emoteMaterial = new THREE.SpriteMaterial({
      map: emoteTexture(0),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      opacity: 0,
    });
    this.emote = new THREE.Sprite(this.emoteMaterial);
    this.emote.scale.set(2.1, 2.1, 1);
    this.emote.position.y = 3.35;
    this.emote.renderOrder = 21;
    this.emote.visible = false;
    this.group.add(this.emote);

    // The message takes the same slot, above the name; a fish never wears both
    // bubbles at once. Its map is built on the first message, so a fish that
    // never talks pays nothing.
    this.messageMaterial = new THREE.SpriteMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      opacity: 0,
    });
    this.message = new THREE.Sprite(this.messageMaterial);
    this.message.scale.set(this.messageScale.x, this.messageScale.y, 1);
    this.message.position.y = this.messageBaseY;
    this.message.renderOrder = 22;
    this.message.visible = false;
    this.group.add(this.message);

    this.wear(this.currentLook.accessory);
  }

  setPosition(x: number, z: number): void {
    this.group.position.set(x, WORLD.fishY, z);
  }

  setHeading(heading: number): void {
    this.group.rotation.y = heading;
  }

  setName(username: string): void {
    if (username === this.currentName) {
      return;
    }

    this.currentName = username;
    this.labelTexture.dispose();
    this.labelTexture = makeLabelTexture(username, this.local);
    this.labelMaterial.map = this.labelTexture;
    this.labelMaterial.needsUpdate = true;
  }

  /** Recolours the fish and changes what it wears, without rebuilding it. */
  setLook(look: FishLook): void {
    const next = normalizeLook(look);

    if (next.color !== this.currentLook.color) {
      this.currentLook = { ...this.currentLook, color: next.color };
      this.paint();
    }

    if (next.accessory !== this.currentLook.accessory) {
      this.currentLook = { ...this.currentLook, accessory: next.accessory };
      this.wear(next.accessory);
    }
  }

  private paint(): void {
    const color = new THREE.Color().setHSL(paletteHue(this.currentLook.color) / 360, 0.68, 0.55);
    this.bodyMaterial.color.copy(color);
    this.bodyMaterial.emissive.copy(color).multiplyScalar(0.1);
    this.finMaterial.color.copy(color).multiplyScalar(0.72);
  }

  private wear(index: number): void {
    this.accessoryGroup?.removeFromParent();
    this.accessoryGroup = null;

    if (index < 0) {
      return;
    }

    const mesh = createAccessoryMesh(index);
    if (!mesh) {
      return;
    }

    this.accessoryGroup = mesh;
    this.visual.add(mesh);
  }

  setScore(score: number): void {
    if (score === this.currentScore) {
      return;
    }

    this.currentScore = score;
    const scale = 1.12 + Math.min(score / RULES.scoreScaleScore, RULES.scoreScaleMax);
    this.visual.scale.setScalar(scale);
    this.label.position.y = 2.2 + (scale - 1.12) * 1.05;
  }

  /** Raises an emote bubble for a moment, above the name. */
  showEmote(index: number, nowSeconds: number): void {
    this.emoteUntil = nowSeconds + EMOTE.showMs / 1000;
    this.emoteMaterial.map = emoteTexture(clampEmote(index));
    this.emoteMaterial.needsUpdate = true;
    this.emoteMaterial.opacity = 1;
    this.emote.visible = true;

    // One bubble per fish: an emote takes the slot a message would use.
    this.message.visible = false;
    this.messageMaterial.opacity = 0;
  }

  /** Raises a speech bubble with the message, above the name. */
  showMessage(text: string, nowSeconds: number): void {
    const bubble = makeMessageTexture(text);
    const previous = this.messageTexture;
    this.messageTexture = bubble.texture;
    this.messageMaterial.map = bubble.texture;
    this.messageMaterial.needsUpdate = true;

    // Messages are the only per-fish textures, so the old one has to go.
    if (previous) {
      previous.dispose();
    }

    this.messageScale = { x: bubble.width, y: bubble.height };
    this.message.scale.set(bubble.width, bubble.height, 1);
    // The bubble hangs above the name pill, whatever size the fish has grown to.
    this.messageBaseY =
      this.label.position.y + this.label.scale.y / 2 + bubble.height / 2 + 0.45;
    this.message.position.y = this.messageBaseY;
    this.messageUntil = nowSeconds + MESSAGE.showMs / 1000;
    this.messageMaterial.opacity = 1;
    this.message.visible = true;

    this.emote.visible = false;
    this.emoteMaterial.opacity = 0;
  }

  /**
   * The line took the fish: it thrashes and glows red until the hook is shaken
   * off. The body colour is painted back on the first frame after that.
   */
  setHooked(nowSeconds: number, durationMs: number): void {
    this.hookedUntil = nowSeconds + Math.max(0, durationMs) / 1000;
    this.hooked = true;
  }

  update(time: number, speed: number): void {
    const bob = Math.sin(time * 2.2 + this.phase) * 0.06;
    this.visual.position.y = bob;

    if (time < this.hookedUntil) {
      const pulse = 0.25 + Math.abs(Math.sin(time * 9 + this.phase)) * 0.55;
      this.visual.rotation.z = Math.sin(time * 21 + this.phase) * 0.16;
      this.visual.rotation.y = Math.sin(time * 26 + this.phase) * 0.24;
      this.bodyMaterial.emissive.setHex(0xff3b2f).multiplyScalar(pulse);
    } else {
      this.visual.rotation.z = Math.sin(time * 1.7 + this.phase) * 0.035;
      this.visual.rotation.y = 0;
      // The colour is painted back once, when the hook lets go.
      if (this.hooked) {
        this.hooked = false;
        this.paint();
      }
    }

    const wag = 0.15 + Math.min(speed / 14, 0.23);
    this.tail.rotation.y = Math.sin(time * (3.1 + speed * 1.55) + this.phase) * wag;
    this.label.position.y = 2.2 + (this.visual.scale.x - 1.12) * 1.05 + bob * 0.45;

    if (this.emote.visible) {
      const left = this.emoteUntil - time;
      if (left <= 0) {
        this.emote.visible = false;
        this.emoteMaterial.opacity = 0;
      } else {
        // It pops in quickly and fades out over the last moments.
        const shown = EMOTE.showMs / 1000 - left;
        const appear = Math.min(1, shown / 0.14);
        const fade = Math.min(1, left / 0.45);
        const size = 1.1 + appear * 1.15;
        this.emote.scale.set(size, size, 1);
        this.emoteMaterial.opacity = fade;
        this.emote.position.y = 3.35 + Math.sin(time * 3.4 + this.phase) * 0.07;
      }
    }

    if (this.message.visible) {
      const left = this.messageUntil - time;
      if (left <= 0) {
        this.message.visible = false;
        this.messageMaterial.opacity = 0;
      } else {
        // It pops in quickly and fades out over the last half second.
        const shown = MESSAGE.showMs / 1000 - left;
        const appear = Math.min(1, shown / 0.16);
        const fade = Math.min(1, left / 0.5);
        const size = 0.86 + appear * 0.14;
        this.message.scale.set(this.messageScale.x * size, this.messageScale.y * size, 1);
        this.messageMaterial.opacity = fade;
        this.message.position.y = this.messageBaseY + Math.sin(time * 3.4 + this.phase) * 0.07;
      }
    }
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.labelTexture.dispose();
    this.labelMaterial.dispose();
    // The emote textures are shared by every fish, so only the material goes.
    this.emoteMaterial.dispose();
    // A message texture belongs to this fish alone.
    this.messageMaterial.dispose();
    this.messageTexture?.dispose();

    for (const material of this.materials) {
      material.dispose();
    }
  }
}
