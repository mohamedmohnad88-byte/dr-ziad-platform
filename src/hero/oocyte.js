import * as THREE from 'three'
import { NOISE } from './shaders.js'
import { createRng } from './noise.js'

const BODY_VERT = /* glsl */ `
${NOISE}

uniform float uTime;
uniform float uRipple;
uniform vec3 uContactDir;

varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vRing;
varying float vAng;

void main() {
  vec3 p = position;
  vec3 dir = normalize(position);

  // slow membrane undulation so the surface never looks like a perfect ball
  float und = fbm2(dir * 2.4 + vec3(0.0, uTime * 0.05, uTime * 0.028));
  p += normal * (und * 0.030 + 0.012 * sin(dir.y * 5.0 + uTime * 0.6) + 0.008 * sin(dir.x * 7.3 - uTime * 0.4));

  // two places where the membrane thins and pulls in, so the outline is
  // broken and the cell stops reading as a perfect sphere
  vec3 dentA = normalize(vec3(-0.38, 0.66, 0.65));
  vec3 dentB = normalize(vec3(0.74, -0.56, 0.37));
  float da = exp(-pow(acos(clamp(dot(dir, dentA), -1.0, 1.0)) * 5.2, 2.0));
  float db = exp(-pow(acos(clamp(dot(dir, dentB), -1.0, 1.0)) * 6.4, 2.0));
  p -= normal * (da * 0.055 + db * 0.038);

  // fertilisation ripple: a wave front travelling over the membrane
  float ang = acos(clamp(dot(dir, uContactDir), -1.0, 1.0));
  float front = uRipple * 2.9;
  float ring = exp(-pow((ang - front) * 6.5, 2.0)) * (1.0 - smoothstep(0.85, 1.0, uRipple));
  p += normal * ring * 0.06;

  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vObj = p;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vRing = ring;
  vAng = ang;

  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const BODY_FRAG = /* glsl */ `
${NOISE}

uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform vec3 uKeyColor;
uniform vec3 uRimColor;
uniform float uTime;
uniform float uFlash;
uniform float uContactGlow;
uniform float uSpark;

varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vRing;
varying float vAng;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 p = normalize(vObj);

  // ── interior: granular, denser toward the centre (limb darkening) ────
  float gran = fbm3(p * 12.0 + vec3(0.0, uTime * 0.02, -uTime * 0.014));
  float coarse = fbm2(p * 3.6 - vec3(0.0, uTime * 0.008, 0.0));
  float fine = snoise(p * 46.0 + vec3(0.0, uTime * 0.03, 0.0));

  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float thickness = pow(ndv, 0.62);

  // dark-field look: a dense, dim interior with luminous granules and a
  // thin membrane that catches the light
  vec3 dense = vec3(0.010, 0.0015, 0.0025);
  vec3 body = vec3(0.185, 0.021, 0.018);
  vec3 col = mix(body, dense, thickness * 1.15);

  // granular cytoplasm: bright grains sitting in dark voids. this is what
  // stops the cell reading as a smooth planet
  float micro = snoise(p * 96.0 + vec3(0.0, uTime * 0.05, 0.0));
  float g1 = smoothstep(0.30, 0.66, gran);
  float g2 = smoothstep(0.50, 0.88, fine);
  float g3 = smoothstep(0.45, 0.80, micro);
  float voids = smoothstep(0.48, 0.84, coarse);
  col += vec3(0.80, 0.26, 0.075) * g1 * (0.22 + 1.15 * thickness);
  col += vec3(0.90, 0.60, 0.28) * g2 * 0.30;
  col += vec3(1.0, 0.74, 0.44) * g3 * 0.14;
  col *= 1.0 - voids * 0.52;
  col = mix(col, col * vec3(1.15, 0.62, 0.55), smoothstep(0.62, 0.98, coarse) * 0.45);

  // membrane: thin edge transmits light, and a dark band just inside it
  // separates the shell from the interior
  float fres = pow(1.0 - ndv, 3.0);
  col *= 1.0 - pow(1.0 - ndv, 1.6) * (1.0 - pow(1.0 - ndv, 3.0)) * 1.4;
  col += vec3(1.0, 0.44, 0.15) * fres * 1.25 * (0.55 + 0.9 * gran);
  col += vec3(1.0, 0.62, 0.34) * pow(1.0 - ndv, 8.0) * 0.26;

  // directional light
  float key = clamp(dot(N, uKeyDir) * 0.5 + 0.5, 0.0, 1.0);
  key = pow(key, 1.35);
  float rim = clamp(dot(N, uRimDir) * 0.5 + 0.5, 0.0, 1.0);
  rim = pow(rim, 2.6);

  col *= 0.88 + 0.16 * key;
  col += uRimColor * rim * 0.10;

  // wet specular on the vitelline membrane
  vec3 H = normalize(uKeyDir + V);
  col += uKeyColor * pow(max(dot(N, H), 0.0), 48.0) * 0.22;

  // cortical granules just under the surface
  col += vec3(1.0, 0.72, 0.42) * smoothstep(0.55, 0.98, 1.0 - ndv) * 0.045 * (0.5 + 0.5 * gran);

  // fertilisation
  col += vec3(1.0, 0.92, 0.78) * vRing * 3.4;
  col += vec3(1.0, 0.86, 0.66) * uFlash * 0.02;
  col += vec3(1.0, 0.72, 0.45) * uContactGlow * exp(-vAng * 6.0) * 0.55;

  // the spark: a tight, hot point at the point of contact, one beat long
  col += vec3(1.0, 0.96, 0.88) * exp(-vAng * 26.0) * uSpark * 14.0;

  // the shell is translucent: the rim lets the far side of the corona and the
  // granules behind the cell read through it
  float shell = pow(1.0 - ndv, 2.6);
  float alpha = mix(0.94, 0.42, shell);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const ZONA_VERT = /* glsl */ `
uniform float uTime;
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vObj = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const ZONA_FRAG = /* glsl */ `
${NOISE}

