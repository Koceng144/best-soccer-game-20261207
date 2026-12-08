// Night Match — the match itself: players, ball physics, AI, the clock and
// the state machine (title -> kickoff -> play -> goal -> ... -> full time).
import {
  PITCH, CX, CY, GOAL, MATCH_SECONDS, GOLDEN_GOAL_SECONDS, PLAYER_R, BALL_R,
  SPEED, BALL, TEAMS, FORMATION, DIFFICULTY, DIFFICULTY_KEYS,
} from './config.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const len = (x, y) => Math.hypot(x, y);

function makePlayer(teamKey, slot, i) {
  const f = FORMATION[i];
  return {
    id: `${teamKey}-${i}`,
    team: teamKey,
    role: f.role,
    num: i + 1,
    x: 0, y: 0, vx: 0, vy: 0,
    fx: 0, fy: 0, // facing (unit vector)
    homeX: 0, homeY: 0,
    speed: f.role === 'GK' ? SPEED.gk : SPEED.outfield,
    controlled: false,
    hasBall: false,
    tackleCd: 0,
    kickCd: 0,
    slowT: 0, // brief slow after a failed tackle
    stamina: 1, // 0..1: sprint drains it, it regenerates when not sprinting
    diveT: 0,
    diveX: 0, diveY: 0,
    diveTX: undefined, diveTY: undefined,
    decideT: 0,
    wobble: Math.random() * TAU,
  };
}

export class World {
  constructor(rng, audio) {
    this.rng = rng;
    this.audio = audio;
    this.time = 0;
    this.players = [];
    for (const key of ['red', 'blue']) {
      for (let i = 0; i < 5; i++) this.players.push(makePlayer(key, i, i));
    }
    this.ball = {
      x: CX, y: CY, vx: 0, vy: 0,
      owner: null, receiver: null, lastTouch: null, noPick: 0,
    };
    this.score = { red: 0, blue: 0 };
    this.clock = MATCH_SECONDS;
    this.state = 'title';
    this.stateT = 0;
    this.charge = 0;
    this.scorer = null; // team key that scored last
    this.scorerNum = null; // shirt number of the last scorer
    this.lastEvent = null; // { kind: 'kickoff'|'goal', team, num, clock } for the HUD story line
    this.humanTeam = 'red'; // the side the human plays, picked on the select screen
    this.difficulty = 'normal'; // 'easy' | 'normal' | 'hard'
    this.selSide = 0; // select screen cursor: 0 = RED, 1 = BLUE
    this.selDiff = 1; // select screen cursor: index into DIFFICULTY_KEYS
    this.stats = this._freshStats();
    this.goalLog = []; // { team, num, minute } for every goal, in order
    this.golden = false; // golden-goal extra time is running (next goal wins)
    this.paused = false; // P / ESC freezes the match
    this.switchCd = 0; // auto-switch cooldown so control never flickers
    this.lastSwitchT = -10; // game time of the last control switch
    this.switchLog = []; // { t, id } per switch, for the no-flicker check
    this.passTarget = null; // teammate the next pass would go to
    this.trail = []; // ball positions of the last ~4s, for the goal replay
    this.replayIdx = 0;
    this.particles = [];
    this.crowdExcite = 0;
    this.shotFlash = 0;
    this.goalMsg = '';
    this.crowd = this._makeCrowd();
    this.crowdFlags = this._makeCrowdFlags();
    this.resetMatch();
  }

  // ---- stats -------------------------------------------------------------

  _freshStats() {
    return {
      shots: { red: 0, blue: 0 },
      onTarget: { red: 0, blue: 0 },
      possTime: { red: 0, blue: 0 },
      scorers: { red: {}, blue: {} }, // shirt number -> goals
      shotsByPlayer: {}, // player id -> shots taken
    };
  }

  // A shot is on target when it reaches the goal (a goal) or the keeper has
  // to deal with it (a save or a smother). Shots that miss the mouth
  // entirely are off target. One shot counts at most once: the flag resets
  // on every new kick and every pickup.
  _countOnTarget(shootingTeam) {
    if (this.ball.shotCounted) return;
    this.ball.shotCounted = true;
    this.stats.onTarget[shootingTeam] = (this.stats.onTarget[shootingTeam] || 0) + 1;
  }

  topScorer() {
    let best = null;
    for (const team of ['red', 'blue']) {
      for (const [num, goals] of Object.entries(this.stats.scorers[team])) {
        if (!best || goals > best.goals) best = { team, num: Number(num), goals };
      }
    }
    return best;
  }

  // MVP: most goals, then most shots. A goal is worth three shots, so a
  // scorer who also shoots a lot wins over a one-goal poacher. Returns null
  // when nobody has done anything worth naming.
  mvp() {
    let best = null;
    for (const team of ['red', 'blue']) {
      for (const p of this.teamOf(team)) {
        const goals = this.stats.scorers[team][p.num] || 0;
        const shots = this.stats.shotsByPlayer[p.id] || 0;
        const score = goals * 3 + shots;
        if (score > 0 && (!best || score > best.score)) {
          best = { team, num: p.num, goals, shots, score };
        }
      }
    }
    return best;
  }

  possessionPct(team) {
    const total = this.stats.possTime.red + this.stats.possTime.blue;
    if (total <= 0) return 50;
    return Math.round((this.stats.possTime[team] / total) * 100);
  }

  diff() {
    return DIFFICULTY[this.difficulty] || DIFFICULTY.normal;
  }

  // ---- setup -------------------------------------------------------------

  _makeCrowd() {
    // Deterministic crowd in the stands band around the pitch, in three
    // tiers per side (a dark gap reads between the tiers). Each dot carries
    // `w`, the coordinate the goal wave travels along (x for the top/bottom
    // stands, y for the side stands).
    const dots = [];
    const band = 46;
    const cols = ['#f5d76e', '#e8e8e8', '#ff8a80', '#80d8ff', '#a5d6a7', '#ce93d8', '#fff176'];
    const push = (x, y, w) => {
      if (this.rng() < 0.86) dots.push({ x: x + this.rng() * 6, y: y + this.rng() * 4, c: cols[(this.rng() * cols.length) | 0], ph: this.rng() * TAU, w });
    };
    for (let x = PITCH.x - band; x < PITCH.x + PITCH.w + band; x += 10) {
      for (const dy of [9, 21, 33]) {
        push(x, PITCH.y - band + dy, x);
        push(x, PITCH.y + PITCH.h + band - dy, x);
      }
    }
    for (let y = PITCH.y; y < PITCH.y + PITCH.h; y += 10) {
      for (const dx of [9, 21, 33]) {
        push(PITCH.x - band + dx, y, y);
        push(PITCH.x + PITCH.w + band - dx, y, y);
      }
    }
    return dots;
  }

