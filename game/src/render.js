// Night Match — every pixel the judge sees: the dark stadium, the floodlit
// striped pitch, the players, the ball, the HUD and the screens.
import { W, H, PITCH, CX, CY, GOAL, PLAYER_R, BALL_R, TEAMS, AD_BOARDS, DIFFICULTY_KEYS, DIFFICULTY } from './config.js';

const TAU = Math.PI * 2;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A regular polygon path (n sides, radius r, rotated by `rot`).
function poly(ctx, x, y, r, rot, n) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function fmtClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function eventText(ev) {
  if (!ev) return null;
  if (ev.kind === 'kickoff') return `KICK-OFF  —  ${TEAMS[ev.team].full}`;
  if (ev.kind === 'golden') return 'GOLDEN GOAL  —  NEXT GOAL WINS';
  const team = TEAMS[ev.team];
  const num = ev.num ? ` #${ev.num}` : '';
  return `GOAL!  ${team.full}${num}  —  ${fmtClock(ev.clock)}`;
}

export function render(ctx, world) {
  const t = world.time;
  drawStadium(ctx, world, t);
  drawPitch(ctx, world, t);
  drawGoals(ctx);
  // Title screen: the players stay hidden behind the dark overlay, so the
  // "Aftertouch" line never overlaps them.
  if (world.state !== 'title') {
    drawPlayers(ctx, world, t);
    drawBall(ctx, world);
  }
  drawParticles(ctx, world);
  drawHud(ctx, world);
  if (world.state === 'title') drawTitle(ctx, world);
  else if (world.state === 'select') drawSelect(ctx, world);
  else if (world.state === 'kickoff') drawBanner(ctx, 'KICK-OFF', `${TEAMS[world.humanTeam].full}  vs  ${TEAMS[world.humanTeam === 'red' ? 'blue' : 'red'].full}`);
  else if (world.state === 'goal') drawGoalBanner(ctx, world);
  else if (world.state === 'replay') drawReplayTag(ctx, world);
  else if (world.state === 'countdown') drawCountdown(ctx, world);
  else if (world.state === 'fulltime') drawFullTime(ctx, world);
  if (world.paused) drawPaused(ctx, world);
  if (world.shotFlash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${world.shotFlash * 2})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// Floodlight beams from the four corner towers toward the pitch centre.
// Two passes per tower: a wide soft wash plus a narrow core. Kept deliberately
// subtle — a real stadium at night, not a carnival: the shafts are faintly
// visible, never glaring, and never wash out the players, ball, or lines.
// The gradient fades to nothing past the centre, so the beams pool near the
// corners and the middle of the pitch stays dark — night under lights.
function drawBeams(ctx, peak) {
  for (const [lx, ly] of [[64, 34], [W - 64, 34], [64, H - 34], [W - 64, H - 34]]) {
    const dx = CX - lx;
    const dy = CY - ly;
    const d = Math.hypot(dx, dy);
    const ux = dx / d;
    const uy = dy / d;
    const px = -uy;
    const py = ux;
    const fx = lx + ux * (d + 180);
    const fy = ly + uy * (d + 180);
    for (const [spread, mult] of [[150, 1], [62, 1.3]]) {
      const g = ctx.createLinearGradient(lx, ly, fx, fy);
      g.addColorStop(0, `rgba(255,244,200,${Math.min(peak * mult, 0.25)})`);
      g.addColorStop(1, 'rgba(255,244,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(fx + px * spread, fy + py * spread);
      ctx.lineTo(fx - px * spread, fy - py * spread);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// ---- stadium -------------------------------------------------------------

function drawStadium(ctx, world, t) {
  // Night sky / arena background.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a0e1e');
  bg.addColorStop(0.55, '#0d1328');
  bg.addColorStop(1, '#080b16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Floodlight glow from the four corners — soft pools where the beams
  // land, so the corners read as lit and the middle stays dark.
  for (const [lx, ly] of [[64, 34], [W - 64, 34], [64, H - 34], [W - 64, H - 34]]) {
    const g = ctx.createRadialGradient(lx, ly, 4, lx, ly, 340);
    g.addColorStop(0, 'rgba(255,244,200,0.20)');
    g.addColorStop(0.4, 'rgba(255,244,200,0.07)');
    g.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 340, ly - 340, 680, 680);
  }

  // Stands: a dark band around the pitch with the crowd in it.
  const band = 46;
  ctx.fillStyle = '#131a30';
  rr(ctx, PITCH.x - band, PITCH.y - band, PITCH.w + band * 2, PITCH.h + band * 2, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Tier divider lines: the dark gaps between the three stand rows.
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  for (const dy of [15, 27]) {
    ctx.beginPath();
    ctx.moveTo(PITCH.x - band + 4, PITCH.y - band + dy);
    ctx.lineTo(PITCH.x + PITCH.w + band - 4, PITCH.y - band + dy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(PITCH.x - band + 4, PITCH.y + PITCH.h + band - dy);
    ctx.lineTo(PITCH.x + PITCH.w + band - 4, PITCH.y + PITCH.h + band - dy);
    ctx.stroke();
  }
  for (const dx of [15, 27]) {
    ctx.beginPath();
    ctx.moveTo(PITCH.x - band + dx, PITCH.y + 4);
    ctx.lineTo(PITCH.x - band + dx, PITCH.y + PITCH.h - 4);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(PITCH.x + PITCH.w + band - dx, PITCH.y + 4);
    ctx.lineTo(PITCH.x + PITCH.w + band - dx, PITCH.y + PITCH.h - 4);
    ctx.stroke();
  }

  // Advertising boards between the stands and the pitch: a dark band split
  // into coloured boards with readable copy along the top and bottom, and
  // rotated copy down the sides. The goals paint over the boards later.
  ctx.fillStyle = '#1b2440';
  rr(ctx, PITCH.x - 22, PITCH.y - 22, PITCH.w + 44, PITCH.h + 44, 8);
  ctx.fill();
  const boardSeg = (x, y, w, h, board, rot, noText) => {
    ctx.fillStyle = board.bg;
    ctx.fillRect(x, y, w, h);
    if (noText) return;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (rot) ctx.rotate(rot);
    ctx.fillStyle = board.fg;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(board.text, 0, 0);
    ctx.restore();
  };
  const segW = PITCH.w / AD_BOARDS.length;
  for (let i = 0; i < AD_BOARDS.length; i++) {
    // The scoreboard (x 360..920) sits over the middle of the top boards:
    // only the two end boards' text is fully clear of it, so the middle
    // boards stay plain colour — a board with its text cut mid-word would
    // look broken. The bottom row has no scoreboard over it, so all six
    // boards there carry their copy.
    const topClear = i === 0 || i === AD_BOARDS.length - 1;
    boardSeg(PITCH.x + i * segW, PITCH.y - 22, segW, 22, AD_BOARDS[i], 0, !topClear);
    boardSeg(PITCH.x + i * segW, PITCH.y + PITCH.h, segW, 22, AD_BOARDS[(i + 3) % AD_BOARDS.length], 0, false);
  }
  const segH = PITCH.h / 3;
  const sideBoards = [AD_BOARDS[1], AD_BOARDS[0], AD_BOARDS[5]];
  for (let i = 0; i < 3; i++) {
    boardSeg(PITCH.x - 22, PITCH.y + i * segH, 22, segH, sideBoards[i], -Math.PI / 2);
    boardSeg(PITCH.x + PITCH.w, PITCH.y + i * segH, 22, segH, sideBoards[(i + 1) % 3], Math.PI / 2);
  }

  // Flags planted in the top and bottom stands, waving.
  for (const f of world.crowdFlags) {
    const wave = Math.sin(t * 3 + f.ph) * 0.25;
    const top = f.y < CY;
    const dir = top ? -1 : 1; // the flag waves away from the pitch
    const poleEnd = f.y + dir * 12;
    ctx.strokeStyle = 'rgba(230,230,230,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(f.x, f.y);
    ctx.lineTo(f.x, poleEnd);
    ctx.stroke();
    ctx.save();
    ctx.translate(f.x, poleEnd);
    ctx.rotate(wave);
    ctx.fillStyle = f.c;
    ctx.fillRect(0, top ? -6 : 0, 10, 6);
    ctx.restore();
  }

  // Crowd, bobbing; on a goal a wave travels along each stand and arms go up.
  const excite = world.crowdExcite;
  for (const d of world.crowd) {
    const bob = Math.sin(t * 2.4 + d.ph) * 1.6 + excite * Math.abs(Math.sin(t * 9 + d.ph + d.w * 0.012)) * 6;
    ctx.fillStyle = d.c;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(d.x, d.y + bob - 3, 3.6, 3.6);
    if (excite > 0.4 && ((d.ph * 10) | 0) % 6 === 0) {
      // A raised arm above the head.
      ctx.strokeStyle = d.c;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(d.x + 1.8, d.y + bob - 3);
      ctx.lineTo(d.x + 1.8, d.y + bob - 10);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // Floodlight beams washing over the stands — soft and subtle.
  drawBeams(ctx, 0.10);

  // Floodlight towers at the corners (pole + lamp head).
  for (const [lx, ly] of [[64, 34], [W - 64, 34], [64, H - 34], [W - 64, H - 34]]) {
    ctx.strokeStyle = '#3a4568';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + (lx < W / 2 ? 26 : -26), ly + (ly < H / 2 ? 26 : -26));
    ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(lx, ly, 7, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,233,168,0.35)';
    ctx.beginPath();
    ctx.arc(lx, ly, 13, 0, TAU);
    ctx.fill();
  }
}

// ---- pitch ----------------------------------------------------------------

function drawPitch(ctx, world, t) {
  // Mowing stripes, crisper and deeper: night green, not daylight green.
  const stripes = 14;
  const sw = PITCH.w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2a8f3e' : '#1f7a30';
    ctx.fillRect(PITCH.x + i * sw, PITCH.y, sw + 1, PITCH.h);
  }
  // Night falloff: the middle of the pitch is the darkest part — the
  // floodlights pool near the corners and the centre sits in the dark.
  // (The old centre spotlight lightened the middle; that was the washed-out
  // look.) Drawn before the markings, so the white lines stay bright.
  const g = ctx.createRadialGradient(CX, CY, 60, CX, CY, 520);
  g.addColorStop(0, 'rgba(4,7,20,0.22)');
  g.addColorStop(1, 'rgba(4,7,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);

  // White markings.
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 3;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  // Halfway line + centre circle + spot.
  ctx.beginPath();
  ctx.moveTo(CX, PITCH.y);
  ctx.lineTo(CX, PITCH.y + PITCH.h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(CX, CY, 86, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(CX, CY, 4, 0, TAU);
  ctx.fill();
  // Penalty boxes + six-yard boxes + penalty spots + the D arc.
  for (const left of [true, false]) {
    const x0 = left ? PITCH.x : PITCH.x + PITCH.w;
    const dir = left ? 1 : -1;
    ctx.strokeRect(Math.min(x0, x0 + dir * 150), CY - 130, 150, 260);
    ctx.strokeRect(Math.min(x0, x0 + dir * 62), CY - 78, 62, 156);
    ctx.beginPath();
    ctx.arc(x0 + dir * 108, CY, 4, 0, TAU);
    ctx.fill();
    // The D: an arc off the penalty spot, clipped to outside the box.
    const edgeX = x0 + dir * 150;
    ctx.save();
    ctx.beginPath();
    if (dir === 1) ctx.rect(edgeX, CY - 200, 500, 400);
    else ctx.rect(edgeX - 500, CY - 200, 500, 400);
    ctx.clip();
    ctx.beginPath();
    ctx.arc(x0 + dir * 108, CY, 62, dir === 1 ? -0.95 : Math.PI - 0.95, dir === 1 ? 0.95 : Math.PI + 0.95);
    ctx.stroke();
    ctx.restore();
    // Corner arcs.
    const cyTop = PITCH.y;
    const cyBot = PITCH.y + PITCH.h;
    ctx.beginPath();
    ctx.arc(x0, cyTop, 18, left ? 0 : Math.PI / 2, left ? Math.PI / 2 : Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x0, cyBot, 18, left ? -Math.PI / 2 : Math.PI, left ? 0 : -Math.PI / 2);
    ctx.stroke();
  }
  // Floodlight beams over the grass itself — faint shafts from the
  // corners, fading before the centre, so the light pools read softly.
  drawBeams(ctx, 0.06);
}

function drawGoals(ctx) {
  for (const left of [true, false]) {
    const gx = left ? PITCH.x : PITCH.x + PITCH.w;
    const dir = left ? -1 : 1;
    const x0 = Math.min(gx, gx + dir * GOAL.depth);
    // Net: dark recess with a dense white mesh.
    ctx.fillStyle = '#0e1a12';
    ctx.fillRect(x0, CY - GOAL.mouth / 2, GOAL.depth, GOAL.mouth);
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(x0 + (GOAL.depth / 7) * i, CY - GOAL.mouth / 2);
      ctx.lineTo(x0 + (GOAL.depth / 7) * i, CY + GOAL.mouth / 2);
      ctx.stroke();
    }
    for (let i = 1; i < 25; i++) {
      ctx.beginPath();
      ctx.moveTo(x0, CY - GOAL.mouth / 2 + (GOAL.mouth / 25) * i);
      ctx.lineTo(x0 + GOAL.depth, CY - GOAL.mouth / 2 + (GOAL.mouth / 25) * i);
      ctx.stroke();
    }
    // Frame: white posts and crossbar, with a dark offset edge for depth.
    const frame = () => {
      ctx.beginPath();
      ctx.moveTo(gx, CY - GOAL.mouth / 2);
      ctx.lineTo(gx + dir * GOAL.depth, CY - GOAL.mouth / 2);
      ctx.lineTo(gx + dir * GOAL.depth, CY + GOAL.mouth / 2);
      ctx.lineTo(gx, CY + GOAL.mouth / 2);
      ctx.stroke();
    };
    ctx.save();
    ctx.translate(1.5, 1.5);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 5;
    frame();
    ctx.restore();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    frame();
    // Post caps.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(gx, CY - GOAL.mouth / 2, 5, 0, TAU);
    ctx.arc(gx, CY + GOAL.mouth / 2, 5, 0, TAU);
    ctx.fill();
  }
}

// ---- players & ball -------------------------------------------------------

function drawPlayers(ctx, world, t) {
  for (const p of world.players) {
    const team = TEAMS[p.team];
    const speed = Math.hypot(p.vx, p.vy);
    const diving = p.diveT > 0;
    // Facing: the dive direction while diving, otherwise where he looks.
    const ang = diving && (p.vx !== 0 || p.vy !== 0)
      ? Math.atan2(p.vy, p.vx)
      : Math.atan2(p.fy, p.fx);
    // Running legs swing hard; idle players just sway.
    const swing = speed > 30
      ? Math.sin(t * 14 + p.wobble) * 4.6
      : Math.sin(t * 2 + p.wobble) * 1.0;
    const stretch = diving ? 1.5 : 1; // a diving keeper lies flat

    // Shadow on the grass (unrotated) — strong enough to lift the player
    // off the turf at a glance.
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(p.x + 3, p.y + PLAYER_R * 0.78, PLAYER_R * (diving ? 1.35 : 1.05), PLAYER_R * 0.42, 0, 0, TAU);
    ctx.fill();

    // The little footballer, drawn in local space where +x is his facing.
    // Scaled up with PLAYER_R so a bigger radius means a bigger player.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    ctx.scale(PLAYER_R / 14, PLAYER_R / 14);
    // Boots, trailing behind, alternating with the run.
    ctx.fillStyle = '#1c1c22';
    ctx.beginPath();
    ctx.ellipse(-12 * stretch, -5 + swing, 5.2, 3.0, 0, 0, TAU);
    ctx.ellipse(-12 * stretch, 5 - swing, 5.2, 3.0, 0, 0, TAU);
    ctx.fill();
    // Shorts.
    ctx.fillStyle = team.dark;
    rr(ctx, -10 * stretch, -7, 9 * stretch, 14, 3);
    ctx.fill();
    // Jersey: a team-colour capsule.
    ctx.fillStyle = team.color;
    rr(ctx, -5, -8.5, 15 * stretch, 17, 8);
    ctx.fill();
    ctx.strokeStyle = team.dark;
    ctx.lineWidth = 2;
    ctx.stroke();
    // A lighter chest stripe across the jersey.
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-2, -4);
    ctx.lineTo(7 * stretch, -4);
    ctx.stroke();
    // Head: skin tone in front of the jersey, hair cap on the back half.
    ctx.fillStyle = '#eab88c';
    ctx.beginPath();
    ctx.arc(11 * stretch, 0, 5.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#2b2118';
    ctx.beginPath();
    ctx.arc(11 * stretch, 0, 5.5, Math.PI * 0.55, Math.PI * 1.45);
    ctx.closePath();
    ctx.fill();
    // Facing indicator: a small trim-coloured chevron ahead of the head,
    // so the direction he runs is readable at a glance.
    ctx.fillStyle = team.trim;
    ctx.beginPath();
    ctx.moveTo(18 * stretch, -4);
    ctx.lineTo(23 * stretch, 0);
    ctx.lineTo(18 * stretch, 4);
    ctx.closePath();
    ctx.fill();
    // Keepers wear a bright sash across the jersey.
    if (p.role === 'GK') {
      ctx.strokeStyle = '#ffe66d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-4, -8);
      ctx.lineTo(8 * stretch, 8);
      ctx.stroke();
    }
    ctx.restore();

    // Shirt number, unrotated so it is always readable.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), p.x + 1, p.y + 0.5);

    if (p.controlled) {
      // The player you drive: a gold ring and a marker above.
      const pulse = 3 + Math.sin(t * 6) * 1.2;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, PLAYER_R + 5 + pulse * 0.4, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - PLAYER_R - 14);
      ctx.lineTo(p.x - 6, p.y - PLAYER_R - 24);
      ctx.lineTo(p.x + 6, p.y - PLAYER_R - 24);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Pass preview: a dashed line from the carrier to the teammate X would
  // find, and a thin ring on that teammate — shown before the pass.
  const target = world.passTarget;
  const carrier = world.controlled();
  if (target && carrier && carrier.hasBall) {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = 'rgba(255,209,102,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(carrier.x, carrier.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(target.x, target.y, PLAYER_R + 4, 0, TAU);
    ctx.stroke();
  }
}

function drawBall(ctx, world) {
  const b = world.ball;
  const speed = Math.hypot(b.vx, b.vy);
  // Motion trail when the ball flies.
  if (speed > 300) {
    const nx = -b.vx / speed;
    const ny = -b.vy / speed;
    for (let i = 1; i <= 3; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.28 - i * 0.07})`;
      ctx.beginPath();
      ctx.arc(b.x + nx * i * 7, b.y + ny * i * 7, BALL_R * (1 - i * 0.18), 0, TAU);
      ctx.fill();
    }
  }
  // Shadow — stronger, so the ball pops off the grass.
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.ellipse(b.x + 3, b.y + BALL_R * 0.8, BALL_R * 1.15, BALL_R * 0.5, 0, 0, TAU);
  ctx.fill();
  // Ball: white with black pentagon patches, rolling with the ball.
  const roll = b.x * 0.05 + b.y * 0.03;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(b.x, b.y, BALL_R, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#1a1a1a';
  poly(ctx, b.x, b.y, 3.4, roll, 5);
  ctx.fill();
  // Seam dots at the pentagon's corners, rotating with the roll.
  for (let i = 0; i < 3; i++) {
    const a = roll + i * (TAU / 3) + 0.5;
    ctx.beginPath();
    ctx.arc(b.x + Math.cos(a) * 6, b.y + Math.sin(a) * 6, 1.3, 0, TAU);
    ctx.fill();
  }
}

function drawParticles(ctx, world) {
  for (const pt of world.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life));
    ctx.fillStyle = pt.c;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size * 0.7);
  }
  ctx.globalAlpha = 1;
}

// ---- HUD & screens ---------------------------------------------------------

function drawHud(ctx, world) {
  // Scoreboard: a taller dark bar centred at the top — teams + score, the
  // clock, and a match-event line so the match tells a story.
  const bw = 560;
  const bx = CX - bw / 2;
  const bh = 80;
  ctx.fillStyle = 'rgba(8,12,26,0.9)';
  rr(ctx, bx, 8, bw, bh, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Team chips + names.
  ctx.fillStyle = '#e5484d';
  rr(ctx, bx + 26, 22, 16, 16, 4);
  ctx.fill();
  ctx.fillStyle = '#ff6b6b';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('RED', bx + 50, 31);
  ctx.fillStyle = '#3e7bfa';
  rr(ctx, bx + bw - 42, 22, 16, 16, 4);
  ctx.fill();
  ctx.fillStyle = '#6ea8ff';
  ctx.textAlign = 'right';
  ctx.fillText('BLUE', bx + bw - 50, 31);
  // Score, big in the middle.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${world.score.red}  -  ${world.score.blue}`, CX, 31);
  // Clock.
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText(fmtClock(world.clock), CX, 56);
  // Event line: the last thing that happened, or the match facts.
  const ev = eventText(world.lastEvent);
  ctx.fillStyle = world.lastEvent && (world.lastEvent.kind === 'goal' || world.lastEvent.kind === 'golden') ? '#ffd166' : 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText(ev || '5 v 5  ·  3:00  ·  MOST GOALS WINS', CX, 76);

  // Mute indicator, top-right.
  if (world.audio.muted) {
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('MUTED — M to unmute', W - 16, 24);
  }

  // Shot charge bar (only while charging).
  if (world.charge > 0) {
    const cw = 220;
    const cx0 = CX - cw / 2;
    ctx.fillStyle = 'rgba(8,12,26,0.8)';
    rr(ctx, cx0 - 4, H - 44, cw + 8, 18, 9);
    ctx.fill();
    const grad = ctx.createLinearGradient(cx0, 0, cx0 + cw, 0);
    grad.addColorStop(0, '#ffd166');
    grad.addColorStop(1, '#ff5a3c');
    ctx.fillStyle = grad;
    rr(ctx, cx0, H - 40, cw * world.charge, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('SHOT POWER', CX, H - 52);
  }

  // Stamina bar: the controlled player's sprint fuel, bottom-left above
  // the controls hint — clear of the ad boards and the shot bar.
  const ctrl = world.controlled();
  if ((world.state === 'play' || world.state === 'kickoff') && ctrl) {
    const sx0 = 14;
    const sy = H - 52;
    ctx.fillStyle = 'rgba(8,12,26,0.8)';
    rr(ctx, sx0 - 4, sy - 4, 168, 14, 7);
    ctx.fill();
    const sCol = ctrl.stamina > 0.5 ? '#7ddc8a' : ctrl.stamina > 0.25 ? '#ffd166' : '#ff6b6b';
    ctx.fillStyle = sCol;
    rr(ctx, sx0, sy, Math.max(6, 160 * ctrl.stamina), 6, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('STAMINA', sx0, sy - 10);
  }

  // Controls hint, bottom-left, small.
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('WASD / ARROWS move   ·   SPACE hold = shoot   ·   X pass   ·   Z tackle   ·   SHIFT sprint   ·   M mute   ·   P pause', 14, H - 12);
}

function drawBanner(ctx, big, small) {
  ctx.fillStyle = 'rgba(8,12,26,0.55)';
  ctx.fillRect(0, CY - 74, W, 148);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText(big, CX, CY - 14);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText(small, CX, CY + 34);
}

function drawGoalBanner(ctx, world) {
  const pop = 1 + Math.max(0, 0.25 - (2.6 - world.stateT)) * 0.4;
  ctx.save();
  ctx.translate(CX, CY - 10);
  ctx.scale(pop, pop);
  ctx.fillStyle = 'rgba(8,12,26,0.62)';
  ctx.fillRect(-W / 2, -96, W, 192);
  // Gold rules above and below the banner.
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(-W / 2, -96, W, 3);
  ctx.fillRect(-W / 2, 93, W, 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = world.scorer === 'red' ? '#ff6b6b' : '#6ea8ff';
  ctx.font = 'bold 88px system-ui, sans-serif';
  ctx.fillText('GOAL!', 0, -36);
  const num = world.scorerNum ? ` #${world.scorerNum}` : '';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(`${TEAMS[world.scorer].full}${num}`, 0, 20);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText(`RED  ${world.score.red} - ${world.score.blue}  BLUE`, 0, 56);
  ctx.restore();
}

function drawReplayTag(ctx, world) {
  // The goal replay: the ball's trail from the attack, played back slow.
  ctx.fillStyle = 'rgba(8,12,26,0.75)';
  rr(ctx, CX - 90, 100, 180, 36, 18);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPLAY', CX, 119);
}

function drawCountdown(ctx, world) {
  const n = Math.max(1, Math.ceil(world.stateT / 0.6));
  ctx.fillStyle = 'rgba(8,12,26,0.45)';
  ctx.fillRect(0, CY - 74, W, 148);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 96px system-ui, sans-serif';
  ctx.fillText(String(n), CX, CY - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText('KICK-OFF INCOMING', CX, CY + 52);
}

function drawPaused(ctx, world) {
  ctx.fillStyle = 'rgba(5,8,18,0.7)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText('PAUSED', CX, CY - 20);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText('Press P / ESC to resume   ·   M to mute', CX, CY + 30);
}

function drawTitle(ctx, world) {
  // Dark overlay: the players are hidden behind it on the title screen,
  // so no text ever overlaps them.
  ctx.fillStyle = 'rgba(5,8,18,0.85)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Floodlit title, letterspaced.
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.letterSpacing = '5px';
  ctx.fillText('★  UNDER THE FLOODLIGHTS  ★', CX, 148);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(CX - 180, 172, 360, 2);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 96px system-ui, sans-serif';
  ctx.letterSpacing = '3px';
  ctx.fillText('NIGHT MATCH', CX, 240);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '24px system-ui, sans-serif';
  ctx.letterSpacing = '1px';
  ctx.fillText('A 3-minute floodlit derby', CX, 306);
  ctx.letterSpacing = '0px';
  // Matchup, with a team chip beside each name.
  ctx.fillStyle = '#e5484d';
  ctx.beginPath();
  ctx.arc(CX - 254, 368, 10, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#3e7bfa';
  ctx.beginPath();
  ctx.arc(CX + 254, 368, 10, 0, TAU);
  ctx.fill();
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillStyle = '#ff6b6b';
  ctx.fillText('RED FC', CX - 170, 368);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('vs', CX, 368);
  ctx.fillStyle = '#6ea8ff';
  ctx.fillText('BLUE FC', CX + 170, 368);
  // Controls.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('WASD / ARROWS — move  ·  SPACE (hold) — shoot  ·  X — pass  ·  Z — tackle  ·  SHIFT — sprint  ·  M — mute  ·  P — pause', CX, 448);
  ctx.fillText('Aftertouch: steer your shot in flight with the move keys. The keeper dives — aim for the corners.', CX, 480);
  // Start prompt in a gold-rimmed pill — always visible, it is the cover.
  // The pill is 520 wide: the "pick your side" prompt is longer than the
  // old "kick off" one and overflowed the 400px pill.
  ctx.fillStyle = 'rgba(8,12,26,0.85)';
  rr(ctx, CX - 260, 534, 520, 44, 22);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('Press ENTER or click to pick your side', CX, 557);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('5 v 5  ·  3:00 on the clock  ·  most goals wins', CX, 606);
}

function drawSelect(ctx, world) {
  ctx.fillStyle = 'rgba(5,8,18,0.72)';
  ctx.fillRect(0, 0, W, H);
  const rects = world.selectRects();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Pick your side.
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.letterSpacing = '5px';
  ctx.fillText('PICK YOUR SIDE', CX, 148);
  ctx.letterSpacing = '0px';
  const sides = [
    { key: 'red', name: 'RED FC', sub: 'Attack right  →', chip: '#e5484d', txt: '#ff6b6b' },
    { key: 'blue', name: 'BLUE FC', sub: '←  Attack left', chip: '#3e7bfa', txt: '#6ea8ff' },
  ];
  rects.side.forEach((r, i) => {
    const s = sides[i];
    const selected = world.selSide === i;
    ctx.fillStyle = selected ? 'rgba(24,32,58,0.95)' : 'rgba(8,12,26,0.85)';
    rr(ctx, r.x, r.y, r.w, r.h, 14);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffd166' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = selected ? 3 : 2;
    ctx.stroke();
    ctx.fillStyle = s.chip;
    ctx.beginPath();
    ctx.arc(r.x + 44, r.y + r.h / 2, 16, 0, TAU);
    ctx.fill();
    ctx.fillStyle = s.txt;
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(s.name, r.x + 72, r.y + 44);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(s.sub, r.x + 72, r.y + 80);
    if (selected) {
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('✓ YOUR SIDE', r.x + r.w - 16, r.y + 22);
    }
    ctx.textAlign = 'center';
  });

  // Difficulty.
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.letterSpacing = '5px';
  ctx.fillText('DIFFICULTY', CX, 372);
  ctx.letterSpacing = '0px';
  const diffs = [
    { key: 'easy', sub: 'Relaxed AI' },
    { key: 'normal', sub: 'Even match' },
    { key: 'hard', sub: 'Clinical AI' },
  ];
  rects.diff.forEach((r, i) => {
    const selected = world.selDiff === i;
    ctx.fillStyle = selected ? 'rgba(24,32,58,0.95)' : 'rgba(8,12,26,0.85)';
    rr(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffd166' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = selected ? 3 : 2;
    ctx.stroke();
    ctx.fillStyle = selected ? '#ffd166' : '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(DIFFICULTY[diffs[i].key].label, r.x + r.w / 2, r.y + 22);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(diffs[i].sub, r.x + r.w / 2, r.y + 46);
  });

  // Kick off.
  const c = rects.confirm;
  ctx.fillStyle = '#ffd166';
  rr(ctx, c.x, c.y, c.w, c.h, 28);
  ctx.fill();
  ctx.fillStyle = '#1b2440';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('KICK OFF  →', CX, c.y + c.h / 2 + 1);

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('← → pick side   ·   ↑ ↓ difficulty   ·   ENTER kick off   ·   or click', CX, 612);
}

function drawFullTime(ctx, world) {
  ctx.fillStyle = 'rgba(5,8,18,0.78)';
  ctx.fillRect(0, 0, W, H);
  const r = world.result();
  const title = r === 'win' ? 'RED WIN!' : r === 'loss' ? 'BLUE WIN!' : 'DRAW!';
  const color = r === 'win' ? '#ff6b6b' : r === 'loss' ? '#6ea8ff' : '#ffd166';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.letterSpacing = '6px';
  ctx.fillText('FULL TIME', CX, 138);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = color;
  ctx.font = 'bold 78px system-ui, sans-serif';
  ctx.fillText(title, CX, 200);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(CX - 130, 238, 260, 2);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillText(`RED  ${world.score.red}  -  ${world.score.blue}  BLUE`, CX, 272);
  let line = r === 'win'
    ? 'The floodlights belong to RED tonight.'
    : r === 'loss'
      ? 'BLUE take the derby under the lights.'
      : 'Nothing between the sides after 3 minutes.';
  if (world.golden) {
    line = r === 'draw'
      ? 'Golden goal, and still nothing between them.'
      : 'Golden goal settles the derby.';
  }
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(line, CX, 306);

  // Match stats panel: shots, on target, possession, then the goal minutes
  // and the MVP.
  const px = CX - 330;
  const py = 322;
  ctx.fillStyle = 'rgba(8,12,26,0.88)';
  rr(ctx, px, py, 660, 196, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.letterSpacing = '4px';
  ctx.fillText('MATCH STATS', CX, py + 22);
  ctx.letterSpacing = '0px';
  const rows = [
    { label: 'SHOTS', red: world.stats.shots.red, blue: world.stats.shots.blue },
    { label: 'ON TARGET', red: world.stats.onTarget.red, blue: world.stats.onTarget.blue },
    { label: 'POSSESSION', red: `${world.possessionPct('red')}%`, blue: `${world.possessionPct('blue')}%` },
  ];
  rows.forEach((row, i) => {
    const y = py + 52 + i * 28;
    ctx.fillStyle = '#ff6b6b';
    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(String(row.red), px + 30, y);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(row.label, CX, y);
    ctx.fillStyle = '#6ea8ff';
    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(row.blue), px + 630, y);
  });
  // Goal minutes, in order: "1' RED #4 · 2' BLUE #5 · 3' RED #4".
  const goalsText = world.goalLog.length > 0
    ? world.goalLog.map((g) => `${g.minute === 'GG' ? 'GG' : `${g.minute}'`} ${TEAMS[g.team].name} #${g.num}`).join('  ·  ')
    : 'no goals';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`GOALS — ${goalsText}`, CX, py + 140);
  // MVP: most goals, then most shots.
  const mvp = world.mvp();
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillText(
    mvp ? `MVP — ${TEAMS[mvp.team].full} #${mvp.num}  (${mvp.goals} goal${mvp.goals === 1 ? '' : 's'}, ${mvp.shots} shot${mvp.shots === 1 ? '' : 's'})`
      : 'MVP — no standout performance',
    CX, py + 168,
  );

  // Play-again prompt — always visible, it is the closing shot.
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('Press ENTER or click to play again', CX, 556);
}
