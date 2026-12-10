import { describe, expect, it } from 'vitest';
import { InputController, screenAxesToWorld } from './input';

// The action queue does not touch the DOM, so an element stub is enough; it
// needs a `style` for the joystick knob reset in `clear()`.
function element(): HTMLElement {
  return { style: {} } as unknown as HTMLElement;
}

function controller(): InputController {
  return new InputController(element(), element());
}

describe('screenAxesToWorld', () => {
  it('maps W to the top-left of the isometric view', () => {
    const world = screenAxesToWorld(0, 1);
    expect(world.x).toBeCloseTo(-Math.SQRT1_2);
    expect(world.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('maps D to the top-right of the isometric view', () => {
    const world = screenAxesToWorld(1, 0);
    expect(world.x).toBeCloseTo(Math.SQRT1_2);
    expect(world.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('keeps a neutral input neutral', () => {
    const world = screenAxesToWorld(0, 0);
    expect(Math.abs(world.x)).toBe(0);
    expect(Math.abs(world.z)).toBe(0);
  });
});

describe('action queue', () => {
  it('hands out one action per press', () => {
    const input = controller();
    expect(input.takeAction()).toBe(false);

    input.queueAction();
    expect(input.takeAction()).toBe(true);
    expect(input.takeAction()).toBe(false);
  });

  it('keeps only one action when pressed twice before it is taken', () => {
    const input = controller();
    input.queueAction();
    input.queueAction();

    expect(input.takeAction()).toBe(true);
    expect(input.takeAction()).toBe(false);
  });

  it('drops a queued action when the input is cleared', () => {
    const input = controller();
    input.queueAction();
    input.clear();

    expect(input.takeAction()).toBe(false);
  });

  it('keeps the hold apart from the queued press', () => {
    const input = controller();
    input.holdAction();

    expect(input.isActionHeld()).toBe(true);
    expect(input.takeAction()).toBe(false);

    input.releaseAction();
    expect(input.isActionHeld()).toBe(false);
  });

  it('keeps firing after the queued press is taken', () => {
    const input = controller();
    input.holdAction();
    input.queueAction();

    expect(input.takeAction()).toBe(true);
    expect(input.isActionHeld()).toBe(true);
  });

  it('drops the hold when the input is cleared', () => {
    const input = controller();
    input.holdAction();
    input.clear();

    expect(input.isActionHeld()).toBe(false);
  });
});