  _makeCrowdFlags() {
    // A few flags planted in the top and bottom stands, waving on goals.
    const flags = [];
    const flagCols = ['#e5484d', '#3e7bfa', '#ffd166', '#ffffff', '#7dd3fc'];
    for (let i = 0; i < 18; i++) {
      const top = i % 2 === 0;
      flags.push({
        x: PITCH.x + 50 + this.rng() * (PITCH.w - 100),
        y: top ? PITCH.y - 26 : PITCH.y + PITCH.h + 26,
        c: flagCols[(this.rng() * flagCols.length) | 0],
        ph: this.rng() * TAU,
      });
    }
    return flags;
  }

  formationPos(teamKey, i) {
    const f = FORMATION[i];
    const t = TEAMS[teamKey];
    const fx = t.attack === 1 ? f.fx : 1 - f.fx;
    return { x: PITCH.x + fx * PITCH.w, y: PITCH.y + f.fy * PITCH.h };
  }

  placeFormation() {
    for (const p of this.players) {
      const pos = this.formationPos(p.team, p.num - 1);
      p.x = pos.x; p.y = pos.y;
      p.homeX = pos.x; p.homeY = pos.y;
      p.vx = 0; p.vy = 0;
      p.fx = TEAMS[p.team].attack; p.fy = 0;
      p.hasBall = false;
      p.controlled = false;
      p.tackleCd = 0; p.kickCd = 0; p.diveT = 0;
    }
  }

  resetMatch() {
    this.score = { red: 0, blue: 0 };
    this.clock = MATCH_SECONDS;
    this.charge = 0;
    this.scorer = null;
    this.scorerNum = null;
    this.lastEvent = null;
    this.stats = this._freshStats();
    this.goalLog = [];
    this.golden = false;
    this.paused = false;
    this.switchCd = 0;
    this.lastSwitchT = -10;
    this.switchLog = [];
    this.passTarget = null;
    this.trail = [];
    this.replayIdx = 0;
    this.particles = [];
    this.crowdExcite = 0;
    this.placeFormation();
    this.ball.x = CX; this.ball.y = CY;
    this.ball.vx = 0; this.ball.vy = 0;
    this.ball.owner = null; this.ball.receiver = null; this.ball.lastTouch = null;
    this.state = 'title';
    this.stateT = 0;
  }

  startMatch() {
    this.audio.ensure();
    this.resetMatch();
    this.lastEvent = { kind: 'kickoff', team: this.humanTeam, num: null, clock: MATCH_SECONDS };
    this.resetKickoff(this.humanTeam);
    this.audio.whistle('kickoff');
  }

  resetKickoff(kickoffTeam) {
    this.placeFormation();
    // The kick-off team's nearest forward takes the ball at the centre spot.
    const kicker = this.players
      .filter((p) => p.team === kickoffTeam && p.role === 'FWD')
      .sort((a, b) => dist(a.x, a.y, CX, CY) - dist(b.x, b.y, CX, CY))[0];
    kicker.x = CX - 24 * TEAMS[kickoffTeam].attack;
    kicker.y = CY;
    kicker.fx = TEAMS[kickoffTeam].attack; kicker.fy = 0;
    // Keep the other team outside the centre circle.
    for (const p of this.players) {
      if (p === kicker) continue;
      const d = dist(p.x, p.y, CX, CY);
      if (d < 112) {
        const s = 112 / Math.max(d, 1);
        p.x = CX + (p.x - CX) * s;
        p.y = CY + (p.y - CY) * s;
      }
    }
    this.ball.x = CX; this.ball.y = CY;
    this.ball.vx = 0; this.ball.vy = 0;
    this.ball.owner = kicker;
    this.ball.receiver = null;
    this.ball.lastTouch = kicker;
    kicker.hasBall = true;
    this.charge = 0;
    this.trail = [];
    this.replayIdx = 0;
    this.state = 'kickoff';
    this.stateT = 1.4;
    this.setControl();
  }

  // ---- control -----------------------------------------------------------

  teamOf(key) {
    return this.players.filter((p) => p.team === key);
  }

  opponentGoalX(teamKey) {
    return TEAMS[teamKey].attack === 1 ? PITCH.x + PITCH.w : PITCH.x;
  }

  ownGoalX(teamKey) {
    return TEAMS[teamKey].attack === 1 ? PITCH.x : PITCH.x + PITCH.w;
  }

  // The human controls the ball carrier when their team has the ball,
  // otherwise the human team's outfield player nearest the ball — or, when
  // the ball is flying free, nearest where it is about to land. A switch
  // to a different player waits out a short cooldown, so control never
  // flickers between two equally near players. The carrier switch is
  // fast (0.15s) but not instant: when your team wins the ball you are
  // the carrier at once, unless the ring only just moved — rapid
  // possession changes cannot make it jump every frame. The keeper is
  // never human. switchLog records each switch (game time) for testing.
  setControl() {
    const carrier = this.ball.owner;
    let next = null;
    let minGap = 0.4; // loose-ball cooldown
    if (carrier && carrier.team === this.humanTeam) {
      next = carrier;
      minGap = 0.15; // carrier switch: fast, but never faster than 0.15s
    } else {
      // Landing spot: where a free ball is heading in ~0.45s, clamped to
      // the pitch; a slow or owned ball is just where it is.
      let tx = this.ball.x;
      let ty = this.ball.y;
      if (!this.ball.owner
        && (Math.abs(this.ball.vx) > 60 || Math.abs(this.ball.vy) > 60)) {
        tx = clamp(this.ball.x + this.ball.vx * 0.45, PITCH.x, PITCH.x + PITCH.w);
        ty = clamp(this.ball.y + this.ball.vy * 0.45, PITCH.y, PITCH.y + PITCH.h);
      }
      let best = Infinity;
      for (const p of this.teamOf(this.humanTeam)) {
        if (p.role === 'GK') continue;
        const d = dist(p.x, p.y, tx, ty);
        if (d < best) { best = d; next = p; }
      }
    }
    const cur = this.controlled();
    if (next && next !== cur) {
      if (this.time - this.lastSwitchT < minGap) return cur;
      this.lastSwitchT = this.time;
      this.switchCd = minGap; // kept in sync for the debug hook
      this.switchLog.push({ t: this.time, id: next.id });
      if (this.switchLog.length > 100) this.switchLog.shift();
    }
    for (const p of this.players) p.controlled = p === next;
    return next;
  }

