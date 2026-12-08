// Keyboard + mouse state. Movement keys are read every frame; action keys
// (Space / X) are edge-triggered through pressed() so a tap is one action.
const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'Space', 'KeyX', 'KeyZ', 'ShiftLeft', 'ShiftRight', 'Enter',
  'KeyM', 'KeyP', 'Escape',
]);

export class Input {
  constructor() {
    this.down = new Set();
    this.prevDown = new Set();
    this.justPressed = new Set();
    this.mouse = { x: 0, y: 0, clicked: false };
  }

  attach(canvas) {
    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.justPressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.justPressed.clear();
    });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * 1280;
      this.mouse.y = ((e.clientY - r.top) / r.height) * 720;
    });
    canvas.addEventListener('mousedown', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * 1280;
      this.mouse.y = ((e.clientY - r.top) / r.height) * 720;
      this.mouse.clicked = true;
    });
  }

  // True while the key is held.
  held(code) {
    return this.down.has(code);
  }

  // True once, on the frame the key went down. Consumed by the caller.
  pressed(code) {
    return this.justPressed.has(code);
  }

  // True once, on the frame the key went up.
  released(code) {
    return this.prevDown.has(code) && !this.down.has(code);
  }

  // Movement vector from WASD / arrows, normalised. {x, y} in [-1, 1].
  moveVec() {
    let x = 0;
    let y = 0;
    if (this.down.has('ArrowLeft') || this.down.has('KeyA')) x -= 1;
    if (this.down.has('ArrowRight') || this.down.has('KeyD')) x += 1;
    if (this.down.has('ArrowUp') || this.down.has('KeyW')) y -= 1;
    if (this.down.has('ArrowDown') || this.down.has('KeyS')) y += 1;
    if (x !== 0 && y !== 0) {
      x *= Math.SQRT1_2;
      y *= Math.SQRT1_2;
    }
    return { x, y };
  }

  sprinting() {
    return this.down.has('ShiftLeft') || this.down.has('ShiftRight');
  }

  // Call at the end of every frame: edges live for exactly one frame.
  endFrame() {
    this.prevDown = new Set(this.down);
    this.justPressed.clear();
    this.mouse.clicked = false;
  }
}
