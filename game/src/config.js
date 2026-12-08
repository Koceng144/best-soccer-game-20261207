// Night Match — shared constants for the pitch, the teams and the match.
// Canvas is a fixed 1280x720; the whole pitch is visible at a glance.
export const W = 1280;
export const H = 720;

// The pitch rect (the white boundary lines sit on its edges).
export const PITCH = { x: 110, y: 92, w: 1060, h: 536 };
export const CX = PITCH.x + PITCH.w / 2; // 640
export const CY = PITCH.y + PITCH.h / 2; // 360

// Goals sit on the left and right ends. The mouth is the opening in the
// goal line; the net extends GOAL_DEPTH behind it.
export const GOAL = { depth: 36, mouth: 150 };

// A match lasts 3 minutes of play time (the clock only runs while playing).
export const MATCH_SECONDS = 180;

// A tied match goes to 30 seconds of golden goal: the next goal wins.
export const GOLDEN_GOAL_SECONDS = 30;

export const PLAYER_R = 16;
export const BALL_R = 8;

// Movement speeds (px/s).
export const SPEED = {
  outfield: 255,
  sprint: 335,
  dribble: 225,
  gk: 240,
  gkDive: 430,
};

// Ball physics.
export const BALL = {
  friction: 0.55, // exponential decay per second while free
  wallBounce: 0.62,
  postBounce: 0.7,
  kickMin: 330,
  kickMax: 780,
  chargeTime: 0.7, // seconds of holding Space for a full-power shot
  passSpeed: 430,
  aftertouch: 260, // steering accel while a shot is in flight (px/s^2)
  maxSpeed: 900,
};

export const TEAMS = {
  red: {
    key: 'red',
    name: 'RED',
    full: 'RED FC',
    color: '#e5484d',
    dark: '#9c2b2f',
    trim: '#ffd166',
    attack: 1, // attacks the right-hand goal
    kit: '#e5484d',
  },
  blue: {
    key: 'blue',
    name: 'BLUE',
    full: 'BLUE FC',
    color: '#3e7bfa',
    dark: '#22479e',
    trim: '#7dd3fc',
    attack: -1, // attacks the left-hand goal
    kit: '#3e7bfa',
  },
};

// Difficulty: how fast the AI thinks and moves, how well it shoots, how
// sharply the keepers read a shot, and how aggressively it presses and
// tackles. EASY is a gentle introduction, NORMAL is the default, HARD is
// quick, clinical and hungry for the ball.
export const DIFFICULTY = {
  easy: { label: 'EASY', aiSpeed: 0.85, aiErr: 1.45, keeperErr: 1.35, aggression: 0.8 },
  normal: { label: 'NORMAL', aiSpeed: 1.0, aiErr: 1.0, keeperErr: 1.0, aggression: 1.0 },
  hard: { label: 'HARD', aiSpeed: 1.12, aiErr: 0.72, keeperErr: 0.72, aggression: 1.18 },
};
export const DIFFICULTY_KEYS = ['easy', 'normal', 'hard'];

// Advertising board copy, shown around the pitch in rotation.
export const AD_BOARDS = [
  { text: 'NIGHT MATCH', bg: '#e5484d', fg: '#ffffff' },
  { text: 'MAKE.FUN CUP', bg: '#1b2440', fg: '#ffd166' },
  { text: 'FLOODLIGHT ENERGY', bg: '#3e7bfa', fg: '#ffffff' },
  { text: 'RED FC', bg: '#1b2440', fg: '#ff6b6b' },
  { text: 'BLUE FC', bg: '#1b2440', fg: '#6ea8ff' },
  { text: 'MAKE.FUN', bg: '#ffd166', fg: '#1b2440' },
];
// Each team: 1 goalkeeper, 2 defenders, 2 forwards. attack=+1 means the
// team defends the left goal and attacks right; the formation is mirrored.
export const FORMATION = [
  { role: 'GK', fx: 0.045, fy: 0.5 },
  { role: 'DEF', fx: 0.24, fy: 0.28 },
  { role: 'DEF', fx: 0.24, fy: 0.72 },
  { role: 'FWD', fx: 0.44, fy: 0.32 },
  { role: 'FWD', fx: 0.44, fy: 0.68 },
];
