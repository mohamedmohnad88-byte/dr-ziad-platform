---
name: game-development
description: "Game architecture, game loop, state machines, entity-component design, and input handling in TypeScript/JS. Reference skill — no game engine (Unity/Unreal/Godot) is installed; games are built as HTML5/Canvas/WebGL using the engine-free approach below."
---

# Game Development

> No engine is installed (Unity, Unreal, Godot all absent). Games are built as **HTML5 / Canvas / WebGL** projects. Node.js is available for tooling.

## Project Layout
```
game/
  index.html
  main.js
  game/
    loop.js          # fixed-timestep update + render
    state.js         # state machine
    entities.js      # ECS-lite
    input.js         # keyboard/mouse/touch
    camera.js
    audio.js
  assets/
```

## Game Loop (fixed timestep)
```js
const STEP = 1 / 60;
let acc = 0, last = performance.now();

function frame(now) {
  acc += Math.min((now - last) / 1000, 0.1);
  last = now;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  render(acc / STEP); // interpolation factor for smooth motion
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```
- `update(dt)` = simulation (physics, AI, input effects) — deterministic, fixed dt.
- `render(alpha)` = draw, interpolate between previous and current state.

## State Machine
```js
const States = {
  MENU:     () => { /* draw menu, listen for start */ },
  PLAYING:  () => { /* game update + render */ },
  PAUSED:   () => { /* overlay */ },
  GAMEOVER: () => { /* results, restart input */ },
};
let state = States.MENU;
function switchState(next) { state = States[next]; }
```

## Entity-Component (Lite)
```js
// Component = plain data; System = update function
player.components = {
  transform: { x: 0, y: 0, vx: 0, vy: 0 },
  velocity:  { max: 5 },
  health:    { current: 3, max: 3 },
};

function systemTransform(entities, dt) {
  for (const e of entities) {
    const t = e.components?.transform;
    if (!t) continue;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
  }
}
// Run systems in order each update: input → forces → transform → collisions
```

## Collision
- **AABB**: `a.x < b.x + b.w && a.x + a.w > b.x && ...`
- **Circle**: squared distance check (avoid `Math.hypot` in hot loops).
- **Sweep** for fast projectiles: test the path, not just endpoints.

## Input
```js
const keys = {};
addEventListener('keydown', e => keys[e.code] = true);
addEventListener('keyup',   e => keys[e.code] = false);
// In update: if (keys['KeyA']) moveLeft();
// Touch: pointerdown/pointermove with delta-from-last for drag.
```

## Rendering
| Choice | Use when |
|--------|----------|
| Canvas 2D | 2D games, a few thousand sprites, fast iteration |
| Three.js (WebGL) | 3D games, particles > 5k (see `webgl-shaders` skill) |
| PixiJS (`npm i pixi.js`) | 2D at scale: batching, filters |

## Audio
- Web Audio API: `AudioContext` + `AudioBufferSourceNode` for SFX; pre-decode buffers on load.
- Duck music under SFX: ramp music gain down 0.5 and back.

## QA
- No framerate spikes: profile update vs render split with `performance.now()`.
- Determinism: same input sequence → same state (seed any RNG used in update).
- Input edge cases: key held through state change, rapid double-tap on mobile.