  controlled() {
    return this.players.find((p) => p.controlled) || null;
  }

  // ---- actions -----------------------------------------------------------

  kickBall(from, dirX, dirY, power) {
    const d = len(dirX, dirY) || 1;
    this.ball.owner = null;
    from.hasBall = false;
    this.ball.shotCounted = false; // a new shot starts a fresh on-target chance
    this.ball.vx = (dirX / d) * power;
    this.ball.vy = (dirY / d) * power;
    this.ball.lastTouch = from;
    this.ball.receiver = null;
    this.ball.noPick = 0.3;
    from.kickCd = 0.35;
    this.audio.thump(clamp((power - BALL.kickMin) / (BALL.kickMax - BALL.kickMin), 0, 1));
  }

  shoot(from, charge) {
    const power = BALL.kickMin + (BALL.kickMax - BALL.kickMin) * charge;
    this.stats.shots[from.team] = (this.stats.shots[from.team] || 0) + 1;
    this.stats.shotsByPlayer[from.id] = (this.stats.shotsByPlayer[from.id] || 0) + 1;
    // Aim at the goal mouth, never over it: the shot always travels toward
    // the goal, and the vertical aim key picks the corner — push up for the
    // top corner, down for the bottom one, nothing for the middle. A charged
    // shot goes nearer the post.
    const goalX = this.opponentGoalX(from.team);
    const cornerReach = GOAL.mouth / 2 - 14; // 61px off centre at most
    const aimY = this._aimY || 0;
    let targetY = CY + aimY * cornerReach;
    if (charge > 0.55) targetY += (this.rng() - 0.5) * 16;
    else targetY += (this.rng() - 0.5) * 24;
    targetY = clamp(targetY, CY - GOAL.mouth / 2 + 10, CY + GOAL.mouth / 2 - 10);
    this.kickBall(from, goalX - from.x, targetY - from.y, power);
    this.shotFlash = 0.12;
  }

  // The teammate a pass from `from` would go to, or null. Best teammate:
  // ahead of the facing direction, not too far, not the GK unless nobody
  // else is open. Shared by passBall and the pass preview highlight.
  _passTarget(from) {
    let best = null;
    let bestScore = -Infinity;
    const fx = from.fx || TEAMS[from.team].attack;
    const fy = from.fy || 0;
    for (const mate of this.teamOf(from.team)) {
      if (mate === from || mate.role === 'GK') continue;
      const dx = mate.x - from.x;
      const dy = mate.y - from.y;
      const d = len(dx, dy);
      if (d < 30 || d > 620) continue;
      const align = (dx * fx + dy * fy) / d;
      const score = align * 2 - d / 400;
      if (score > bestScore) { bestScore = score; best = mate; }
    }
    return best;
  }

  passBall(from) {
    const best = this._passTarget(from);
    if (!best) return false;
    const dx = best.x - from.x;
    const dy = best.y - from.y;
    const d = len(dx, dy);
    const speed = clamp(d * 1.6, 300, BALL.passSpeed);
    this.ball.owner = null;
    from.hasBall = false;
    this.ball.vx = (dx / d) * speed;
    this.ball.vy = (dy / d) * speed;
    this.ball.receiver = best;
    this.ball.lastTouch = from;
    this.ball.noPick = 0.12;
    from.kickCd = 0.3;
    this.audio.tick();
    return true;
  }

  // Tackle (Z): lunge at the ball carrier. It wins the ball when the
  // carrier is close and in front of us — the ball is poked loose ahead.
  // A tackle at nobody, or at a carrier behind us, fails: the tackler is
  // briefly slowed (slowT) while the carrier keeps the ball. Either way
  // the tackle has a short cooldown, so it cannot be spammed. Returns true
  // when the ball was won.
  tackle(p) {
    if (p.tackleCd > 0) return false;
    p.tackleCd = 0.9;
    const carrier = this.ball.owner;
    let won = false;
    if (carrier && carrier.team !== p.team) {
      const dx = carrier.x - p.x;
      const dy = carrier.y - p.y;
      const d = len(dx, dy);
      // In front: the carrier sits inside our facing cone.
      const facing = d > 0.01 ? (p.fx * dx + p.fy * dy) / d : 1;
      if (d < 44 && facing > 0.2) {
        // Poke the ball loose, forward-ish, with a little spread.
        const dir = (this.rng() - 0.5) * 1.0;
        const cx = Math.cos(dir);
        const sy = Math.sin(dir);
        const bx = this.ball.x - p.x;
        const by = this.ball.y - p.y;
        const bd = len(bx, by) || 1;
        const vx = (bx / bd) * cx - (by / bd) * sy;
        const vy = (bx / bd) * sy + (by / bd) * cx;
        this.ball.owner = null;
        carrier.hasBall = false;
        this.ball.vx = vx * 280;
        this.ball.vy = vy * 280;
        this.ball.lastTouch = p;
        this.ball.receiver = null;
        this.ball.noPick = 0.25;
        carrier.kickCd = 0.4;
        won = true;
      }
    }
    // Lunge into the challenge either way, in the facing direction.
    p.vx += p.fx * 160;
    p.vy += p.fy * 160;
    if (!won) p.slowT = 0.6; // failed tackle: briefly slowed
    this.audio.tick();
    return won;
  }

  // ---- goals -------------------------------------------------------------

