import * as THREE from 'three'
import { NOISE } from './shaders.js'

const SHAFT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const SHAFT_FRAG = /* glsl */ `
${NOISE}

uniform float uTime;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uSeed;

varying vec2 vUv;

void main() {
  vec2 uv = vUv;

  // a soft cone of light: bright along its spine, feathered at the edges
  float across = smoothstep(0.22, 0.5, uv.x) * smoothstep(0.78, 0.5, uv.x);
  float along = smoothstep(0.0, 0.45, uv.y) * smoothstep(1.0, 0.6, uv.y);
  float body = across * along;

  // slow volumetric breakup
  float n = fbm2(vec3(uv.x * 3.2 + uSeed, uv.y * 1.6 - uTime * 0.05, uTime * 0.04));
  float veil = 0.55 + 0.45 * n;

  float a = body * veil * uIntensity;
  gl_FragColor = vec4(uColor * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const RING_FRAG = /* glsl */ `
uniform float uProgress;
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;

void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;

  float radius = uProgress * 0.98;
  float w = 0.085 + 0.110 * uProgress;
  float ring = exp(-pow((r - radius) / w, 2.0));
  float inner = exp(-pow((r - radius * 0.62) / (w * 6.0), 2.0)) * 0.10;
  // no clean circular outline: the front is eaten away unevenly around its
  // circumference, the way a wave in tissue actually spreads
  float ang = atan(d.y, d.x);
  float patchAmt = 0.30 + 0.85 * (0.5 + 0.5 * sin(ang * 7.0 + 1.7) * sin(ang * 11.0 - 0.9))
                          * (0.5 + 0.5 * sin(ang * 17.0 + 2.3));

  float a = (ring + inner) * (1.0 - smoothstep(0.30, 0.92, uProgress)) * patchAmt;
  gl_FragColor = vec4(uColor * a * uIntensity, a * uIntensity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const FLASH_FRAG = /* glsl */ `
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;

// cheap value noise: enough to break the outline, cheap enough for a beat
float n2(vec2 p) {
  return 0.5 + 0.5 * sin(p.x * 7.3 + p.y * 5.1) * sin(p.x * 3.7 - p.y * 8.9);
}

void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;

  // light scattering through tissue: no circular outline, the front is eaten
  // away unevenly and the falloff is soft in both directions from the membrane
  float grain = 0.42 + 0.58 * (0.6 * n2(d * 6.5 + vec2(uTime * 0.7, uTime * 0.4))
                             + 0.4 * n2(d * 13.0 - vec2(uTime * 0.5, uTime * 0.9)));
  // light in living tissue: a small hot near-white core, amber as it spreads,
  // then gold trailing off. it has to fall off, not sit at one density, and the
  // amber has to dominate or the whole thing turns to grey fog
  float hot = exp(-pow(r / (0.09 + 0.06 * grain), 1.3)) * 0.55;
  float warm = exp(-pow(r / (0.34 + 0.19 * grain), 2.0)) * 0.80;
  float trail = exp(-r / (0.62 + 0.30 * grain)) * 0.11;
  float edge = 1.0 - smoothstep(0.42, 0.92, r);
  float a = (hot + warm + trail) * grain * uIntensity * edge * 0.46;

  vec3 col = vec3(1.0, 0.88, 0.68) * hot * 0.80;
  col += vec3(1.0, 0.55, 0.20) * warm * 1.05;
  col += vec3(0.92, 0.40, 0.12) * trail * 0.55;
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const SIMPLE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

function shaft({ width, height, intensity, seed, color, position, rotation }) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
      uSeed: { value: seed },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat)
  mesh.position.copy(position)
  mesh.rotation.set(rotation[0], rotation[1], rotation[2])
  mesh.frustumCulled = false
  mesh.renderOrder = -5
  return mesh
}

/**
 * Volumetric light through the medium, plus the fertilisation shockwave.
 */
export function createAtmosphere({ quality = 'desktop' } = {}) {
  const group = new THREE.Group()
  const shafts = []

  const configs =
    quality === 'mobile'
      ? [
          { width: 14, height: 8, intensity: 0.22, seed: 4.3, color: 0xbfd8ff, position: [3.4, 3.4, -5], rotation: [0, -0.34, -0.5] },
        ]
      : [
          { width: 13, height: 8, intensity: 0.26, seed: 4.3, color: 0xbfd8ff, position: [3.6, 3.3, -4.6], rotation: [0, -0.34, -0.5] },
          { width: 18, height: 9, intensity: 0.16, seed: 7.1, color: 0x8fb6ff, position: [6.4, -0.4, -8.5], rotation: [0, -0.5, 0.28] },
        ]

  for (const c of configs) {
    const s = shaft({ ...c, position: new THREE.Vector3(...c.position) })
    shafts.push(s)
    group.add(s)
  }

  // ── shockwave ring, aligned to the membrane normal ───────────────────
  const ringMat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_VERT,
    fragmentShader: RING_FRAG,
    uniforms: {
      uProgress: { value: 1 },
      uColor: { value: new THREE.Color(0xfff0d8) },
      uIntensity: { value: 0.20 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat)
  ring.visible = false
  ring.frustumCulled = false
  ring.renderOrder = 999
  group.add(ring)

  const ring2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat.clone())
  ring2.material.uniforms.uIntensity.value = 0.05
  ring2.visible = false
  ring2.frustumCulled = false
  ring2.renderOrder = 998
  group.add(ring2)

  const flashMat = new THREE.ShaderMaterial({
    vertexShader: SIMPLE_VERT,
    fragmentShader: FLASH_FRAG,
    uniforms: { uIntensity: { value: 0 }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  })
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flashMat)
  flash.visible = false
  flash.frustumCulled = false
  flash.renderOrder = 1000
  group.add(flash)

  let ringTime = 99

  return {
    object: group,
    triggerShockwave(position, normal, scale = 2.6) {
      ring.position.copy(position)
      ring2.position.copy(position)
      const look = position.clone().add(normal)
      ring.lookAt(look)
      ring2.lookAt(look)
      ring.scale.setScalar(scale)
      ring2.scale.setScalar(scale * 1.9)
      ring.visible = true
      ring2.visible = true
      ringTime = 0
      flash.position.copy(position).addScaledVector(normal, 0.04)
      flash.lookAt(position.clone().addScaledVector(normal, 2))
      flash.visible = true
    },
    update(time, dt) {
      for (const s of shafts) s.material.uniforms.uTime.value = time
      if (flash.visible) {
        const f = Math.max(0, 1 - ringTime / 0.34)
        flashMat.uniforms.uIntensity.value = f * f * 1.9
        flashMat.uniforms.uTime.value = ringTime
        flash.scale.setScalar(0.55 + ringTime * 2.4)
        if (f <= 0) flash.visible = false
      }
      if (ringTime < 99) {
        ringTime += dt
        const p1 = Math.min(1, ringTime / 0.46)
        const p2 = Math.min(1, ringTime / 0.95)
        ring.material.uniforms.uProgress.value = p1
        ring2.material.uniforms.uProgress.value = p2
        if (p1 >= 1) ring.visible = false
        if (p2 >= 1) {
          ring2.visible = false
          ringTime = 99
        }
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose()
          o.material.dispose()
        }
      })
    },
  }
}
