// PULAU BERAPI — keyboard, mouse and touch input.
// Held keys give analog steering; one-shot presses (confirm, gadget, pause)
// are queued as bit flags and taken once by the loop, so a press between two
// frames is never lost and never counted twice.
export const ACTION_CONFIRM = 1;
export const ACTION_GADGET = 2;
export const ACTION_PAUSE = 4;
export const ACTION_MUSIC = 8;
export const ACTION_RESTART = 16;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const DRIFT = new Set(['ShiftLeft', 'ShiftRight']);
const GADGET = new Set(['Space']);
const CONFIRM = new Set(['Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const MUSIC = new Set(['KeyM']);
const RESTART = new Set(['KeyR']);

export function createInput(canvas) {
  let left = false;
  let right = false;
  let up = false;
  let down = false;
  let drift = false;
  let actions = 0;
  // Touch: left joystick (steer + gas) + right buttons (gadget / drift).
  const touch = { active: false, mx: 0, my: 0, drift: false, gadget: false };
  let joyId = null;
  let joyBase = null;

  function key(e, isDown) {
    if (LEFT.has(e.code)) left = isDown;
    else if (RIGHT.has(e.code)) right = isDown;
    else if (UP.has(e.code)) up = isDown;
    else if (DOWN.has(e.code)) down = isDown;
    else if (DRIFT.has(e.code)) drift = isDown;
    else if (GADGET.has(e.code)) { if (isDown && !e.repeat) actions |= ACTION_GADGET; }
    else if (CONFIRM.has(e.code)) { if (isDown && !e.repeat) actions |= ACTION_CONFIRM; }
    else if (PAUSE.has(e.code)) { if (isDown && !e.repeat) actions |= ACTION_PAUSE; }
    else if (MUSIC.has(e.code)) { if (isDown && !e.repeat) actions |= ACTION_MUSIC; }
    else if (RESTART.has(e.code)) { if (isDown && !e.repeat) actions |= ACTION_RESTART; }
    else return false;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    return true;
  }
  window.addEventListener('keydown', (e) => key(e, true));
  window.addEventListener('keyup', (e) => key(e, false));
  window.addEventListener('blur', () => {
    left = right = up = down = drift = false;
    touch.active = false;
    touch.mx = 0;
    touch.my = 0;
  });

  // Mouse: hold the canvas = gas; click the on-screen gadget button = gadget.
  let mouseGas = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    mouseGas = true;
  });
  window.addEventListener('pointerup', () => { mouseGas = false; });

  // Touch joystick: left half steers + gas, right side has GADGET / DRIFT zones.
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    for (const t of e.changedTouches) {
      const x = (t.clientX - rect.left) / rect.width;
      const y = (t.clientY - rect.top) / rect.height;
      if (x < 0.45 && joyId === null) {
        joyId = t.identifier;
        joyBase = { x, y };
        touch.active = true;
      } else if (x > 0.8 && y > 0.6) {
        touch.gadget = true;
        actions |= ACTION_GADGET;
      } else if (x > 0.62 && y > 0.6) {
        touch.drift = true;
      }
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    for (const t of e.changedTouches) {
      if (t.identifier === joyId && joyBase) {
        const x = (t.clientX - rect.left) / rect.width;
        const y = (t.clientY - rect.top) / rect.height;
        touch.mx = Math.max(-1, Math.min(1, (x - joyBase.x) * 4));
        touch.my = Math.max(-1, Math.min(1, (y - joyBase.y) * 4));
      }
    }
  }, { passive: false });
  function touchEnd(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        joyId = null;
        joyBase = null;
        touch.active = false;
        touch.mx = 0;
        touch.my = 0;
      }
    }
    if (e.touches.length === 0) touch.drift = false;
  }
  canvas.addEventListener('touchend', touchEnd);
  canvas.addEventListener('touchcancel', touchEnd);

  return {
    touch,
    /** Analog steering -1..1. */
    steer() {
      if (touch.active) return touch.mx;
      return (right ? 1 : 0) - (left ? 1 : 0);
    },
    gas() {
      if (touch.active) return touch.my < -0.2 || mouseGas;
      return up || mouseGas;
    },
    brake() {
      if (touch.active) return touch.my > 0.35;
      return down;
    },
    drift() {
      return drift || touch.drift;
    },
    /** Snapshot for the fixed-step update. */
    read() {
      return {
        steer: this.steer(),
        gas: this.gas(),
        brake: this.brake(),
        drift: this.drift(),
      };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    queuePress(kind) {
      if (kind === 'item') actions |= ACTION_GADGET;
      if (kind === 'confirm') actions |= ACTION_CONFIRM;
    },
    /** Direct overrides for the autopilot / probes. */
    setVirtual(v) {
      if (v.steer !== undefined) touch.mx = v.steer;
      if (v.gas !== undefined) touch.my = v.gas ? -1 : 0;
      if (v.drift !== undefined) touch.drift = v.drift;
      touch.active = true;
    },
    clearVirtual() {
      touch.active = false;
      touch.mx = 0;
      touch.my = 0;
      touch.drift = false;
    },
  };
}