  goalScored(teamKey) {
    this.score[teamKey] += 1;
    this.scorer = teamKey;
    const shooter = this.ball.lastTouch;
    this.scorerNum = shooter ? shooter.num : null;
    if (shooter) {
      const sc = this.stats.scorers[teamKey];
      sc[shooter.num] = (sc[shooter.num] || 0) + 1;
    }
    // Log the goal with its minute, for the full-time stats panel.
    // A normal goal lands in minute 1-3 of the 3-minute match; a golden
    // goal is logged as 'GG'.
    const minute = this.golden
      ? 'GG'
      : Math.min(3, Math.floor((MATCH_SECONDS - this.clock) / 60) + 1);
    this.goalLog.push({ team: teamKey, num: this.scorerNum, minute });
    // A goal is on target by definition.
    this._countOnTarget(teamKey);
    // A goal without a registered shot (a pass rolling in, an own goal, or
    // a placed ball in tests) still counts as a shot, so shots never fall
    // below on-target.
    if (this.stats.shots[teamKey] < this.stats.onTarget[teamKey]) {
      this.stats.shots[teamKey] = this.stats.onTarget[teamKey];
    }
    this.lastEvent = { kind: 'goal', team: teamKey, num: this.scorerNum, clock: this.clock };
    this.goalMsg = teamKey === 'red' ? 'GOAL! RED!' : 'GOAL! BLUE!';
    this.state = 'goal';
    this.stateT = 2.6;
    this.crowdExcite = 1;
    this.audio.whistle('goal');
    this.audio.cheer();
    const gx = teamKey === 'red' ? PITCH.x + PITCH.w : PITCH.x;
    const colors = ['#e5484d', '#3e7bfa', '#ffd166', '#ffffff', '#7dd3fc'];
    for (let i = 0; i < 180; i++) {
      this.particles.push({
        x: gx + (this.rng() - 0.5) * 120,
        y: CY + (this.rng() - 0.5) * 180,
        vx: (this.rng() - 0.5) * 420,
        vy: -80 - this.rng() * 320,
        c: colors[(this.rng() * colors.length) | 0],
        life: 3.4 + this.rng() * 1.2,
        size: 4 + this.rng() * 5,
      });
    }
  }

  endMatch() {
    // A tie at full time goes to 30 seconds of golden goal instead of
    // ending: the next goal wins, and a goalless 30 seconds is a draw.
    if (!this.golden && this.score.red === this.score.blue) {
      this.golden = true;
      this.clock = GOLDEN_GOAL_SECONDS;
      this.state = 'play';
      this.lastEvent = { kind: 'golden', team: this.humanTeam, num: null, clock: GOLDEN_GOAL_SECONDS };
      this.audio.whistle('kickoff');
      return;
    }
    this.state = 'fulltime';
    this.stateT = 0;
    this.charge = 0;
    this.audio.whistle('full');
    this.audio.cheer();
  }

  // ---- select screen -----------------------------------------------------

  // Geometry of the select screen, shared by the update (hit-testing) and
  // the renderer (drawing) so they can never drift apart.
  selectRects() {
    return {
      side: [
        { x: 280, y: 196, w: 300, h: 120 },
        { x: 700, y: 196, w: 300, h: 120 },
      ],
      diff: [
        { x: 290, y: 396, w: 200, h: 64 },
        { x: 540, y: 396, w: 200, h: 64 },
        { x: 790, y: 396, w: 200, h: 64 },
      ],
      confirm: { x: 480, y: 516, w: 320, h: 56 },
    };
  }

  _applySelection() {
    this.humanTeam = this.selSide === 0 ? 'red' : 'blue';
    this.difficulty = DIFFICULTY_KEYS[this.selDiff];
  }

  _updateSelect(dt, input) {
    this._idleSway(dt);
    const rects = this.selectRects();
    const hit = (r) => input.mouse.x >= r.x && input.mouse.x <= r.x + r.w
      && input.mouse.y >= r.y && input.mouse.y <= r.y + r.h;
    if (input.pressed('ArrowLeft') || input.pressed('KeyA')) this.selSide = 0;
    if (input.pressed('ArrowRight') || input.pressed('KeyD')) this.selSide = 1;
    if (input.pressed('ArrowUp') || input.pressed('KeyW')) {
      this.selDiff = Math.max(0, this.selDiff - 1);
    }
    if (input.pressed('ArrowDown') || input.pressed('KeyS')) {
      this.selDiff = Math.min(DIFFICULTY_KEYS.length - 1, this.selDiff + 1);
    }
    if (input.mouse.clicked) {
      rects.side.forEach((r, i) => { if (hit(r)) this.selSide = i; });
      rects.diff.forEach((r, i) => { if (hit(r)) this.selDiff = i; });
      if (hit(rects.confirm)) {
        this._applySelection();
        this.startMatch();
        return;
      }
    }
    if (input.pressed('Enter')) {
      this._applySelection();
      this.startMatch();
    }
  }

  // ---- per-frame update --------------------------------------------------

  update(dt, input) {
    // Mute (M) and pause (P / ESC) work in every state.
    if (input.pressed('KeyM')) this.audio.toggleMute();
    if (input.pressed('KeyP') || input.pressed('Escape')) {
      if (['play', 'kickoff', 'goal', 'replay', 'countdown'].includes(this.state)) {
        this.paused = !this.paused;
        if (this.paused) this.audio.setAmbience(0);
      }
    }
    if (this.paused) return; // the match is frozen: no clock, no motion

    this.time += dt;
    this.crowdExcite = Math.max(0, this.crowdExcite - dt * 0.4);
    this.shotFlash = Math.max(0, this.shotFlash - dt);
    this.switchCd = Math.max(0, this.switchCd - dt);
    this._updateParticles(dt);
    this._updateAmbience();

    if (this.state === 'title') {
      this._idleSway(dt);
      if (input.pressed('Enter') || input.mouse.clicked) {
        this.state = 'select';
        this.stateT = 0;
      }
      return;
    }
    if (this.state === 'select') {
      this._updateSelect(dt, input);
      return;
    }
    if (this.state === 'fulltime') {
      this._idleSway(dt);
      if (input.pressed('Enter') || input.mouse.clicked) this.startMatch();
      return;
    }
    if (this.state === 'kickoff') {
      this.stateT -= dt;
      if (this.stateT <= 0) this.state = 'play';
      return;
    }
    if (this.state === 'goal') {
      this._updateBallFree(dt, true);
      this.stateT -= dt;
      if (this.stateT <= 0) {
        if (this.golden) {
          // A golden goal ends the match at once — no replay, no countdown.
          this.endMatch();
        } else if (this.trail.length >= 10) {
          // Replay the attack that led to the goal, then the countdown.
          this.state = 'replay';
          this.stateT = 2.0;
          this.replayIdx = 0;
        } else {
          this.state = 'countdown';
          this.stateT = 1.8;
        }
      }
      return;
    }
    if (this.state === 'replay') {
      // Play back the ball's trail from the ~4s before the goal, at half
      // speed: the attack again, then the countdown to kick-off.
      this.stateT -= dt;
      const prog = clamp(1 - this.stateT / 2.0, 0, 1);
      this.replayIdx = Math.min(this.trail.length - 1, Math.floor(prog * this.trail.length));
      const pos = this.trail[this.replayIdx];
      if (pos) { this.ball.x = pos.x; this.ball.y = pos.y; }
      if (this.stateT <= 0) {
        this.state = 'countdown';
        this.stateT = 1.8;
      }
      return;
    }
    if (this.state === 'countdown') {
      this.stateT -= dt;
      if (this.stateT <= 0) {
        // The team that conceded kicks off.
        this.resetKickoff(this.scorer === 'red' ? 'blue' : 'red');
      }
      return;
    }
    // state === 'play'
    this.clock -= dt;
    if (this.clock <= 0) {
      this.clock = 0;
      this.endMatch();
      return;
    }
    this._updatePlay(dt, input);
  }

