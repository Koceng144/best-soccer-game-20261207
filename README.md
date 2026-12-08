# Night Match

[![make.fun](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/Koceng144/best-soccer-game-20261207/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/Koceng144/best-soccer-game-20261207/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

**Night Match** — a 5-a-side soccer game under the floodlights, built for
make.fun's [Make the best soccer game](https://make.fun/bounty/best-soccer-game-20261207-1600)
bounty. MERAH FC vs BIRU FC, 3 minutes on the clock, most goals wins.

## Play

```sh
node serve.ts
# open http://localhost:8080
```

- **WASD / arrow keys** — move (the gold-ringed player is yours; control
  switches to the teammate nearest the ball)
- **SPACE (hold)** — charge a shot, release to strike; steer it in flight
  with the move keys (aftertouch)
- **X** — pass to a teammate
- **SHIFT** — sprint

## What is in it

- A full top-down pitch you can read at a glance: striped grass, white
  markings, two goals with nets, floodlit night stadium with a living crowd
- A physics ball: friction, post bounces, loose dribbling (never glued to
  the feet), aftertouch curl after a shot
- AI on both sides: teammates make runs, opponents press and tackle,
  goalkeepers track the ball and dive at shots
- A complete match: title screen, kick-off after every goal, goal
  celebration with confetti and crowd swell, 3:00 clock, scoreboard, and a
  full-time screen with the result and a restart
- WebAudio whistle, kick thump and crowd cheer — no audio files, no network

## Layout

- `game/` — the playable game as static files (`index.html` + ES modules
  under `game/src/`), offline, no libraries
- `main.ts` — the entry program (Node 22): copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json`
- `screenshots/` — real renders of the game's own code
- `vendor/makefun-game.ts` — the kit's library, unchanged
