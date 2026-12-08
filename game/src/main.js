// Night Match — entry point: the loop, the screens and the ?shot= states the
// screenshots are taken from (the same idea as the kit starter's shots.json).
import { W, H } from './config.js';
import { makeRng, seedFromUrl } from './random.js';
import { AudioSys } from './audio.js';
import { Input } from './input.js';
import { World } from './world.js';
import { render } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const rng = makeRng(seedFromUrl());
const audio = new AudioSys();
const input = new Input();
input.attach(canvas);
const world = new World(rng, audio);

// Screenshot states: ?shot=start (title), ?shot=play (mid-match),
// ?shot=goal (celebration), ?shot=end (full time). Plain play has no param.
const shot = new URLSearchParams(window.location.search).get('shot');
if (shot) world.setShot(shot);

// A small debug hook for driving the game in headless tests. It only reads
// and nudges state; it changes nothing about how the game plays.
window.__nm = {
  world,
  start: () => world.startMatch(),
  goal: (team) => world.goalScored(team || 'red'),
  setClock: (s) => { world.clock = s; },
  state: () => world.state,
  score: () => ({ ...world.score }),
  ball: () => ({ x: world.ball.x, y: world.ball.y, vx: world.ball.vx, vy: world.ball.vy, owner: world.ball.owner ? world.ball.owner.id : null }),
};

let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  // Clamp a tab-switch hitch so physics never explodes.
  if (dt > 1 / 20) dt = 1 / 20;
  if (dt <= 0) dt = 1 / 60;

  world.update(dt, input);
  render(ctx, world);
  input.endFrame();
  requestAnimationFrame(frame);
}

// Keep the canvas crisp: fixed internal resolution, CSS scales it.
function fit() {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
window.addEventListener('resize', fit);
fit();
document.addEventListener('visibilitychange', () => {
  last = performance.now();
});

requestAnimationFrame(frame);
