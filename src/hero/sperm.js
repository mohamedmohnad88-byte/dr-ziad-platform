import * as THREE from 'three'
import { createNoise3, createCurl, createRng } from './noise.js'

const FORWARD = new THREE.Vector3(0, 0, 1)
const UP = new THREE.Vector3(0, 1, 0)

const HEAD_LEN = 0.112
const NECK_END = -0.118
const MID_END = -0.222
const TAIL_END = -0.66

/**
 * Builds one sperm cell in local space: head at the origin pointing +Z,
 * midpiece and flagellum trailing down -Z. The flagellum is a straight tube in
 * rest pose; the beat is a travelling wave applied in the vertex shader, so the
 * geometry is shared by every instance.
 */
function buildSpermGeometry(tailSegments = 68, tailRadial = 6) {
  const positions = []
  const normals = []
  const tailT = []
  const part = []
  const rim = []

  const pushGeometry = (geo, matrix, partId) => {
    const g = geo.index ? geo.toNonIndexed() : geo
    if (matrix) g.applyMatrix4(matrix)
    const p = g.attributes.position.array
    const n = g.attributes.normal.array
    for (let i = 0; i < p.length; i += 3) {
      positions.push(p[i], p[i + 1], p[i + 2])
      normals.push(n[i], n[i + 1], n[i + 2])
      tailT.push(0)
      part.push(partId)
      rim.push(0)
    }
    g.dispose()
    geo.dispose()
  }

  // ── Head: flattened ellipsoid, tapered toward the acrosome ──────────────
  const head = new THREE.SphereGeometry(1, 16, 11)
  {
    const p = head.attributes.position
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i)
      let y = p.getY(i)
      let z = p.getZ(i)
      x *= 0.058
      y *= 0.094
      z *= HEAD_LEN
      // the acrosome half is narrower and slightly pointed
      if (z > 0) {
        const k = z / HEAD_LEN
        const taper = 1 - 0.46 * k * k
        x *= taper
        y *= taper
        z += 0.007 * k * k
      }
      // ventral flattening of the nucleus
      if (y < 0) y *= 0.78
      p.setXYZ(i, x, y, z)
    }
    head.computeVertexNormals()
  }
  pushGeometry(head, null, 0)

  // ── Neck (connecting piece) ────────────────────────────────────────────
  const neck = new THREE.CylinderGeometry(0.0095, 0.013, 0.045, 8, 1)
  const neckM = new THREE.Matrix4()
    .makeTranslation(0, 0, -HEAD_LEN - 0.02)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  pushGeometry(neck, neckM, 0.35)

  // ── Midpiece: mitochondrial sheath, slightly barrel shaped ─────────────
  const mid = new THREE.CylinderGeometry(0.015, 0.0105, 0.11, 10, 1)
  {
    const p = mid.attributes.position
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i)
      // bulge the middle of the sheath a touch
      const k = Math.cos((z / 0.11) * Math.PI) * 0.0013
      p.setX(i, p.getX(i) + Math.sign(p.getX(i)) * k)
      p.setY(i, p.getY(i) + Math.sign(p.getY(i)) * k)
    }
    mid.computeVertexNormals()
  }
  const midM = new THREE.Matrix4()
    .makeTranslation(0, 0, (NECK_END + MID_END) / 2)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  pushGeometry(mid, midM, 0.6)

  // ── Flagellum: tapered tube from midpiece to tip ───────────────────────
  {
    const start = MID_END + 0.006
    const length = TAIL_END - start
    const ringCount = tailSegments + 1
    const verts = []
    const norms = []
    for (let i = 0; i < ringCount; i++) {
      const t = i / tailSegments
      const z = start + length * t
      const r = 0.0064 * Math.pow(1 - t, 0.55) + 0.0007
      for (let j = 0; j < tailRadial; j++) {
        const a = (j / tailRadial) * Math.PI * 2 + t * 2.4
        verts.push(Math.cos(a) * r, Math.sin(a) * r, z)
        norms.push(Math.cos(a), Math.sin(a), 0)
      }
    }
    for (let i = 0; i < tailSegments; i++) {
      for (let j = 0; j < tailRadial; j++) {
        const a = i * tailRadial + j
        const b = i * tailRadial + ((j + 1) % tailRadial)
        const c = (i + 1) * tailRadial + j
        const d = (i + 1) * tailRadial + ((j + 1) % tailRadial)
        const tri = [a, b, d, a, d, c]
        for (const idx of tri) {
          positions.push(verts[idx * 3], verts[idx * 3 + 1], verts[idx * 3 + 2])
          normals.push(norms[idx * 3], norms[idx * 3 + 1], norms[idx * 3 + 2])
          tailT.push(i / tailSegments)
          part.push(1)
          rim.push(0)
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('aTailT', new THREE.Float32BufferAttribute(tailT, 1))
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1))
  return geo
}

const VERT = /* glsl */ `
attribute float aTailT;
attribute float aPart;
attribute float aPhase;
attribute float aSpeed;
attribute float aAmp;
attribute float aFade;
attribute float aTint;
attribute float aBright;

uniform float uTime;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vPart;
varying float vTailT;
varying float vFade;
varying float vTint;
varying float vLocalZ;
varying float vCrest;
varying float vBright;
varying float vSpeed;

const float TAIL_LEN = 0.66;

void main() {
  float t = aTailT;
  float beat = uTime * aSpeed;

  // ── flagellum: a travelling wave with a growing envelope, plus a second
  // harmonic so the whip has an asymmetric, biological S-curve
  float k = 5.4;
  float ph1 = t * k - beat * 3.05 + aPhase;
  float ph2 = t * k * 1.83 - beat * 4.12 + aPhase * 1.7 + 1.2;
  float w1 = sin(ph1);
  float w2 = sin(ph2);

  float env = smoothstep(0.0, 0.075, t);
  float amp = aAmp * (0.04 + 0.96 * t * t);

  float dx = (w1 + 0.34 * w2) * amp * env;
  float dz = cos(t * k * 0.82 - beat * 2.35 + aPhase * 0.9) * amp * 0.22 * env;

  vec3 p = position;
  p.x += dx;
  p.z += dz;

  // ── normals follow the local slope of the wave, otherwise the tube shades
  // as a stack of rings
  float dw1 = k * cos(ph1);
  float dw2 = k * 1.83 * cos(ph2);
  float damp = aAmp * 1.92 * t;
  float slope = (dw1 + 0.34 * dw2) * amp * env + (w1 + 0.34 * w2) * damp * env;
  float theta = atan(slope / TAIL_LEN);
  float ct = cos(theta);
  float st = sin(theta);

  vec3 n = vec3(normal.x * ct - normal.z * st, normal.y, normal.x * st + normal.z * ct);

  // ── the head yaws against the beat: small, but it is what makes it read alive
  float yaw = -0.2 * sin(-beat * 3.05 + aPhase) * (1.0 - smoothstep(0.0, 0.35, t));
  float cy = cos(yaw);
  float sy = sin(yaw);
  p = vec3(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
  n = vec3(n.x * cy - n.z * sy, n.y, n.x * sy + n.z * cy);

  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix;
  #else
    mat4 im = mat4(1.0);
  #endif

  vec4 world = modelMatrix * im * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(im) * n);
  vPart = aPart;
  vTailT = t;
  vFade = aFade;
  vTint = aTint;
  vLocalZ = position.z;
  vCrest = w1 + 0.34 * w2;
  vSpeed = cos(ph1);
  vBright = aBright;

  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAG = /* glsl */ `
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform vec3 uKeyColor;
uniform vec3 uRimColor;
uniform vec3 uFillColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uOpacity;
uniform vec3 uEggPos;
uniform vec3 uEggColor;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vPart;
varying float vTailT;
varying float vFade;
varying float vTint;
varying float vLocalZ;
varying float vCrest;
varying float vBright;
varying float vSpeed;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.2);

  float key = pow(clamp(dot(N, uKeyDir) * 0.5 + 0.5, 0.0, 1.0), 1.5);
  float rim = pow(clamp(dot(N, uRimDir) * 0.5 + 0.5, 0.0, 1.0), 2.2);

  vec3 H = normalize(uKeyDir + V);
  float spec = pow(max(dot(N, H), 0.0), 64.0);

  // light spilling out of the oocyte, so the swarm sits inside the scene
  vec3 toEgg = uEggPos - vWorld;
  float eggDist = length(toEgg);
  float eggAtten = 1.0 / (1.0 + eggDist * eggDist * 0.05);
  float eggLambert = clamp(dot(N, normalize(toEgg)) * 0.5 + 0.5, 0.0, 1.0);

  float headness = 1.0 - smoothstep(0.1, 0.26, vPart);
  float tailness = smoothstep(0.26, 0.5, vPart);

  // ── head: dark nucleus behind, bright acrosome cap in front, with the
  // equatorial segment reading as a bright band between them
  float z01 = clamp(vLocalZ / 0.078, -1.0, 1.0);
  // the nucleus stays dark and the acrosome is only the front cap, so the head
  // reads as a drawn shape with an interior instead of a lit blob
  float acro = smoothstep(0.40, 0.82, z01);
  vec3 headCol = mix(vec3(0.115, 0.062, 0.038), vec3(0.97, 0.89, 0.74), acro);
  headCol *= 0.24 + 1.70 * key;
  // backlit: the light of the oocyte comes through the head, so the cell reads
  // as tissue you can see into, not a dark silhouette
  headCol += uEggColor * eggLambert * eggAtten * 0.95;
  headCol += uRimColor * pow(fres, 2.6) * 0.90;
  headCol += uKeyColor * spec * 0.90;
  headCol += vec3(1.0, 0.88, 0.70) * exp(-pow((z01 - 0.30) * 26.0, 2.0)) * 0.26;

  // ── midpiece: a dimmer, warmer band, still catching the egg's light
  vec3 midCol = mix(vec3(0.10, 0.072, 0.052), vec3(0.70, 0.58, 0.44), key);
  midCol += uRimColor * fres * 0.75 + uKeyColor * spec * 0.6;
  midCol += uEggColor * eggLambert * eggAtten * 0.8;

  // ── flagellum: a warm filament that catches the light, with the crest
  // glinting and the fast part of the stroke thinning out like a smear
  vec3 tailCol = mix(vec3(0.22, 0.17, 0.12), vec3(0.88, 0.80, 0.66), fres);
  tailCol *= 0.40 + 1.50 * key;
  tailCol += uRimColor * pow(fres, 1.6) * 0.55;
  tailCol += vec3(1.0, 0.90, 0.74) * pow(1.0 - abs(vCrest), 3.0) * 0.42;
  tailCol += uEggColor * eggLambert * eggAtten * 0.95;

  vec3 col = (headCol * headness + midCol * (1.0 - headness - tailness) + tailCol * tailness) * vBright;

  float alpha = mix(0.96, 0.74, tailness);
  // the fastest part of the stroke reads as a smear rather than a wire
  alpha *= mix(1.0, 0.66, abs(vSpeed) * tailness);
  alpha *= vFade * uOpacity * clamp(vBright * 1.2, 0.0, 1.0);

  float depth = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-uFogDensity * depth);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.8));

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export class SpermField {
  constructor({ count = 80, eggCenter, eggRadius = 1, quality = 'desktop', rngSeed = 7 } = {}) {
    this.count = count
    this.eggCenter = eggCenter.clone()
    this.eggRadius = eggRadius
    this.quality = quality

    const rng = createRng(rngSeed)
    const noise = createNoise3(911)
    this.curl = createCurl(noise)

    const geometry = buildSpermGeometry(quality === 'mobile' ? 54 : 76, quality === 'mobile' ? 7 : 9)
    const n = count

    this.dummy = new THREE.Object3D()
    this.tmpCurl = new THREE.Vector3()
    this.tmpDir = new THREE.Vector3()
    this.tmpTangent = new THREE.Vector3()
    this.tmpQuat = new THREE.Quaternion()
    this.tmpScale = new THREE.Vector3()

    const phase = new Float32Array(n)
    const speed = new Float32Array(n)
    const amp = new Float32Array(n)
    const fade = new Float32Array(n)
    const tint = new Float32Array(n)
    const bright = new Float32Array(n)

    // three depth layers: a texture swarm, a few hero cells the eye can read,
    // and near-camera cells that live as bokeh
    this.heroCount = Math.min(5, Math.max(3, Math.round(n * 0.03)))
    this.bokehCount = quality === 'mobile' ? 1 : 3

    this.agents = []
    for (let i = 0; i < n; i++) {
      const isHero = i < this.heroCount
      const isBokeh = i >= this.heroCount && i < this.heroCount + this.bokehCount

      phase[i] = rng() * Math.PI * 2
      speed[i] = isHero ? 0.6 + rng() * 0.2 : isBokeh ? 0.35 : 0.85 + rng() * 0.55
      amp[i] = isHero ? 0.17 + rng() * 0.06 : 0.2 + rng() * 0.14
      fade[i] = 1
      tint[i] = 0.25 + rng() * 0.75
      bright[i] = i === 0 ? 1.45 : isHero ? 1.15 : isBokeh ? 0.45 : 0.5

      const agent = {
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        speed: isHero ? 0.85 + rng() * 0.2 : isBokeh ? 0.12 : 0.75 + rng() * 0.9,
        scale: isHero ? 0.5 + rng() * 0.16 : isBokeh ? 1.2 + rng() * 0.5 : 0.11 + rng() * 0.14,
        swirl: (rng() - 0.5) * (isHero ? 0.5 : 1.5),
        curiosity: isHero ? 0.15 : rng(),
        wanderSeed: rng() * 100,
        layer: isHero ? 'hero' : isBokeh ? 'bokeh' : 'swarm',
        quat: new THREE.Quaternion(),
      }
      if (isBokeh) this.seedBokeh(agent, rng)
      else if (isHero) this.seedHero(agent, rng, i)
      else this.spawn(agent, rng, true)
      this.agents.push(agent)
    }

    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1))
    geometry.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speed, 1))
    geometry.setAttribute('aAmp', new THREE.InstancedBufferAttribute(amp, 1))
    geometry.setAttribute('aFade', new THREE.InstancedBufferAttribute(fade, 1))
    geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 1))
    geometry.setAttribute('aBright', new THREE.InstancedBufferAttribute(bright, 1))
    this.fadeAttr = geometry.getAttribute('aFade')

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: true,
      depthTest: true,
      uniforms: {
        uTime: { value: 0 },
        uKeyDir: { value: new THREE.Vector3(0.78, 0.52, 0.35).normalize() },
        uRimDir: { value: new THREE.Vector3(-0.6, 0.35, -0.7).normalize() },
        uKeyColor: { value: new THREE.Color(0xffe6c8) },
        uRimColor: { value: new THREE.Color(0xa8e8ff) },
        uFillColor: { value: new THREE.Color(0xb98cff) },
        uDeepColor: { value: new THREE.Color(0x1c1830) },
        uFogColor: { value: new THREE.Color(0x05060f) },
        uFogDensity: { value: 0.042 },
        uOpacity: { value: 1 },
        uEggPos: { value: eggCenter.clone() },
        uEggColor: { value: new THREE.Color(0xff9d63) },
      },
    })

    this.mesh = new THREE.InstancedMesh(geometry, this.material, n)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    this.rng = rng
    this.time = 0
    this.chosen = {
      active: false,
      t: 0,
      duration: 2.6,
      from: new THREE.Vector3(),
      mid: new THREE.Vector3(),
      to: new THREE.Vector3(),
      contactDir: new THREE.Vector3(0, 0, 1),
      fade: 1,
    }
  }

  spawn(agent, rng = this.rng, initial = false) {
    // a converging stream: cells enter from the camera-right sector and curve
    // in toward the oocyte instead of filling the whole volume evenly
    const sector = (rng() - 0.5) * 2.05
    const dist = this.eggRadius * (2.8 + rng() * 6.2)
    const x = this.eggCenter.x + Math.cos(sector) * dist + 0.5
    const y = this.eggCenter.y + (rng() - 0.5) * 6.2
    const z = this.eggCenter.z + Math.sin(sector) * dist * 0.8 + 0.9

    agent.pos.set(x, y, Math.min(z, 1.9))
    agent.life = 0
    // aim broadly at the egg so the flow converges instead of scattering
    this.tmpDir.copy(this.eggCenter).sub(agent.pos).normalize()
    agent.vel.copy(this.tmpDir).multiplyScalar(agent.speed)
    return agent
  }

  /** Hero cells: staged in the corridor the viewer can actually see. */
  seedHero(agent, rng, index) {
    const lanes = [
      [1.35, 0.55, 1.15],
      [2.6, 2.1, 0.2],
      [1.9, -1.5, 0.9],
      [3.1, 0.2, -0.4],
      [0.9, 1.7, 1.6],
    ]
    const lane = lanes[index % lanes.length]
    agent.pos.set(lane[0] + (rng() - 0.5) * 0.5, lane[1] + (rng() - 0.5) * 0.4, lane[2])

    // the subject: index 0 is the cell the viewer is meant to identify, so it
    // holds station in the open gap in front of the cell and never wanders off.
    // its escorts trail on the same path, smaller, so the hero reads as the
    // front of a small group rather than a lone sprite.
    if (index === 0) {
      agent.stage = new THREE.Vector3(-0.72, -0.02, 0.66)
      agent.scale = 1.55
      agent.speed = 0.34
      agent.pos.set(-0.20, -0.10, 0.70)
    } else if (index === 1) {
      agent.stage = new THREE.Vector3(-0.06, -0.24, 0.78)
      agent.scale = 0.82
      agent.speed = 0.30
      agent.pos.set(0.42, -0.36, 0.84)
    } else if (index === 2) {
      agent.stage = new THREE.Vector3(0.30, 0.40, 0.92)
      agent.scale = 0.66
      agent.speed = 0.28
      agent.pos.set(0.80, 0.30, 0.96)
    }

    this.tmpDir.copy(this.eggCenter).sub(agent.pos).normalize()
    agent.vel.copy(this.tmpDir).multiplyScalar(agent.speed)
    agent.life = 0
  }

  /** Near-camera cells: slow, huge and out of focus. */
  seedBokeh(agent, rng) {
    agent.pos.set((rng() - 0.5) * 6.5, (rng() - 0.5) * 4.2, 5.2 + rng() * 1.4)
    agent.vel.set((rng() - 0.5) * 0.12, (rng() - 0.5) * 0.1, -0.02)
    agent.life = 0
  }

  /** A few cells cross between the camera and the subject: real bokeh depth. */
  seedForeground(count) {
    for (let i = 0; i < count && i < this.agents.length; i++) {
      const a = this.agents[i]
      a.pos.set(
        this.eggCenter.x + 1.2 + this.rng() * 4.6,
        this.eggCenter.y + (this.rng() - 0.5) * 3.4,
        2.2 + this.rng() * 2.4,
      )
      a.scale = 0.55 + this.rng() * 0.35
      this.tmpDir.copy(this.eggCenter).sub(a.pos).normalize()
      a.vel.copy(this.tmpDir).multiplyScalar(a.speed * 0.55)
    }
  }

  /** One scripted cell that reaches the membrane during the fertilisation beat. */
  startFertilisation(contactPoint, contactDir, duration = 2.9) {
    const c = this.chosen
    c.active = true
    c.t = 0
    c.duration = duration
    c.fade = 1
    c.to.copy(contactPoint)
    c.contactDir.copy(contactDir).normalize()
    // start outside the frame on the right, slightly above
    c.from
      .copy(contactPoint)
      .addScaledVector(c.contactDir, 7.4)
      .add(new THREE.Vector3(1.9, 1.35, 0.6))
    c.mid
      .copy(c.from)
      .lerp(contactPoint, 0.55)
      .add(new THREE.Vector3(-1.4, -0.9, 1.1))
    const a = this.agents[0]
    a.scale = 0.95
    a.pos.copy(c.from)
  }

  /** clears the swarm without touching the committed cell (index 0) */
  setSwarmFade(f) {
    if (this.swarmFade === f) return
    this.swarmFade = f
    const arr = this.fadeAttr.array
    for (let i = 1; i < this.count; i++) arr[i] = f
    this.fadeAttr.needsUpdate = true
  }

  stopFertilisation() {
    this.chosen.active = false
    this.chosen.fade = 1
    this.fadeAttr.array[0] = 1
    this.fadeAttr.needsUpdate = true
  }

  update(dt, time, { reduce = false } = {}) {
    this.time = time
    this.material.uniforms.uTime.value = time

    const dummy = this.dummy
    const curl = this.tmpCurl
    const dir = this.tmpDir
    const tangent = this.tmpTangent

    for (let i = 0; i < this.count; i++) {
      const a = this.agents[i]

      if (i === 0 && this.chosen.active) {
        this.updateChosen(dt)
      } else if (a.layer === 'bokeh') {
        a.pos.addScaledVector(a.vel, dt)
        a.pos.y += Math.sin(time * 0.3 + a.wanderSeed) * dt * 0.05
        if (a.pos.x > 4.5 || a.pos.x < -4.5 || a.pos.z < 3.4) this.seedBokeh(a, this.rng)
      } else {
        const t = time * 0.055
        curl.copy(
          this.curl(
            a.pos.x * 0.24 + t,
            a.pos.y * 0.24 + a.wanderSeed * 0.01,
            a.pos.z * 0.24 - t * 0.7,
            curl,
          ),
        )

        const toEgg = tangent.copy(this.eggCenter).sub(a.pos)
        const eggDist = toEgg.length()

        if (a.stage) {
          toEgg.set(
            a.stage.x + Math.sin(time * 0.23 + a.wanderSeed) * 0.42,
            a.stage.y + Math.cos(time * 0.19 + a.wanderSeed) * 0.26,
            a.stage.z + Math.sin(time * 0.11 + a.wanderSeed) * 0.16,
          ).sub(a.pos)
        }
        const dist = toEgg.length()
        toEgg.normalize()

        // pull toward the oocyte, strongest in the mid field. staged cells are
        // already where they belong, so they get no extra pull inward.
        const pull = a.stage ? 1.9 : 0.85 * THREE.MathUtils.smoothstep(6.5 - dist, 0.0, 5.0)

        dir.copy(curl).multiplyScalar(1.0).addScaledVector(toEgg, pull)

        // tangential swirl keeps paths from beelining
        tangent.crossVectors(toEgg, UP).normalize()
        dir.addScaledVector(tangent, a.swirl * 0.35)

        // slow wander for the cells that are not committed
        dir.x += Math.sin(time * 0.31 + a.wanderSeed) * 0.14 * a.curiosity
        dir.y += Math.cos(time * 0.27 + a.wanderSeed * 1.3) * 0.12 * a.curiosity
        dir.normalize()

        if (a.pos.z > 2.0) a.pos.z = 2.0
        const damp = 1 - Math.exp(-dt * 1.9)
        a.vel.lerp(dir.multiplyScalar(a.speed), damp)
        a.pos.addScaledVector(a.vel, dt)
        a.life += dt

        // absorbed by the membrane, or drifted out of the volume: respawn
        if (eggDist < this.eggRadius * 1.22 || a.pos.length() > 26 || a.life > 26) {
          if (a.layer === 'hero') {
            a.life = 0
            this.seedHero(a, this.rng, this.agents.indexOf(a))
          } else {
            this.spawn(a)
          }
        }
      }

      // orientation: +Z along travel, with a little roll from the beat
      const v = a.vel
      if (v.lengthSq() > 1e-6) {
        dir.copy(v).normalize()
        if (dir.z < -0.999) dir.z = -0.999
        a.quat.setFromUnitVectors(FORWARD, dir)
        this.tmpQuat.setFromAxisAngle(FORWARD, Math.sin(time * 1.1 + a.wanderSeed) * 0.5)
        a.quat.multiply(this.tmpQuat)
      }

      dummy.position.copy(a.pos)
      dummy.quaternion.copy(a.quat)
      dummy.scale.setScalar(a.scale)
      dummy.updateMatrix()
      this.mesh.setMatrixAt(i, dummy.matrix)
    }

    if (this.chosen.active) {
      const c = this.chosen
      // fade the chosen cell as it merges into the membrane
      const fade = c.t < 0.92 ? 1 : Math.max(0, 1 - (c.t - 0.92) / 0.08)
      this.fadeAttr.array[0] = fade
      this.fadeAttr.needsUpdate = true
    }

    this.mesh.instanceMatrix.needsUpdate = true
  }

  updateChosen(dt) {
    const c = this.chosen
    // scroll-driven beats pin t directly; the ambient cycle lets it run
    c.t = c.hold != null ? c.hold : Math.min(1, c.t + dt / c.duration)
    const a = this.agents[0]

    const t = c.t
    // ease in, then commit: accelerate into the membrane
    const e = t * t * (3 - 2 * t) * 0.55 + t * 0.45
    const p0 = c.from
    const p1 = c.mid
    const p2 = c.to
    const it = 1 - e
    a.pos.set(
      it * it * p0.x + 2 * it * e * p1.x + e * e * p2.x,
      it * it * p0.y + 2 * it * e * p1.y + e * e * p2.y,
      it * it * p0.z + 2 * it * e * p1.z + e * e * p2.z,
    )

    // derivative for orientation
    this.tmpDir.set(
      2 * it * (p1.x - p0.x) + 2 * e * (p2.x - p1.x),
      2 * it * (p1.y - p0.y) + 2 * e * (p2.y - p1.y),
      2 * it * (p1.z - p0.z) + 2 * e * (p2.z - p1.z),
    )
    if (this.tmpDir.lengthSq() > 1e-8) {
      a.vel.copy(this.tmpDir).normalize().multiplyScalar(1.6)
    }
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
