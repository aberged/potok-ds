import * as THREE from 'three';
import { RULES, WORLD } from './config';
import { hashUnit } from './rng';

const bodyGeometry = new THREE.SphereGeometry(0.8, 10, 7);
const tailGeometry = new THREE.ConeGeometry(0.55, 1.1, 4);
const finGeometry = new THREE.ConeGeometry(0.28, 0.75, 3);
const sideFinGeometry = new THREE.ConeGeometry(0.18, 0.6, 3);
const eyeGeometry = new THREE.SphereGeometry(0.13, 8, 6);
const pupilGeometry = new THREE.SphereGeometry(0.065, 6, 5);
const shadowGeometry = new THREE.CircleGeometry(0.95, 22);
const ringGeometry = new THREE.RingGeometry(1.02, 1.14, 32);

export function playerHue(profileId: number): number {
  return hashUnit(profileId);
}

export function playerColorCss(profileId: number): string {
  return `hsl(${Math.round(playerHue(profileId) * 360)} 68% 58%)`;
}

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

export class PlayerFish {
  readonly group: THREE.Group;
  private readonly visual: THREE.Group;
  private readonly tail: THREE.Group;
  private readonly label: THREE.Sprite;
  private readonly labelMaterial: THREE.SpriteMaterial;
  private labelTexture: THREE.CanvasTexture;
  private readonly materials: THREE.Material[] = [];
  private readonly phase: number;
  private readonly local: boolean;
  private currentName: string;
  private currentScore = -1;

  constructor(profileId: number, username: string, local: boolean) {
    this.group = new THREE.Group();
    this.visual = new THREE.Group();
    this.group.add(this.visual);
    this.phase = hashUnit(profileId) * Math.PI * 2;
    this.local = local;
    this.currentName = username;

    const color = new THREE.Color().setHSL(playerHue(profileId), 0.68, 0.55);
    const finColor = color.clone().multiplyScalar(0.72);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color.clone().multiplyScalar(0.1),
      flatShading: true,
      roughness: 0.48,
      metalness: 0.04,
    });
    const finMaterial = new THREE.MeshStandardMaterial({
      color: finColor,
      flatShading: true,
      roughness: 0.55,
      metalness: 0.02,
    });
    const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0xf7fff8, roughness: 0.3 });
    const pupilMaterial = new THREE.MeshStandardMaterial({ color: 0x10201f, roughness: 0.2 });
    this.materials.push(bodyMaterial, finMaterial, eyeMaterial, pupilMaterial);

    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.scale.set(0.82, 0.56, 1.12);
    body.position.z = 0.1;
    this.visual.add(body);

    this.tail = new THREE.Group();
    this.tail.position.z = -0.96;
    const tail = new THREE.Mesh(tailGeometry, finMaterial);
    tail.rotation.x = -Math.PI / 2;
    tail.position.z = -0.42;
    this.tail.add(tail);
    this.visual.add(this.tail);

    const dorsal = new THREE.Mesh(finGeometry, finMaterial);
    dorsal.position.set(0, 0.52, -0.05);
    dorsal.rotation.z = 0.12;
    this.visual.add(dorsal);

    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(sideFinGeometry, finMaterial);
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

  setScore(score: number): void {
    if (score === this.currentScore) {
      return;
    }

    this.currentScore = score;
    const scale = 1.12 + Math.min(score / RULES.scoreScaleScore, RULES.scoreScaleMax);
    this.visual.scale.setScalar(scale);
    this.label.position.y = 2.2 + (scale - 1.12) * 1.05;
  }

  update(time: number, speed: number): void {
    const bob = Math.sin(time * 2.2 + this.phase) * 0.06;
    this.visual.position.y = bob;
    this.visual.rotation.z = Math.sin(time * 1.7 + this.phase) * 0.035;
    const wag = 0.15 + Math.min(speed / 14, 0.23);
    this.tail.rotation.y = Math.sin(time * (3.1 + speed * 1.55) + this.phase) * wag;
    this.label.position.y = 2.2 + (this.visual.scale.x - 1.12) * 1.05 + bob * 0.45;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.labelTexture.dispose();
    this.labelMaterial.dispose();

    for (const material of this.materials) {
      material.dispose();
    }
  }
}
