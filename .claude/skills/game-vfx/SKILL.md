---
name: game-vfx
description: "Game visual effects: particle systems, shader-based VFX, post-processing, and impact effects. Use when building VFX for HTML5/Canvas/WebGL games (no engine installed in this environment)."
---

# Game VFX (Web/HTML5 Approach)

> No game engine installed. VFX here = **WebGL particles, Canvas 2D effects, and shader post-processing** for HTML5 games, or **code patterns** the user ports into Unity/Unreal/Godot.

## Particle System (Three.js)
```js
// Reuse the webgl-shaders skill pattern; key params:
// - N particles in one BufferGeometry (not N meshes)
// - Update positions each frame; mark needsUpdate
// - Life cycle: alpha fade-out in last 20% of lifetime
// - Color ramp: white (impact) → brand color → transparent

const N = 3000;
const geo = new THREE.BufferGeometry();
const pos  = new Float32Array(N * 3);
const life = new Float32Array(N); // 0..1 remaining
const vel  = new Float32Array(N * 3);

function spawnBurst(origin, count, spread = 5) {
  for (let i = 0; i < count; i++) {
    const idx = nextIdx;
    pos[idx*3]   = origin.x;
    pos[idx*3+1] = origin.y;
    pos[idx*3+2] = origin.z;
    vel[idx*3]   = (Math.random()-0.5) * spread;
    vel[idx*3+1] = Math.random() * spread; // upward bias
    vel[idx*3+2] = (Math.random()-0.5) * spread;
    life[idx]    = 1.0;
    nextIdx = (nextIdx + 1) % N;
  }
  needsUpdate = true;
}

function updateParticles(dt) {
  for (let i = 0; i < N; i++) {
    if (life[i] <= 0) continue;
    life[i] -= dt * 1.5;
    pos[i*3]   += vel[i*3]   * dt;
    pos[i*3+1] += vel[i*3+1] * dt;
    pos[i*3+2] += vel[i*3+2] * dt;
    vel[i*3+1] -= 10 * dt; // gravity
  }
  geo.attributes.position.needsUpdate = true;
}
```

## Canvas 2D VFX (lighter-weight)
```js
// For 2D games, skip WebGL; draw on main canvas:
function drawExplosion(ctx, x, y, r, color) {
  ctx.save();
  ctx.globalAlpha = 0.6;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'transparent');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
// Screen shake: translate canvas by decaying random offset each frame.
```

## Post-Processing VFX (Three.js EffectComposer)
```js
// See webgl-shaders skill for full setup. Game-specific presets:
// Impact flash:  white overlay, alpha 0.8 → 0 over 100ms
// Low-health pulse: red vignette, opacity oscillates at 1Hz, grows with damage
// Slow-mo: render at normal rate, apply timeScale=0.3 to game.update(dt)
```

## Unity / Unreal / Godot Porting
| Effect | Godot | Unity | Unreal |
|--------|-------|-------|--------|
| Particle burst | `GPUParticles3D` + `ConeShape3D` | `ParticleSystem` + `Burst` | `Niagara` |
| Screen shake | `CameraNode` offset + decay | `CameraShaker` (Asset Store) or manual | `CameraShake` (Gameplay) |
| Slow-mo | `get_tree().set_time_scale(0.3)` | `Time.timeScale = 0.3f` | `TimeDilation` (Gameplay) |
| Impact flash | `Light` intensity spike | `Light` + `Flash` component | `Material` emission spike |

## Rules
- Pool all particle systems — never `new` in the update loop.
- Cap total live particles: 10k for WebGL on mid-range GPU; 50k+ for Unity DOTS.
- Additive blending (`THREE.AdditiveBlending`) for glow; normal blend for smoke.
- Sound sync: SFX start frame = VFX start frame, not "near" it.
