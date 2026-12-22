---
name: webgl-shaders
description: "Custom GLSL shaders for WebGL particles, post-processing, and shader-based visual effects. Use when you need effects beyond built-in Three.js materials."
---

# WebGL Shaders

## Basic ShaderMaterial
```js
new THREE.ShaderMaterial({
  uniforms: {
    uTime:  { value: 0 },
    uSize:  { value: 2.0 },
    uColor: { value: new THREE.Color(0x44aaff) },
  },
  vertexShader: `
    uniform float uTime;
    uniform float uSize;
    attribute float aSize;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize * uSize * (200.0 / -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uColor;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d);
      gl_FragColor = vec4(uColor, a);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
```

## Particle System
```js
const N = 5000;
const geo = new THREE.BufferGeometry();
const pos  = new Float32Array(N * 3);
const size = new Float32Array(N);
const vel  = new Float32Array(N * 3);

for (let i = 0; i < N; i++) {
  pos[i*3]   = (Math.random()-0.5) * 20;
  pos[i*3+1] = (Math.random()-0.5) * 20;
  pos[i*3+2] = (Math.random()-0.5) * 20;
  size[i]    = Math.random() * 3 + 1;
  vel[i*3]   = Math.random() - 0.5;
  vel[i*3+1] = Math.random() - 0.5;
  vel[i*3+2] = Math.random() - 0.5;
}
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
geo.setAttribute('aSize',    new THREE.BufferAttribute(size, 1));

// Update in animation loop:
// pos[i*3] += vel[i*3] * dt;  // then mark needsUpdate
const points = new THREE.Points(geo, shaderMat);
```

## Post-Processing (Three.js EffectComposer)
```js
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }     from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass }from 'three/addons/postprocessing/UnrealBloomPass.js';

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(
  new THREE.Vector2(innerWidth, innerHeight),
  0.8,  // strength
  0.4,  // radius
  0.1   // threshold
));
// In loop: composer.render() instead of renderer.render()
```

## Common Fragment Tricks
| Effect | Approach |
|--------|----------|
| Noise / grain | `fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)` |
| Scanlines | `sin(gl_FragCoord.y * PI * 1.5)` at low opacity |
| Chromatic aberration | Sample three channels at offset UVs in post pass |
| Heat / distortion | `uv.x += sin(uv.y * 10 + uTime) * 0.02` |
| Radial fade | `smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5))` |

## Performance
- Prefer a single `THREE.Points` draw call over N meshes.
- Update buffer attributes with `needsUpdate = true`, not full rebuild.
- Limit fragment work: early-return or skip where opacity ≈ 0.
- Test on low-end GPU; cap particle count to 5k for 60fps on most devices.