  // Crowd ambience level: quiet at kick-off, swelling when the ball gets
  // near either goal or after a goal. Called every frame; the audio side
  // smooths toward the target so swells are gradual.
  _updateAmbience() {
    if (!this.audio.ctx) return;
    let level = 0.03;
    if (this.state === 'goal' || this.state === 'replay') level = 0.14;
    else if (this.state === 'play') {
      const nearGoal = Math.min(
        Math.abs(this.ball.x - PITCH.x), Math.abs(this.ball.x - (PITCH.x + PITCH.w)));
      if (nearGoal < 320) level = 0.10;
      level += this.crowdExcite * 0.08;
    }
    this.audio.setAmbience(level);
  }

  _idleSway(dt) {
    // Title / full-time: players idle-bob on the spot, ball rests at centre.
    for (const p of this.players) {
      p.y = p.homeY + Math.sin(this.time * 1.6 + p.wobble) * 2.5;
    }
  }

  _updateParticles(dt) {
    for (const pt of this.particles) {
      pt.life -= dt;
      pt.vy += 340 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
  }

  _updatePlay(dt, input) {
    // Possession: the clock runs for the team holding the ball.
    if (this.ball.owner) {
      this.stats.possTime[this.ball.owner.team] =
        (this.stats.possTime[this.ball.owner.team] || 0) + dt;
    }
    const ctrl = this.controlled();
    this._aimX = 0; this._aimY = 0;

    // --- human control ---
    if (ctrl) {
      const mv = input.moveVec();
      this._aimX = mv.x; this._aimY = mv.y;
      this._lastMove = mv;
      const charging = ctrl.hasBall && input.held('Space');
      // Sprint only while there is stamina and the player is moving:
      // it drains ~3.5s of sprint and regenerates in ~2.2s at rest.
      const wantSprint = input.sprinting() && (mv.x !== 0 || mv.y !== 0);
      const sprint = wantSprint && ctrl.stamina > 0.02;
      if (sprint) ctrl.stamina = Math.max(0, ctrl.stamina - dt / 3.5);
      else ctrl.stamina = Math.min(1, ctrl.stamina + dt / 2.2);
      const speed = ctrl.hasBall
        ? (sprint ? SPEED.dribble * 1.25 : SPEED.dribble)
        : (sprint ? SPEED.sprint : SPEED.outfield);
      if (charging) {
        // Plant the feet to shoot: the player stops, and the move keys only
        // pick the corner (up = top corner, down = bottom corner).
        ctrl.vx = 0;
        ctrl.vy = 0;
      } else {
        ctrl.vx = mv.x * speed;
        ctrl.vy = mv.y * speed;
      }
      if (mv.x !== 0 || mv.y !== 0) {
        const d = len(mv.x, mv.y);
        ctrl.fx = mv.x / d; ctrl.fy = mv.y / d;
      }
      // Z: tackle (only without the ball). Space charges a shot with it.
      if (input.pressed('KeyZ') && !ctrl.hasBall) this.tackle(ctrl);
      if (ctrl.hasBall && input.held('Space')) {
        this.charge = clamp(this.charge + dt / BALL.chargeTime, 0, 1);
      } else if (ctrl.hasBall && input.released('Space') && this.charge > 0) {
        this.shoot(ctrl, this.charge);
        this.charge = 0;
      } else if (!ctrl.hasBall) {
        this.charge = 0;
      }
      if (input.pressed('KeyX') && ctrl.hasBall) this.passBall(ctrl);
      // The pass preview: the teammate X would find, highlighted live.
      this.passTarget = ctrl.hasBall ? this._passTarget(ctrl) : null;
    } else {
      this.passTarget = null;
    }

    // --- AI for everyone else (and the carrier when it is AI) ---
    for (const p of this.players) {
      if (p.controlled) continue;
      this._aiUpdate(p, dt);
    }

    // --- integrate players, keep them on the pitch ---
    for (const p of this.players) {
      p.tackleCd = Math.max(0, p.tackleCd - dt);
      p.kickCd = Math.max(0, p.kickCd - dt);
      p.decideT = Math.max(0, p.decideT - dt);
      p.slowT = Math.max(0, p.slowT - dt);
      if (p.diveT > 0) {
        p.diveT -= dt;
        p.vx = p.diveX;
        p.vy = p.diveY;
        // Stop on the spot instead of diving past the ball's line.
        if (p.diveTX !== undefined && dist(p.x, p.y, p.diveTX, p.diveTY) < 14) {
          p.diveT = 0;
          p.vx = 0;
          p.vy = 0;
        }
      }
      // A failed tackle leaves the player briefly slowed.
      const slowMul = p.slowT > 0 ? 0.55 : 1;
      p.x += p.vx * dt * slowMul;
      p.y += p.vy * dt * slowMul;
      // Keep players inside the pitch (keepers may step into their goal).
      const margin = p.role === 'GK' ? GOAL.depth + 4 : 6;
      p.x = clamp(p.x, PITCH.x - margin, PITCH.x + PITCH.w + margin);
      p.y = clamp(p.y, PITCH.y - 4, PITCH.y + PITCH.h + 4);
      // Separate overlapping players a touch.
      for (const q of this.players) {
        if (q === p) continue;
        const d = dist(p.x, p.y, q.x, q.y);
        if (d > 0.01 && d < PLAYER_R * 2 - 2) {
          const push = (PLAYER_R * 2 - 2 - d) / 2;
          const nx = (p.x - q.x) / d;
          const ny = (p.y - q.y) / d;
          p.x += nx * push; p.y += ny * push;
        }
      }
    }

    // --- ball ---
    if (this.ball.owner) {
      const o = this.ball.owner;
      const tx = o.x + o.fx * (PLAYER_R + BALL_R + 3);
      const ty = o.y + o.fy * (PLAYER_R + BALL_R + 3);
      // Loose dribble: the ball trails the feet instead of gluing to them.
      const k = Math.min(1, dt * 11);
      this.ball.x += (tx - this.ball.x) * k;
      this.ball.y += (ty - this.ball.y) * k;
      this.ball.vx = o.vx;
      this.ball.vy = o.vy;
    } else {
      this._updateBallFree(dt, false);
    }

    // Record the ball's trail for the goal replay (last ~4s at 60fps).
    this.trail.push({ x: this.ball.x, y: this.ball.y });
    if (this.trail.length > 240) this.trail.shift();

    // Control follows the ball.
    this.setControl();
  }

  _updateBallFree(dt, celebratory) {
    const b = this.ball;
    b.noPick = Math.max(0, b.noPick - dt);
    // Aftertouch: steer a shot you just took while it is still flying.
    const ctrl = this.controlled();
    if (!celebratory && ctrl && b.lastTouch === ctrl && len(b.vx, b.vy) > 220) {
      const mv = this._lastMove || { x: 0, y: 0 };
      b.vx += mv.x * BALL.aftertouch * dt;
      b.vy += mv.y * BALL.aftertouch * dt;
      const s = len(b.vx, b.vy);
      if (s > BALL.maxSpeed) { b.vx *= BALL.maxSpeed / s; b.vy *= BALL.maxSpeed / s; }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const decay = Math.exp(-BALL.friction * dt);
    b.vx *= decay;
    b.vy *= decay;
    if (len(b.vx, b.vy) < 4) { b.vx = 0; b.vy = 0; }

    // Goal line: crossing it inside the mouth is a goal, outside it a wall.
    const inMouth = b.y > CY - GOAL.mouth / 2 && b.y < CY + GOAL.mouth / 2;
    if (!celebratory) {
      if (b.x < PITCH.x && inMouth) { this.goalScored('blue'); return; }
      if (b.x > PITCH.x + PITCH.w && inMouth) { this.goalScored('red'); return; }
    } else {
      // During the celebration the ball nestles in the net.
      b.x = clamp(b.x, PITCH.x - GOAL.depth + 8, PITCH.x + PITCH.w + GOAL.depth - 8);
    }
    // Walls (top / bottom, and the goal line outside the mouth).
    if (b.y < PITCH.y + BALL_R) { b.y = PITCH.y + BALL_R; b.vy = Math.abs(b.vy) * BALL.wallBounce; }
    if (b.y > PITCH.y + PITCH.h - BALL_R) { b.y = PITCH.y + PITCH.h - BALL_R; b.vy = -Math.abs(b.vy) * BALL.wallBounce; }
    if (b.x < PITCH.x + BALL_R && !inMouth) { b.x = PITCH.x + BALL_R; b.vx = Math.abs(b.vx) * BALL.wallBounce; }
    if (b.x > PITCH.x + PITCH.w - BALL_R && !inMouth) { b.x = PITCH.x + PITCH.w - BALL_R; b.vx = -Math.abs(b.vx) * BALL.wallBounce; }
    // In the net, the back of the net stops the ball.
    if (inMouth) {
      if (b.x < PITCH.x - GOAL.depth + BALL_R) { b.x = PITCH.x - GOAL.depth + BALL_R; b.vx = Math.abs(b.vx) * 0.15; }
      if (b.x > PITCH.x + PITCH.w + GOAL.depth - BALL_R) { b.x = PITCH.x + PITCH.w + GOAL.depth - BALL_R; b.vx = -Math.abs(b.vx) * 0.15; }
    }
    // Goal posts: small circles at the mouth corners; the ball pings off.
    for (const px of [PITCH.x, PITCH.x + PITCH.w]) {
      for (const py of [CY - GOAL.mouth / 2, CY + GOAL.mouth / 2]) {
        const d = dist(b.x, b.y, px, py);
        if (d < BALL_R + 4 && d > 0.01) {
          const nx = (b.x - px) / d;
          const ny = (b.y - py) / d;
          const dot = b.vx * nx + b.vy * ny;
          if (dot < 0) {
            b.vx -= 2 * dot * nx;
            b.vy -= 2 * dot * ny;
            b.vx *= BALL.postBounce;
            b.vy *= BALL.postBounce;
            this.audio.tick();
          }
          b.x = px + nx * (BALL_R + 4);
          b.y = py + ny * (BALL_R + 4);
        }
      }
    }
    // Pickup: the intended receiver traps a fast ball; anyone takes a slow one.
    if (b.noPick <= 0) {
      if (b.receiver) {
        const r = b.receiver;
        if (dist(b.x, b.y, r.x, r.y) < 34 && r.kickCd <= 0) {
          this._giveBall(r);
          return;
        }
        if (len(b.vx, b.vy) < 60) b.receiver = null;
      }
      if (len(b.vx, b.vy) < 260) {
        for (const p of this.players) {
          if (p.kickCd > 0) continue;
          if (dist(b.x, b.y, p.x, p.y) < PLAYER_R + BALL_R + 3) {
            this._giveBall(p);
            return;
          }
        }
      }
    }
    // A fast ball deflects off bodies instead of being trapped, and stays
    // live for a beat after the deflection (no instant vacuum catch).
    // A deflection off the keeper is a save: the shot was on target.
    if (len(b.vx, b.vy) >= 260) {
      for (const p of this.players) {
        const d = dist(b.x, b.y, p.x, p.y);
        if (d < PLAYER_R + BALL_R && d > 0.01) {
          const nx = (b.x - p.x) / d;
          const ny = (b.y - p.y) / d;
          const dot = b.vx * nx + b.vy * ny;
          if (dot < 0) {
            if (p.role === 'GK' && b.lastTouch && b.lastTouch.team !== p.team) {
              this._countOnTarget(b.lastTouch.team);
            }
            b.vx -= 1.6 * dot * nx;
            b.vy -= 1.6 * dot * ny;
            b.vx *= 0.55; b.vy *= 0.55;
            b.noPick = 0.4;
            this.audio.tick();
          }
        }
      }
    }
  }

  _giveBall(p) {
    this.ball.owner = p;
    p.hasBall = true;
    this.ball.receiver = null;
    this.ball.lastTouch = p;
    this.ball.shotCounted = false; // a pickup ends the shot's on-target chance
    this.ball.vx = 0;
    this.ball.vy = 0;
  }

  // ---- AI ---------------------------------------------------------------

  _moveToward(p, tx, ty, dt, speed) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = len(dx, dy);
    if (d < 4) { p.vx = 0; p.vy = 0; return; }
    // Difficulty scales every AI movement (this helper is only used by AI).
    const s = Math.min(speed * this.diff().aiSpeed, d * 6);
    p.vx = (dx / d) * s;
    p.vy = (dy / d) * s;
    p.fx = dx / d; p.fy = dy / d;
  }

  _aiUpdate(p, dt) {
    const b = this.ball;
    const goalX = this.opponentGoalX(p.team);
    const ownX = this.ownGoalX(p.team);
    const atk = TEAMS[p.team].attack;

    if (p.role === 'GK') { this._aiKeeper(p, dt); return; }

    const carrier = b.owner;
    if (carrier === p) {
      // I have the ball: drive at goal, shoot in range, pass when pressed.
      const gd = dist(p.x, p.y, goalX, CY);
      const nearestFoe = this._nearestFoe(p);
      if (gd < 300 && p.decideT <= 0) {
        p.decideT = 0.5;
        this._aiShoot(p, goalX);
        return;
      }
      if (nearestFoe && dist(p.x, p.y, nearestFoe.x, nearestFoe.y) < 46 && p.decideT <= 0) {
        p.decideT = 0.6;
        if (!this.passBall(p)) this._moveToward(p, goalX, CY, dt, SPEED.outfield);
        return;
      }
      // Dribble upfield, veering away from the nearest opponent.
      let ty = CY + (p.y - CY) * 0.4;
      if (nearestFoe) ty += (p.y < nearestFoe.y ? -46 : 46);
      this._moveToward(p, p.x + atk * 220, clamp(ty, PITCH.y + 30, PITCH.y + PITCH.h - 30), dt, SPEED.dribble);
      return;
    }

    if (carrier && carrier.team === p.team) {
      // A teammate has it: push up into space, ahead of the ball.
      const shift = 0.35;
      const tx = p.homeX + (b.x - p.homeX) * shift + atk * 60;
      const ty = p.homeY + (b.y - p.homeY) * shift;
      this._moveToward(p, tx, ty, dt, SPEED.outfield * 0.85);
      return;
    }

    if (!carrier) {
      // Loose ball: the nearest outfield player on my team chases it.
      const mine = this.teamOf(p.team).filter((q) => q.role !== 'GK');
      const nearest = mine.sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y))[0];
      if (nearest === p) {
        this._moveToward(p, b.x, b.y, dt, SPEED.outfield);
      } else {
        const tx = p.homeX + (b.x - p.homeX) * 0.3;
        const ty = p.homeY + (b.y - p.homeY) * 0.3;
        this._moveToward(p, tx, ty, dt, SPEED.outfield * 0.8);
      }
      return;
    }

