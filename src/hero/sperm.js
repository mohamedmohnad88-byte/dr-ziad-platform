import * as THREE from 'three'
import { createNoise3, createCurl, createRng } from './noise.js'

const FORWARD = new THREE.Vector3(0, 0, 1)
const UP = new THREE.Vector3(0, 1, 0)

const HEAD_LEN = 0.078
const NECK_END = -0.108
const MID_END = -0.212
const TAIL_END = -1.02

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
  const head = new THREE.SphereGeometry(1, 20, 14)
  {
    const p = head.attributes.position
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i)
      let y = p.getY(i)
      let z = p.getZ(i)
      x *= 0.030
      y *= 0.056
      z *= HEAD_LEN
      // the acrosome half is narrower and slightly pointed
      if (z > 0) {
        const k = z / HEAD_LEN
        const taper = 1 - 0.42 * k * k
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
  const neck = new THREE.CylinderGeometry(0.0075, 0.0105, 0.04, 8, 1)
  const neckM = new THREE.Matrix4()
    .makeTranslation(0, 0, -HEAD_LEN - 0.02)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  pushGeometry(neck, neckM, 0.35)

  // ── Midpiece: mitochondrial sheath, slightly barrel shaped ─────────────
  const mid = new THREE.CylinderGeometry(0.0125, 0.0085, 0.1, 10, 1)
  {
    const p = mid.attributes.position
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i)
      // bulge the middle of the sheath a touch
      const k = Math.cos((z / 0.1) * Math.PI) * 0.0011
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
      const r = 0.0055 * Math.pow(1 - t, 0.42) + 0.0009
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

uniform float uTime;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vPart;
varying float vTailT;
varying float vFade;
varying float vTint;
varying float vLocalZ;
varying float vCrest;

void main() {
  float t = aTailT;
  float beat = uTime * aSpeed;

  // travelling wave down the flagellum, amplitude growing toward the tip
  float k = 6.6;
  float w1 = sin(t * k - beat * 3.05 + aPhase);
  float w2 = sin(t * k * 1.87 - beat * 4.12 + aPhase * 1.7 + 1.2);
  float env = smoothstep(0.0, 0.085, t);
  float amp = aAmp * (0.05 + 0.95 * t * t);
  float dx = (w1 + 0.33 * w2) * amp * env;
  float dz = cos(t * k * 0.82 - beat * 2.35 + aPhase * 0.9) * amp * 0.26 * env;

  vec3 p = position;
  p.x += dx;
  p.z += dz;

  // the head yaws against the beat: small, but it is what makes it read alive
  float yaw = -0.16 * sin(-beat * 3.05 + aPhase) * (1.0 - smoothstep(0.0, 0.4, t));
  float cy = cos(yaw);
  float sy = sin(yaw);
  vec3 hp = vec3(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
  p = hp;

  vec3 n = vec3(normal.x * cy - normal.z * sy, normal.y, normal.x * sy + normal.z * cy);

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
  vCrest = (w1 + 0.33 * w2);

  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAG = /* glsl */ `
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform vec3 uKeyColor;
uniform vec3 uRimColor;
uniform vec3 uFillColor;
uniform vec3 uDeepColor;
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

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.4);

  float key = clamp(dot(N, uKeyDir) * 0.5 + 0.5, 0.0, 1.0);
  key = pow(key, 1.7);
  float rim = clamp(dot(N, uRimDir) * 0.5 + 0.5, 0.0, 1.0);
  rim = pow(rim, 2.2);

  // luminous translucent cell: bright body, hot fresnel edge, warm spill
  // from the oocyte behind it
  float keyB = 0.55 + 1.0 * key;
  vec3 bodyCol = mix(vec3(0.14, 0.18, 0.36), vec3(0.72, 0.84, 1.0), fres);
  vec3 col = bodyCol * keyB;
  col += uRimColor * fres * 1.9;
  col += uKeyColor * pow(key, 4.0) * 0.45;

  // light spilling out of the oocyte, so the swarm sits inside the scene
  vec3 toEgg = uEggPos - vWorld;
  float eggDist = length(toEgg);
  float eggAtten = 1.0 / (1.0 + eggDist * eggDist * 0.05);
  float eggLambert = clamp(dot(N, normalize(toEgg)) * 0.5 + 0.5, 0.0, 1.0);
  col += uEggColor * eggLambert * eggAtten * 0.55;

  // head: dense nucleus inside, hot rim outside. Without this it reads as a
  // balloon rather than a cell.
  float headness = 1.0 - smoothstep(0.12, 0.3, vPart);
  col = mix(col, col * 0.9 + uRimColor * fres * 2.6 + uKeyColor * 0.35, headness * 0.85);

  // acrosome sheen on the front of the head
  float acro = smoothstep(0.1, 0.95, vLocalZ / 0.089) * headness;
  col += uKeyColor * acro * 0.55;

  // flagellum: brighter core with a thin-film shimmer along the crest
  float core = smoothstep(0.45, 1.0, vPart) * pow(1.0 - abs(vCrest), 2.5);
  col += vec3(0.40, 0.58, 0.85) * core * 0.9;
  col += vec3(0.18, 0.28, 0.45) * smoothstep(0.5, 1.0, vPart) * 0.55;

  float alpha = mix(0.96, 0.72, smoothstep(0.3, 1.0, vPart));
  alpha *= vFade * uOpacity;

  float depth = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-uFogDensity * depth);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.85));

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

    const geometry = buildSpermGeometry(quality === 'mobile' ? 64 : 110, quality === 'mobile' ? 8 : 12)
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

    this.agents = []
    for (let i = 0; i < n; i++) {
      phase[i] = rng() * Math.PI * 2
      speed[i] = 0.85 + rng() * 0.55
      amp[i] = 0.2 + rng() * 0.14
      fade[i] = 1
      tint[i] = 0.25 + rng() * 0.75

      const agent = {
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        speed: 0.75 + rng() * 0.9,
        scale: 0.38 + rng() * 0.4,
        swirl: (rng() - 0.5) * 1.5,
        curiosity: rng(),
        wanderSeed: rng() * 100,
        quat: new THREE.Quaternion(),
      }
      this.spawn(agent, rng, true)
      this.agents.push(agent)
    }

    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1))
    geometry.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speed, 1))
    geometry.setAttribute('aAmp', new THREE.InstancedBufferAttribute(amp, 1))
    geometry.setAttribute('aFade', new THREE.InstancedBufferAttribute(fade, 1))
    geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 1))
    this.fadeAttr = geometry.getAttribute('aFade')

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: true,
      depthTest: true,
      uniforms: {
        uTime: { value: 0 },
        uKeyDir: { value: new THREE.Vector3(0.45, 0.7, 0.55).normalize() },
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
        const dist = toEgg.length()
        toEgg.normalize()

        // pull toward the oocyte, strongest in the mid field
        const pull = 0.85 * THREE.MathUtils.smoothstep(6.5 - dist, 0.0, 5.0)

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
        if (dist < this.eggRadius * 1.22 || a.pos.length() > 26 || a.life > 26) {
          this.spawn(a)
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
    c.t = Math.min(1, c.t + dt / c.duration)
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
