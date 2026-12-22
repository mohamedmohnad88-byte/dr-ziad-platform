---
name: threejs-development
description: "Interactive 3D websites and WebGL scenes with Three.js / React Three Fiber. Use for 3D product viewers, particle systems, shader effects, and real-time 3D on the web."
---

# Three.js Development

For React use **React Three Fiber** + **@react-three/drei**. For vanilla, use Three.js directly.

## Setup (vanilla)
```bash
npm i three
```

## Minimal Scene
```js
import * as THREE from 'three';
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth/innerHeight, 0.1, 100);
camera.position.z = 5;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const mesh = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1.4, 0),
  new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0.9 })
);
scene.add(mesh, new THREE.DirectionalLight(0xffffff, 2).position.set(3,3,4).clone());

(function loop(t){
  requestAnimationFrame(loop);
  mesh.rotation.y = t/2000;
  renderer.render(scene, camera);
})(0);
addEventListener('resize', () => {
  camera.aspect = innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
```

## Product Visualization
- Load GLTF: `GLTFLoader` → `gltf.scene`.
- Materials: PBR (`MeshStandardMaterial` / `MeshPhysicalMaterial`). Set `envMap` via `RoomEnvironment` or HDRI.
- Turntable: rotate on a pivot, or user-drag via `OrbitControls` (drei: `<OrbitControls/>`).
- Spotlight + environment lighting for product realism.

## Shader-Based Effects
Custom `ShaderMaterial` for particles/heat/distortion:
```js
const mat = new THREE.ShaderMaterial({
  uniforms: { uTime:{value:0} },
  vertexShader: `
    uniform float uTime;
    void main(){
      vec3 p = position;
      p.z += sin(p.x*4.0 + uTime)*0.15;
      gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0);
    }`,
  fragmentShader: `
    void main(){ gl_FragColor = vec4(0.2,0.6,1.0,1.0); }`,
});
```

## Performance
- Cap pixel ratio: `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`.
- Reuse geometries/materials; dispose on unmount.
- Frustum-cull, LOD for distant assets.
- Particles: `Points` + a single buffer, not thousands of meshes.
- See `gsap-performance` and `creative-quality-assurance` for QA.

## R3F Notes
- Wrap in `<Canvas>`. Use `useFrame` for per-frame logic.
- `@react-three/drei` helpers: `OrbitControls`, `Environment`, `Float`, `Stage`, `useGLTF`.
- Suspend loading: `<Suspense fallback={...}>`.