uniform float uTime;
uniform vec3 uRimColor;
uniform float uFlash;

varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 p = normalize(vObj);

  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);

  // radial striations of the zona pellucida
  float stri = fbm2(vec3(p.x * 17.0, p.y * 17.0, p.z * 4.2) + vec3(0.0, 0.0, uTime * 0.02));
  float haze = 0.5 + 0.5 * fbm2(p * 5.0 + vec3(uTime * 0.03));

  float a = (0.004 + 0.5 * fres) * (0.4 + 0.6 * stri) * (0.6 + 0.7 * haze);
  a += uFlash * 0.10 * fres;

  vec3 col = mix(vec3(0.55, 0.26, 0.12), uRimColor * 0.6, 0.4) * (0.4 + 1.4 * fres);

  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const CORONA_VERT = /* glsl */ `
${NOISE}

attribute vec3 aDir;
attribute float aRadius;
attribute float aScale;
attribute float aPhase;
attribute float aTint;

uniform float uTime;
uniform float uReact;
uniform vec3 uContactDir;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vTint;
varying float vReact;
varying vec3 vObj;

void main() {
  // breathing drift so the crown is never a static ring
  float wobble = sin(uTime * 0.55 + aPhase) * 0.03 + sin(uTime * 0.23 + aPhase * 2.3) * 0.022;
  float ang = acos(clamp(dot(aDir, uContactDir), -1.0, 1.0));
  float push = uReact * (0.05 + 0.45 * exp(-pow(ang * 1.4, 2.0)));

  vec3 centre = aDir * (aRadius + wobble + push);
  vec3 local = position * aScale;
  vec3 p = centre + local;

  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vTint = aTint;
  vReact = uReact * exp(-pow(ang * 1.4, 2.0));
  vObj = p;

  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const CORONA_FRAG = /* glsl */ `
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform vec3 uRimColor;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vTint;
varying float vReact;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 1.8);

  float key = clamp(dot(N, uKeyDir) * 0.5 + 0.5, 0.0, 1.0);
  key = pow(key, 1.4);
  float rim = clamp(dot(N, uRimDir) * 0.5 + 0.5, 0.0, 1.0);

  vec3 base = mix(vec3(0.14, 0.030, 0.035), vec3(0.68, 0.26, 0.13), vTint);
  vec3 col = base * (0.35 + 1.0 * key);
  col += vec3(0.9, 0.42, 0.18) * fres * 0.65;
  col += uRimColor * pow(rim, 2.2) * 0.12;
  col += vec3(1.0, 0.8, 0.55) * vReact * 0.16;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const GLOW_FRAG = /* glsl */ `
uniform vec3 uInner;
uniform vec3 uOuter;
uniform float uIntensity;
uniform float uPower;
varying vec2 vUv;

void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;
  float a = pow(clamp(1.0 - r, 0.0, 1.0), uPower);
  vec3 col = mix(uInner, uOuter, clamp(r, 0.0, 1.0));
  gl_FragColor = vec4(col * a * uIntensity, a * uIntensity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

function glowPlane(size, colorInner, colorOuter, intensity, power) {
  const material = new THREE.ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: {
      uInner: { value: new THREE.Color(colorInner) },
      uOuter: { value: new THREE.Color(colorOuter) },
      uIntensity: { value: intensity },
      uPower: { value: power },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material)
  mesh.frustumCulled = false
  return mesh
}

export class Oocyte {
  constructor({ radius = 1, quality = 'desktop' } = {}) {
    this.radius = radius
    this.group = new THREE.Group()

    const detail = quality === 'mobile' ? [48, 32] : [80, 60]

    this.uniforms = {
      uTime: { value: 0 },
      uRipple: { value: 0 },
      uFlash: { value: 0 },
      uReact: { value: 0 },
      uContactGlow: { value: 0 },
      uSpark: { value: 0 },
      uContactDir: { value: new THREE.Vector3(0, 0, 1) },
      uKeyDir: { value: new THREE.Vector3(0.74, 0.5, 0.44).normalize() },
      uRimDir: { value: new THREE.Vector3(-0.55, 0.3, -0.78).normalize() },
      uKeyColor: { value: new THREE.Color(0xffe2c4) },
      uRimColor: { value: new THREE.Color(0x7fd4ff) },
    }

    // ── tight halo directly behind the cell ─────────────────────────────
    this.halo = glowPlane(radius * 2.4, 0xff7a3c, 0x1a0820, 0.045, 5.5)
    this.halo.position.z = -radius * 1.2
    this.group.add(this.halo)

    // ── oocyte body ─────────────────────────────────────────────────────
    const bodyGeo = new THREE.SphereGeometry(radius, detail[0], detail[1])
    this.bodyMaterial = new THREE.ShaderMaterial({
      vertexShader: BODY_VERT,
      fragmentShader: BODY_FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
    })
    this.body = new THREE.Mesh(bodyGeo, this.bodyMaterial)
    this.body.renderOrder = 3
    this.group.add(this.body)

    this.nucleus = null

    // ── zona pellucida ──────────────────────────────────────────────────
    const zonaGeo = new THREE.SphereGeometry(radius * 1.09, detail[0], detail[1])
    this.zonaMaterial = new THREE.ShaderMaterial({
      vertexShader: ZONA_VERT,
      fragmentShader: ZONA_FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.zona = new THREE.Mesh(zonaGeo, this.zonaMaterial)
    this.zona.renderOrder = 1
    this.group.add(this.zona)

    // ── corona radiata: a fine granular crown hugging the zona ──────────
    const cellCount = quality === 'mobile' ? 200 : 400
    const rng = createRng(23)
    const dirs = new Float32Array(cellCount * 3)
    const radii = new Float32Array(cellCount)
    const scales = new Float32Array(cellCount)
    const phases = new Float32Array(cellCount)
    const tints = new Float32Array(cellCount)

    const golden = Math.PI * (3 - Math.sqrt(5))
    for (let i = 0; i < cellCount; i++) {
      const y = 1 - (i / (cellCount - 1)) * 2
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      const theta = golden * i
      let dx = Math.cos(theta) * r
      let dy = y
      let dz = Math.sin(theta) * r
      const j = 0.16
      dx += (rng() - 0.5) * j
      dy += (rng() - 0.5) * j
      dz += (rng() - 0.5) * j
      const len = Math.hypot(dx, dy, dz) || 1
      dirs[i * 3] = dx / len
      dirs[i * 3 + 1] = dy / len
      dirs[i * 3 + 2] = dz / len

      radii[i] = radius * (1.035 + rng() * 0.10)
      scales[i] = radius * (0.013 + rng() * 0.017)
      phases[i] = rng() * Math.PI * 2
      tints[i] = rng()
    }

    const cellGeo = new THREE.SphereGeometry(1, quality === 'mobile' ? 10 : 14, quality === 'mobile' ? 8 : 12)
    cellGeo.setAttribute('aDir', new THREE.InstancedBufferAttribute(dirs, 3))
    cellGeo.setAttribute('aRadius', new THREE.InstancedBufferAttribute(radii, 1))
    cellGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1))
    cellGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1))
    cellGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 1))

    this.coronaMaterial = new THREE.ShaderMaterial({
      vertexShader: CORONA_VERT,
      fragmentShader: CORONA_FRAG,
      uniforms: this.uniforms,
      transparent: false,
      depthWrite: true,
    })

    this.corona = new THREE.InstancedMesh(cellGeo, this.coronaMaterial, cellCount)
    this.corona.frustumCulled = false
    const dummy = new THREE.Object3D()
    for (let i = 0; i < cellCount; i++) {
      dummy.position.set(0, 0, 0)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.setScalar(1)
      dummy.updateMatrix()
      this.corona.setMatrixAt(i, dummy.matrix)
    }
    this.corona.instanceMatrix.needsUpdate = true
    this.group.add(this.corona)
  }

  setContact(dir) {
    this.uniforms.uContactDir.value.copy(dir).normalize()
  }

  update(time) {
    this.uniforms.uTime.value = time
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
  }
}
