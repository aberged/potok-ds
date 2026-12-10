const INV_SQRT2 = Math.SQRT1_2;

const TEXT_ENTRY = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export type Axes = { x: number; y: number };

/**
 * A field that takes typed characters. The arena listens on `window`, so
 * without this the message box would swim the fish and swallow the letters it
 * is meant to receive.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return TEXT_ENTRY.has(target.tagName) || target.isContentEditable;
}

/** Space and either Shift fire the dash; the arena has one action. */
function isActionKey(code: string): boolean {
  return code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight';
}

export function screenAxesToWorld(x: number, y: number): { x: number; z: number } {
  // W moves toward the top of the screen, which is diagonally away from the
  // fixed isometric camera in world space.
  return {
    x: (x - y) * INV_SQRT2,
    z: (-x - y) * INV_SQRT2,
  };
}

function normalizeAxes(x: number, y: number): Axes {
  const length = Math.hypot(x, y);
  if (length > 1) {
    return { x: x / length, y: y / length };
  }
  return { x, y };
}

export class InputController {
  private readonly keys = new Set<string>();
  private readonly joystickBase: HTMLElement;
  private readonly joystickKnob: HTMLElement;
  private joystickX = 0;
  private joystickY = 0;
  private pointerId: number | null = null;
  private actionQueued = false;
  private actionHeld = false;
  private attached = false;

  constructor(joystickBase: HTMLElement, joystickKnob: HTMLElement) {
    this.joystickBase = joystickBase;
    this.joystickKnob = joystickKnob;
  }

  attach(): void {
    if (this.attached) {
      return;
    }
    this.attached = true;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerEnd);
    window.addEventListener('pointercancel', this.handlePointerEnd);
    this.joystickBase.addEventListener('pointerdown', this.handlePointerDown);
  }

  detach(): void {
    if (!this.attached) {
      return;
    }
    this.attached = false;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerEnd);
    window.removeEventListener('pointercancel', this.handlePointerEnd);
    this.joystickBase.removeEventListener('pointerdown', this.handlePointerDown);
    this.clear();
  }

  getAxes(): Axes {
    let x = this.joystickX;
    let y = this.joystickY;

    if (this.keys.has('up')) {
      y += 1;
    }
    if (this.keys.has('down')) {
      y -= 1;
    }
    if (this.keys.has('left')) {
      x -= 1;
    }
    if (this.keys.has('right')) {
      x += 1;
    }

    return normalizeAxes(x, y);
  }

  clear(): void {
    this.keys.clear();
    this.releaseJoystick();
    this.actionQueued = false;
    this.actionHeld = false;
  }

  /** Queues one dash; a second press before `takeAction` adds nothing. */
  queueAction(): void {
    this.actionQueued = true;
  }

  /** True once per queued press; holding is a separate flag, not a press. */
  takeAction(): boolean {
    if (!this.actionQueued) {
      return false;
    }

    this.actionQueued = false;
    return true;
  }

  /** A held action keeps firing through the cooldown's gate, not the queue. */
  holdAction(): void {
    this.actionHeld = true;
  }

  releaseAction(): void {
    this.actionHeld = false;
  }

  isActionHeld(): boolean {
    return this.actionHeld;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    // A key that belongs to a text field is not a swim or a dash. `keyup` is
    // left alone so a key held before the field took focus still releases.
    if (isTypingTarget(event.target)) {
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    if (isActionKey(event.code)) {
      event.preventDefault();
      // The first press fires at once; staying down repeats it as soon as the
      // cooldown allows, so the player does not have to tap again.
      this.holdAction();
      if (!event.repeat) {
        this.queueAction();
      }
      return;
    }

    const key = this.mapKey(event.code);
    if (!key) {
      return;
    }

    event.preventDefault();
    this.keys.add(key);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (isActionKey(event.code)) {
      this.releaseAction();
      return;
    }

    const key = this.mapKey(event.code);
    if (key) {
      this.keys.delete(key);
    }
  };

  private readonly handleBlur = (): void => {
    this.clear();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.pointerId !== null) {
      return;
    }

    event.preventDefault();
    this.pointerId = event.pointerId;
    this.joystickBase.setPointerCapture(event.pointerId);
    this.updateJoystick(event);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointerId) {
      return;
    }

    event.preventDefault();
    this.updateJoystick(event);
  };

  private readonly handlePointerEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointerId) {
      return;
    }

    this.releaseJoystick();
  };

  private updateJoystick(event: PointerEvent): void {
    const rect = this.joystickBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const radius = Math.max(24, rect.width * 0.34);
    const dx = event.clientX - centerX;
    const dy = event.clientY - centerY;
    const distance = Math.hypot(dx, dy);
    const limit = Math.min(1, distance / radius);
    const nx = distance > 0.001 ? (dx / distance) * limit : 0;
    const ny = distance > 0.001 ? (-dy / distance) * limit : 0;

    this.joystickX = nx;
    this.joystickY = ny;
    this.joystickKnob.style.transform = `translate(${nx * radius}px, ${-ny * radius}px)`;
  }

  private releaseJoystick(): void {
    this.pointerId = null;
    this.joystickX = 0;
    this.joystickY = 0;
    this.joystickKnob.style.transform = 'translate(0px, 0px)';
  }

  private mapKey(code: string): 'up' | 'down' | 'left' | 'right' | null {
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        return 'up';
      case 'KeyS':
      case 'ArrowDown':
        return 'down';
      case 'KeyA':
      case 'ArrowLeft':
        return 'left';
      case 'KeyD':
      case 'ArrowRight':
        return 'right';
      default:
        return null;
    }
  }
}
