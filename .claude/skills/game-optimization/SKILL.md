---
name: game-optimization
description: "Game performance: frame budgets, draw-call reduction, LOD, culling, memory, and profiling. Use when a game (HTML5/WebGL or engine-based) runs below 60fps or leaks memory."
---

# Game Optimization

## Frame Budget (60fps target)
| Slice | Budget |
|-------|--------|
| Input + game logic | ~2ms |
| Physics / AI | ~2ms |
| Render (CPU submit) | ~3ms |
| GPU (draws + shaders) | ~12ms |
| Audio + misc | ~1ms |
| Headroom | rest of 16.6ms |

Profile before optimizing — never guess. Tools:
- Web: Chrome DevTools (Performance + Rendering tabs), `performance.now()` around update/render.
- Unity: `Profiler` (CPU/GPU), `Frame Debugger`, `GC Alloc` counter.
- Unreal: `stat unit`, `stat game`, `stat gpu`, Unreal Insights.
- Godot: built-in Profiler + "Profiler" remote tool.

## Top Wins (in order of impact)
1. **Reduce draw calls**: batch same-material meshes (InstancedMesh / SRP Batcher / GPU instancing).
2. **Cull**: frustum + occlusion culling on; manual culling for static objects far from camera.
3. **LOD**: 3 levels (full / 50% / 25% polys); switch at distance, not pop.
4. **Texture memory**: 2K max for most textures; use ASTC/BCn compression; mips ON.
5. **Physics**: static colliders for non-moving objects; sleep bodies when idle; reduce solver iterations.
6. **GC**: zero allocation in update loops (no `new`, no closures, no string concat per frame).
7. **Shader cost**: one dynamic branch max; pack uniforms; avoid per-pixel texture fetches > 4.

## Web/HTML5 Specifics
```js
// Instanced particles: 1 draw call for 10k particles
const mesh = new THREE.InstancedMesh(geo, mat, 10000);
mesh.instanceMatrix.needsUpdate = true; // after writing matrices

// Cap DPR — 2× is usually enough; 3× on phones kills frame rate
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

// Pause rendering when tab hidden
document.addEventListener('visibilitychange', () =>
  running = !document.hidden);
```
- Keep total texture memory < 200MB on desktop, < 80MB mobile.
- Avoid `ctx.getImageData` in hot paths.
- Web Workers: move AI/pathfinding off the main thread.

## Unity Specifics
- **DOTS/ECS** for 10k+ entities (see `unity-development` skill).
- `ObjectPool` for spawn/despawn; never instantiate/destroy per frame.
- `Addressables` async loads; unload after use to control memory.
- GC: check `Profiler` → GC Alloc column; target 0 in steady-state gameplay.

## Unreal Specifics
- Nanite for static high-poly; **don't** use for dynamic objects.
- Lumen settings: "Lumen Quality" 2-3 for most games.
- HLOD (Hierarchical LOD) for large open worlds.
- Mass Entity for crowds/swarms instead of individual Actors.

## Godot Specifics
- `MultiMesh` for many identical objects (10k+ trees/rocks).
- Occluders (`OcclusionGrid`) to skip invisible rendering.
- Physics: set `sleep` for static; `max_fixed_step` to cap physics substeps.
- Use `@onready` node caching; avoid `get_node()` string paths in loops.

## Memory Leaks (all platforms)
- Textures: dispose on scene unload; `renderer.info` (Three.js) to audit.
- Audio: `audioContext.close()` on page hide; release Unity `AudioClip` after use.
- Listeners: remove on destroy/unmount — the #1 cause of "works once, breaks on restart".

## Verification
```
Before: <fps / memory>
After:  <fps / memory>
Target met: YES / NO
Remaining bottleneck: <what's still expensive, next fix>
```
Always measure before AND after; report both numbers.
