import * as THREE from 'three'
import { createRng } from './noise.js'

const POINT_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aTint;

uniform float uTime;
uniform float uPixelRatio;
uniform float uScale;
uniform vec3 uOrigin;
uniform float uBurst;
uniform float uRadial;
uniform vec3 uDrift;
uniform float uFade;

varying float vAlpha;
varying float vTint;

void main() {
  // ambient drift: layered sines, no noise texture needed
  vec3 drift = vec3(
    sin(uTime * 0.13 + aPhase) * uDrift.x,
    cos(uTime * 0.11 + aPhase * 1.3) * uDrift.y,
    sin(uTime * 0.09 + aPhase * 0.7) * uDrift.z
  );

  // radial release: the position attribute is an offset from uOrigin and the
  // expansion is driven by a single progress uniform
  float b = clamp(uBurst, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - b, 2.4);
  vec3 p = position * mix(1.0, ease, uRadial) + uOrigin + drift * (1.0 - uRadial);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float size = aSize * uScale * (1.0 - 0.35 * b);
  gl_PointSize = max(1.0, size * uPixelRatio * (90.0 / max(0.001, -mv.z)));

  float flicker = 0.35 + 0.65 * abs(sin(uTime * 0.6 + aPhase));
  float burstFade = pow(1.0 - b, 1.6);
  vAlpha = uFade * mix(flicker, burstFade, uRadial);
  vTint = aTint;
}
`

const POINT_FRAG = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;

varying float vAlpha;
varying float vTint;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = pow(1.0 - r, 2.8) * 0.72;
  vec3 col = mix(uColorA, uColorB, vTint);
  gl_FragColor = vec4(col, a * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

function makePoints(count, { sizeRange, drift, colors, opacity = 1 }) {
  const rng = createRng(101 + count)
  const positions = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const phases = new Float32Array(count)
  const tints = new Float32Array(count)

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 26
    positions[i * 3 + 1] = (rng() - 0.5) * 16
    positions[i * 3 + 2] = (rng() - 0.5) * 18 - 2
    sizes[i] = sizeRange[0] + rng() * (sizeRange[1] - sizeRange[0])
    phases[i] = rng() * Math.PI * 2
    tints[i] = rng()
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
  geo.setAttribute('aTint', new THREE.BufferAttribute(tints, 1))

  const material = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uScale: { value: 1 },
      uOrigin: { value: new THREE.Vector3() },
      uBurst: { value: 0 },
      uRadial: { value: 0 },
      uDrift: { value: new THREE.Vector3(...drift) },
      uFade: { value: opacity },
      uColorA: { value: new THREE.Color(colors[0]) },
      uColorB: { value: new THREE.Color(colors[1]) },
    },
  })

  const points = new THREE.Points(geo, material)
  points.frustumCulled = false
  return points
}

/** Fine suspended matter drifting through the medium. */
export function createAmbientMotes({ count = 520, quality = 'desktop' } = {}) {
  const points = makePoints(count, {
    sizeRange: quality === 'mobile' ? [0.5, 1.5] : [0.45, 1.8],
    drift: [0.6, 0.5, 0.45],
    colors: [0x6fd8ff, 0xffc9a0],
    opacity: 0.5,
  })
  return {
    object: points,
    update(time, pixelRatio) {
      points.material.uniforms.uTime.value = time
      points.material.uniforms.uPixelRatio.value = pixelRatio
    },
    dispose() {
      points.geometry.dispose()
      points.material.dispose()
    },
  }
}

/**
 * Particle release at the moment of fertilisation: a fast radial spray plus a
 * slower shell of cortical granules spreading along the membrane.
 */
export function createFertilisationBurst({ count = 900, quality = 'desktop' } = {}) {
  const total = quality === 'mobile' ? Math.floor(count * 0.5) : count
  const rng = createRng(404)
  const positions = new Float32Array(total * 3)
  const sizes = new Float32Array(total)
  const phases = new Float32Array(total)
  const tints = new Float32Array(total)

  const dir = new THREE.Vector3()
  for (let i = 0; i < total; i++) {
    // hemisphere of directions biased around +X/+Z (the membrane contact side)
    const u = rng()
    const v = rng()
    const theta = u * Math.PI * 2
    const phi = Math.acos(1 - 2 * v * 0.85)
    dir.set(Math.sin(phi) * Math.cos(theta), Math.sin(phi) * Math.sin(theta), Math.cos(phi))
    const spread = 0.35 + rng() * 2.4
    positions[i * 3] = dir.x * spread
    positions[i * 3 + 1] = dir.y * spread * 0.8
    positions[i * 3 + 2] = dir.z * spread * 0.7
    sizes[i] = 0.5 + rng() * 2.1
    phases[i] = rng() * Math.PI * 2
    tints[i] = rng()
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
  geo.setAttribute('aTint', new THREE.BufferAttribute(tints, 1))

  const material = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uScale: { value: 0.30 },
      uOrigin: { value: new THREE.Vector3() },
      uBurst: { value: 0 },
      uRadial: { value: 1 },
      uDrift: { value: new THREE.Vector3(0, 0, 0) },
      uFade: { value: 1 },
      uColorA: { value: new THREE.Color(0xffcfa0) },
      uColorB: { value: new THREE.Color(0xff9a52) },
    },
  })

  const points = new THREE.Points(geo, material)
  points.frustumCulled = false
  points.visible = false

  return {
    object: points,
    trigger(origin) {
      material.uniforms.uOrigin.value.copy(origin)
      material.uniforms.uBurst.value = 0
      points.visible = true
    },
    update(time, progress, pixelRatio) {
      material.uniforms.uTime.value = time
      material.uniforms.uPixelRatio.value = pixelRatio
      material.uniforms.uBurst.value = progress
      if (progress >= 1) points.visible = false
    },
    dispose() {
      points.geometry.dispose()
      material.dispose()
    },
  }
}