    // The opponent has it: nearest presses, the rest get goal-side.
    // Difficulty sets the aggression: a harder AI presses faster and
    // tackles from further out.
    const mine = this.teamOf(p.team).filter((q) => q.role !== 'GK');
    const nearest = mine.sort((a, c) => dist(a.x, a.y, carrier.x, carrier.y) - dist(c.x, c.y, carrier.x, carrier.y))[0];
    if (nearest === p) {
      this._moveToward(p, carrier.x, carrier.y, dt, SPEED.sprint * 0.96 * this.diff().aggression);
      if (dist(p.x, p.y, carrier.x, carrier.y) < 30 * this.diff().aggression) this.tackle(p);
    } else {
      const gx = ownX;
      const tx = carrier.x + (gx - carrier.x) * 0.25;
      const ty = p.homeY + (carrier.y - p.homeY) * 0.3;
      this._moveToward(p, tx, ty, dt, SPEED.outfield * 0.85);
    }
  }

  _aiKeeper(p, dt) {
    const b = this.ball;
    const gx = this.ownGoalX(p.team);
    const lineX = gx + (TEAMS[p.team].attack === 1 ? 16 : -16);
    // The keeper holds the line between the ball and the goal's centre, but
    // only mirrors the ball part-way: a keeper glued to the ball's line
    // would cover both corners at once. Corners stay open.
    let targetY = clamp(CY + (b.y - CY) * 0.45, CY - GOAL.mouth / 2 - 26, CY + GOAL.mouth / 2 + 26);
    // A shot is coming: dive at where it will cross the line. The keeper
    // reads the shot but has to guess the corner — a well-placed shot beats
    // him, a central one does not.
    if (!b.owner && len(b.vx, b.vy) > 280 && p.diveT <= 0) {
      const towardGoal = (TEAMS[p.team].attack === 1 && b.vx < 0) || (TEAMS[p.team].attack === -1 && b.vx > 0);
      const close = Math.abs(b.x - gx) < 300;
      if (towardGoal && close) {
        const t = (gx - b.x) / (b.vx || 1);
        if (t > 0 && t < 0.9) {
          // Difficulty widens or tightens the keeper's corner guess.
          const py = b.y + b.vy * t + (this.rng() - 0.5) * 90 * this.diff().keeperErr;
          if (Math.abs(py - CY) < GOAL.mouth / 2 + 46) {
            p.diveT = 0.38;
            p.diveTX = lineX;
            p.diveTY = clamp(py, CY - 90, CY + 90);
            const dx = p.diveTX - p.x;
            const dy = p.diveTY - p.y;
            const d = len(dx, dy) || 1;
            p.diveX = (dx / d) * SPEED.gkDive;
            p.diveY = (dy / d) * SPEED.gkDive;
            targetY = p.diveTY;
          }
        }
      }
    }
    if (p.diveT <= 0) this._moveToward(p, lineX, targetY, dt, SPEED.gk);
    // Smother a slow ball that reaches the keeper, then punt it upfield.
    // If the ball came from the opponent, that was a shot on target.
    if (!b.owner && len(b.vx, b.vy) < 260 && dist(b.x, b.y, p.x, p.y) < PLAYER_R + BALL_R + 4 && p.kickCd <= 0) {
      if (b.lastTouch && b.lastTouch.team !== p.team) this._countOnTarget(b.lastTouch.team);
      this._giveBall(p);
      p.decideT = 0.6;
    }
    if (p.hasBall) {
      p.decideT -= dt;
      if (p.decideT <= 0) {
        // Punt upfield toward the far forward, with a little spread.
        const mates = this.teamOf(p.team).filter((q) => q.role === 'FWD');
        const target = mates[(this.rng() * mates.length) | 0] || null;
        const tx = target ? target.x : CX + TEAMS[p.team].attack * 200;
        const ty = target ? target.y + (this.rng() - 0.5) * 120 : CY;
        this.kickBall(p, tx - p.x, ty - p.y, 560);
      }
    }
  }

  _aiShoot(p, goalX) {
    // Aim at the mouth with error; a far shot is weaker and wilder.
    // Difficulty widens or tightens the error.
    const d = dist(p.x, p.y, goalX, CY);
    const err = (this.rng() - 0.5) * (d < 200 ? 70 : 130) * this.diff().aiErr;
    const ty = clamp(CY + err, CY - GOAL.mouth / 2 + 8, CY + GOAL.mouth / 2 - 8);
    const power = clamp(560 + (300 - d) * 0.5, 480, 720);
    this.stats.shots[p.team] = (this.stats.shots[p.team] || 0) + 1;
    this.stats.shotsByPlayer[p.id] = (this.stats.shotsByPlayer[p.id] || 0) + 1;
    this.kickBall(p, goalX - p.x, ty - p.y, power);
  }

  _nearestFoe(p) {
    let best = null;
    let bd = Infinity;
    for (const q of this.players) {
      if (q.team === p.team) continue;
      const d = dist(p.x, p.y, q.x, q.y);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  // ---- screenshot states -------------------------------------------------
  // ?shot=start|play|goal|end sets up a deterministic state for screenshots
  // (the same idea as the kit starter's shots.json). Normal play never uses it.

  setShot(shot) {
    this.resetMatch();
    if (shot === 'play') {
      this.resetKickoff('blue');
      this.state = 'play';
      this.score = { red: 1, blue: 0 };
      this.clock = 107;
      this.lastEvent = { kind: 'goal', team: 'red', num: 5, clock: 145 };
      // A live attack: RED's forward dribbling at the BLUE box.
      const fwd = this.players.find((p) => p.team === 'red' && p.role === 'FWD' && p.num === 5);
      fwd.x = 880; fwd.y = 330; fwd.fx = 1; fwd.fy = 0;
      this.ball.owner = fwd; fwd.hasBall = true;
      this.ball.x = fwd.x + 20; this.ball.y = fwd.y;
      const def = this.players.find((p) => p.team === 'blue' && p.role === 'DEF' && p.num === 2);
      def.x = 950; def.y = 300;
      this.setControl();
    } else if (shot === 'goal') {
      this.resetKickoff('blue');
      this.state = 'goal';
      this.stateT = 2.6;
      this.score = { red: 2, blue: 1 };
      this.clock = 64;
      this.scorer = 'red';
      this.scorerNum = 4;
      this.lastEvent = { kind: 'goal', team: 'red', num: 4, clock: 64 };
      this.goalMsg = 'GOAL! RED!';
      this.crowdExcite = 1;
      this.ball.owner = null;
      this.ball.x = PITCH.x + PITCH.w + GOAL.depth - 12;
      this.ball.y = CY - 30;
      this.ball.vx = 30; this.ball.vy = -10;
      const colors = ['#e5484d', '#3e7bfa', '#ffd166', '#ffffff', '#7dd3fc'];
      for (let i = 0; i < 180; i++) {
        this.particles.push({
          x: PITCH.x + PITCH.w + (this.rng() - 0.5) * 120,
          y: CY + (this.rng() - 0.5) * 180,
          vx: (this.rng() - 0.5) * 420,
          vy: -80 - this.rng() * 320,
          c: colors[(this.rng() * colors.length) | 0],
          life: 3.4 + this.rng() * 1.2,
          size: 4 + this.rng() * 5,
        });
      }
    } else if (shot === 'end') {
      this.state = 'fulltime';
      this.score = { red: 3, blue: 2 };
      this.clock = 0;
      // A finished match's stats, so the screenshot shows real numbers.
      // shotsByPlayer is keyed by player id (team + 0-based slot), the
      // same key shoot() and _aiShoot() write: #4 is slot 3, #2 slot 1.
      this.stats = {
        shots: { red: 9, blue: 7 },
        onTarget: { red: 5, blue: 4 },
        possTime: { red: 96, blue: 84 },
        scorers: { red: { 4: 2, 2: 1 }, blue: { 5: 1, 3: 1 } },
        shotsByPlayer: { 'red-3': 3, 'red-1': 2, 'red-4': 1, 'blue-4': 2, 'blue-2': 1 },
      };
      this.goalLog = [
        { team: 'red', num: 4, minute: 1 },
        { team: 'blue', num: 5, minute: 1 },
        { team: 'red', num: 2, minute: 2 },
        { team: 'red', num: 4, minute: 3 },
        { team: 'blue', num: 3, minute: 3 },
      ];
    }
    // 'start' (or anything else) leaves the title screen as resetMatch set it.
  }

  result() {
    if (this.score.red > this.score.blue) return 'win';
    if (this.score.red < this.score.blue) return 'loss';
    return 'draw';
  }
}
