import * as THREE from 'three'
import { SpermField } from './sperm.js'
import { Oocyte } from './oocyte.js'
import { createAmbientMotes, createFertilisationBurst } from './motes.js'
import { createPostPipeline } from './postfx.js'
import { createAtmosphere } from './atmosphere.js'

/* ── Scene constants ──────────────────────────────────────────────────── */

const EGG_RADIUS = 0.82
const EGG_CENTER = new THREE.Vector3(-1.12, 0.02, -0.35)

const CAMERA_BASE = new THREE.Vector3(0, 0, 8.2)
const LOOK_TARGET = new THREE.Vector3(-0.45, -0.08, 0)

const CONTACT_DIR = new THREE.Vector3(0.97, 0.12, 0.2).normalize()
const CONTACT_POINT = EGG_CENTER.clone().addScaledVector(CONTACT_DIR, EGG_RADIUS)

/* ── Fertilisation timeline (seconds within one loop) ─────────────────── */

const TIMELINE = {
  approachEnd: 11.5,
  travel: 2.7,
  contactAt: 11.5 + 2.7,
  ripple: 1.9,
  settleEnd: 25.0,
}
const CYCLE = TIMELINE.settleEnd

const BACKDROP_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const BACKDROP_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uWarm;
uniform vec3 uCool;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec2 uv = vUv;
  vec2 c = (uv - vec2(0.28, 0.42)) * vec2(1.45, 1.0);
  float r = length(c);

  // deep medium, warmer toward the oocyte, colder at the edges
  vec3 col = mix(uWarm, uCool, smoothstep(0.05, 0.95, r));

  // suspended haze so the background is never a flat gradient
  float n = noise(uv * vec2(6.0, 4.0) + vec2(uTime * 0.012, uTime * 0.007));
  n += 0.5 * noise(uv * vec2(13.0, 9.0) - vec2(uTime * 0.02, 0.0));
  col += (n - 0.75) * 0.022;

  // soft light bloom low-left, where the cell sits
  float glow = smoothstep(0.85, 0.0, length((uv - vec2(0.22, 0.35)) * vec2(1.0, 1.15)));
  col += vec3(0.13, 0.045, 0.07) * glow * 0.5;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

function createBackdrop() {
  const geo = new THREE.PlaneGeometry(220, 130)
  const mat = new THREE.ShaderMaterial({
    vertexShader: BACKDROP_VERT,
    fragmentShader: BACKDROP_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uWarm: { value: new THREE.Color(0x140a1c) },
      uCool: { value: new THREE.Color(0x020309) },
    },
    depthWrite: false,
    depthTest: false,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(0, 0, -34)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return mesh
}

const TIERS = {
  high: { sperm: 240, corona: 460, motes: 620, dpr: 1.75, dof: true, tailSeg: 110, radial: 12 },
  mid: { sperm: 170, corona: 320, motes: 440, dpr: 1.5, dof: true, tailSeg: 84, radial: 10 },
  low: { sperm: 80, corona: 180, motes: 240, dpr: 1.25, dof: false, tailSeg: 60, radial: 8 },
}

function detectTier() {
  const smallScreen =
    window.matchMedia('(max-width: 860px)').matches ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 1100)
  const mem = navigator.deviceMemory || 8
  const cores = navigator.hardwareConcurrency || 4
  if (smallScreen) return mem <= 3 || cores <= 4 ? 'low' : 'mid'
  if (mem >= 8 && cores >= 8) return 'high'
  return 'mid'
}

function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return !!(window.WebGL2RenderingContext && canvas.getContext('webgl2'))
  } catch {
    return false
  }
}

/**
 * Builds the hero scene. Returns a controller, or null when WebGL is missing so
 * the caller can fall back to the static poster.
 */
export function createHeroScene(container) {
  if (!container) return null
  if (!supportsWebGL()) return null

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const isMobile =
    window.matchMedia('(max-width: 860px)').matches ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 1100)

  const tier = new URLSearchParams(window.location.search).get('tier') || detectTier()
  const cfg = TIERS[tier] || TIERS.mid
  const quality = isMobile ? 'mobile' : 'desktop'
  let dprScale = 1
  const basePixelRatio = Math.min(window.devicePixelRatio || 1, cfg.dpr)
  let pixelRatio = basePixelRatio

  /* ── renderer ─────────────────────────────────────────────────────── */
  const captureMode = new URLSearchParams(window.location.search).get('capture') === '1'
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    preserveDrawingBuffer: captureMode,
  })
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.setClearColor(0x04050c, 1)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.domElement.setAttribute('aria-hidden', 'true')
  container.appendChild(renderer.domElement)

  /* ── scene / camera ───────────────────────────────────────────────── */
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.1, 160)
  camera.position.copy(CAMERA_BASE).setZ(isMobile ? 11.6 : 7.6)
  camera.lookAt(LOOK_TARGET.x, isMobile ? 1.45 : LOOK_TARGET.y, LOOK_TARGET.z)

  const backdrop = createBackdrop()
  scene.add(backdrop)

  /* ── actors ───────────────────────────────────────────────────────── */
  // on the stacked mobile layout the cell has to sit higher, or it hides
  // behind the portrait and the copy
  const mobileOffset = isMobile ? new THREE.Vector3(-0.43, 1.03, -0.65) : new THREE.Vector3()
  const eggCenter = EGG_CENTER.clone().add(mobileOffset)
  const contactPoint = eggCenter.clone().addScaledVector(CONTACT_DIR, EGG_RADIUS)

  const atmosphere = createAtmosphere({ quality })
  scene.add(atmosphere.object)

  const oocyte = new Oocyte({ radius: EGG_RADIUS, quality })
  oocyte.group.position.copy(eggCenter)
  oocyte.setContact(CONTACT_DIR)
  scene.add(oocyte.group)

  const spermCount = cfg.sperm
  const sperm = new SpermField({
    count: spermCount,
    eggCenter,
    eggRadius: EGG_RADIUS,
    quality,
  })
  scene.add(sperm.mesh)

  const motes = createAmbientMotes({ count: cfg.motes, quality })
  scene.add(motes.object)

  const burst = createFertilisationBurst({ count: 700, quality })
  burst.object.position.set(0, 0, 0)
  scene.add(burst.object)

  /* ── post-processing ──────────────────────────────────────────────── */
  const fxMode = new URLSearchParams(window.location.search).get('fx') || 'full'
  const post = createPostPipeline(renderer, scene, camera, {
    quality,
    pixelRatio,
    dof: cfg.dof && fxMode !== 'nodof' && fxMode !== 'none',
    bloom: fxMode !== 'nobloom' && fxMode !== 'none',
  })
  post.setFocus(8.0)

  /* ── input state ──────────────────────────────────────────────────── */
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  let scrollProgress = 0
  let pinRange = 0
  let cycleT = 0
  let prevCycleT = 0
  let burstProgress = 1
  let running = false
  let rafId = 0
  let lastNow = 0
  let elapsed = 0
  let disposed = false

  const stats = { fps: 0, frames: 0, frameTimeMs: 0, drawCalls: 0, triangles: 0 }
  let fpsAccum = 0
  let fpsFrames = 0

  const onPointerMove = (event) => {
    pointer.tx = (event.clientX / window.innerWidth - 0.5) * 2
    pointer.ty = (event.clientY / window.innerHeight - 0.5) * 2
  }
  const onScroll = () => {
    const hero = document.getElementById('hero')
    const h = hero ? hero.offsetHeight : window.innerHeight
    const range = pinRange > 0 ? pinRange : h * 0.9
    scrollProgress = Math.min(1, Math.max(0, window.scrollY / Math.max(1, range)))
  }

  /* ── scroll beat: the exit from the hero is a push-in ─────────────── */
  const PUSH = { start: 0.05, span: 0.55, contactAt: 0.70 }
  const heroCopy = document.querySelector('#hero .section-inner')
  let pushOverride = null
  let pushContactFired = false

  function pushProgress() {
    if (pushOverride != null) return pushOverride
    return THREE.MathUtils.clamp((scrollProgress - PUSH.start) / PUSH.span, 0, 1)
  }

  // mobile has no pinned stage and a very narrow horizontal frustum: the
  // contact distance has to be solved from the frustum, or the crown walks out
  // of the left edge. fit the crown to about 95% of the viewport width.
  function mobileFitZ() {
    const vFov = THREE.MathUtils.degToRad(camera.fov)
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect)
    const crownRadius = EGG_RADIUS * 1.30
    return crownRadius / (Math.tan(hFov / 2) * 0.95) + EGG_RADIUS * 0.35
  }

  function applyPush(p) {
    // the dolly stops at the contact: that is the deepest frame, where crown,
    // membrane and fusion read together. past it the camera holds.
    const pDolly = Math.min(p, PUSH.contactAt)
    const e = pDolly * pDolly * (3 - 2 * pDolly)
    const driftX = CAMERA_BASE.x + pointer.x * 0.34 + Math.sin(elapsed * 0.21) * 0.06
    const driftY = CAMERA_BASE.y - pointer.y * 0.2
    // on mobile the aim is between the cell and the fusion point, so the whole
    // crown and the contact stay in frame together
    const aimPoint = isMobile ? eggCenter.clone().lerp(contactPoint, 0.45) : contactPoint
    camera.position.z = THREE.MathUtils.lerp(CAMERA_BASE.z, isMobile ? mobileFitZ() : 2.62, e)
    camera.position.x = THREE.MathUtils.lerp(driftX, aimPoint.x + (isMobile ? 0 : 0.30), e)
    camera.position.y = THREE.MathUtils.lerp(driftY, aimPoint.y + (isMobile ? 0 : 0.12), e)
    // the aim settles earlier than the dolly, so the contact lands dead centre
    const eAim = THREE.MathUtils.smoothstep(Math.min(1, pDolly / 0.58), 0, 1)
    camera.lookAt(
      THREE.MathUtils.lerp(LOOK_TARGET.x + pointer.x * 0.12, aimPoint.x, eAim),
      THREE.MathUtils.lerp(LOOK_TARGET.y - pointer.y * 0.07, aimPoint.y, eAim),
      THREE.MathUtils.lerp(LOOK_TARGET.z, aimPoint.z, eAim),
    )

    // the swarm clears, so the subject is alone on screen for the beat
    sperm.setSwarmFade(1 - THREE.MathUtils.smoothstep(e, 0.02, 0.5))

    // the committed cell makes its run on scroll rather than on the clock
    if (p > 0.02) {
      if (!sperm.chosen.active) sperm.startFertilisation(contactPoint, CONTACT_DIR, TIMELINE.travel)
      sperm.chosen.hold = THREE.MathUtils.clamp((p - 0.10) / 0.55, 0, 1)
      if (p >= PUSH.contactAt && !pushContactFired) {
        timeline.contact()
        pushContactFired = true
      } else if (p < PUSH.contactAt - 0.06) {
        pushContactFired = false
      }
    } else if (sperm.chosen.active) {
      sperm.stopFertilisation()
      sperm.chosen.hold = null
      pushContactFired = false
    }

    // the copy clears as the camera commits, so the beat plays on its own
    if (heroCopy) heroCopy.style.opacity = String(1 - THREE.MathUtils.smoothstep(p, 0.05, 0.42))
    // and the layer fades out at the end, handing the page to the next section
    container.style.opacity = String(1 - THREE.MathUtils.smoothstep(p, 0.86, 1) * 0.96)
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()

  /* ── fertilisation state, derived from cycle time ─────────────────── */
  const timeline = {
    contact(force = false) {
      burst.trigger(contactPoint)
      atmosphere.triggerShockwave(contactPoint, camera.position.clone().sub(contactPoint).normalize(), EGG_RADIUS * 1.15)
      burstProgress = 0
      if (force) burstProgress = 0
    },
  }

  function applyCycle(t, prev) {
    const { approachEnd, contactAt, ripple } = TIMELINE

    // the committed cell starts its run
    if (t >= approachEnd && t < contactAt) {
      if (!sperm.chosen.active) sperm.startFertilisation(contactPoint, CONTACT_DIR, TIMELINE.travel)
      sperm.chosen.t = THREE.MathUtils.clamp((t - approachEnd) / TIMELINE.travel, 0, 1)
    } else if (t < approachEnd && prev >= approachEnd) {
      sperm.stopFertilisation()
    } else if (t >= contactAt && sperm.chosen.active && t > contactAt + 0.6) {
      sperm.stopFertilisation()
    }

    // contact fired
    const crossed = prev < contactAt && t >= contactAt
    if (crossed) timeline.contact()

    const afterContact = t >= contactAt
    const k = afterContact ? (t - contactAt) / ripple : 0

    oocyte.uniforms.uRipple.value = afterContact ? Math.min(1, k) : 0
    oocyte.uniforms.uFlash.value = afterContact ? Math.exp(-(t - contactAt) * 2.6) : 0
    oocyte.uniforms.uContactGlow.value = afterContact
      ? Math.min(1, (t - contactAt) * 3.2) * Math.exp(-(t - contactAt) * 0.8)
      : 0
    oocyte.uniforms.uSpark.value = afterContact ? Math.exp(-(t - contactAt) * 4.2) : 0
    oocyte.uniforms.uReact.value = afterContact
      ? Math.min(1, (t - contactAt) * 2.4) * Math.exp(-Math.max(0, t - contactAt - 0.4) * 1.1)
      : 0

    if (afterContact) {
      burstProgress = Math.min(1, (t - contactAt) / 2.6)
      burst.update(elapsed, burstProgress, pixelRatio)
      burst.object.position.set(0, 0, 0)
    }
  }

  /* ── adaptive quality: drop resolution first, then depth of field ──── */
  let slowSeconds = 0
  let fastSeconds = 0
  let currentTier = tier

  function adaptQuality() {
    const fps = stats.fps
    if (!fps) return
    if (fps < 45 && dprScale > 0.6) {
      slowSeconds++
      if (slowSeconds >= 2) {
        dprScale = Math.max(0.6, dprScale - 0.15)
        applyPixelRatio()
        slowSeconds = 0
      }
    } else if (fps < 32 && post.bokeh && post.bokeh.enabled) {
      slowSeconds++
      if (slowSeconds >= 2) {
        post.bokeh.enabled = false
        slowSeconds = 0
      }
    } else if (fps > 58) {
      fastSeconds++
      if (fastSeconds >= 6 && dprScale < 1) {
        dprScale = Math.min(1, dprScale + 0.1)
        applyPixelRatio()
        fastSeconds = 0
      }
    } else {
      slowSeconds = 0
      fastSeconds = 0
    }
  }

  function applyPixelRatio() {
    pixelRatio = basePixelRatio * dprScale
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(window.innerWidth, window.innerHeight)
    post.setSize(window.innerWidth, window.innerHeight, pixelRatio)
  }

  /* ── frame loop ───────────────────────────────────────────────────── */
  function frame(now) {
    if (!running || disposed) return
    rafId = requestAnimationFrame(frame)

    const dtRaw = lastNow ? (now - lastNow) / 1000 : 1 / 60
    lastNow = now
    const dt = Math.min(Math.max(dtRaw, 0), 1 / 20)
    elapsed += dt

    // camera: damped parallax + slow drift + scroll dolly
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 2.2)
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 2.2)

    const push = pushProgress()
    if (push > 0.001) {
      applyPush(push)
    } else {
      const drift = Math.sin(elapsed * 0.21) * 0.06
      camera.position.x = CAMERA_BASE.x + pointer.x * 0.34 + drift
      camera.position.y = CAMERA_BASE.y - pointer.y * 0.2 + Math.cos(elapsed * 0.17) * 0.05
      camera.position.z = CAMERA_BASE.z
      camera.lookAt(
        LOOK_TARGET.x + pointer.x * 0.12,
        LOOK_TARGET.y - pointer.y * 0.07,
        LOOK_TARGET.z,
      )
      sperm.setSwarmFade(1)
      if (heroCopy) heroCopy.style.opacity = ''
      container.style.opacity = String(1 - scrollProgress * 0.5)

      // scene
      cycleT += dt
      if (cycleT >= CYCLE) cycleT -= CYCLE
      applyCycle(cycleT, prevCycleT)
      prevCycleT = cycleT
    }

    sperm.update(dt, elapsed)
    oocyte.update(elapsed)
    motes.update(elapsed, pixelRatio)
    backdrop.material.uniforms.uTime.value = elapsed
    atmosphere.update(elapsed, dt)

    // focus rides the subject itself, never the egg: the hero cell has to stay
    // drawn while the swarm and the near bokeh go soft
    const heroAgent = sperm.agents && sperm.agents[0]
    const focusTarget = sperm.chosen.active && heroAgent ? heroAgent.pos : eggCenter
    post.setFocus(camera.position.distanceTo(focusTarget))
    if (post.bloom) post.bloom.strength = 0.44 + oocyte.uniforms.uFlash.value * 0.10

    if (fxMode === 'none') renderer.render(scene, camera)
    else post.render(elapsed)

    // frame stats
    stats.frames++
    fpsAccum += dtRaw
    fpsFrames++
    if (fpsAccum >= 0.5) {
      adaptQuality()
      stats.fps = Math.round(fpsFrames / fpsAccum)
      stats.frameTimeMs = (fpsAccum / fpsFrames) * 1000
      stats.drawCalls = renderer.info.render.calls
      stats.triangles = renderer.info.render.triangles
      fpsAccum = 0
      fpsFrames = 0
    }
  }

  function start() {
    if (running || disposed || reducedMotion) return
    running = true
    lastNow = 0
    rafId = requestAnimationFrame(frame)
  }

  function stop() {
    running = false
    if (rafId) cancelAnimationFrame(rafId)
    rafId = 0
  }

  /* ── lifecycle ────────────────────────────────────────────────────── */
  let heroVisible = true
  let pageVisible = !document.hidden

  function sync() {
    if (heroVisible && pageVisible) start()
    else stop()
  }

  const hero = document.getElementById('hero')
  let observer = null
  if (hero && 'IntersectionObserver' in window) {
    observer = new IntersectionObserver(
      (entries) => {
        heroVisible = entries.some((e) => e.isIntersecting)
        sync()
      },
      { rootMargin: '120px' },
    )
    observer.observe(hero)
  }

  /* ── pin the stage for the beat (desktop, motion allowed, scene live) ── */
  const stage = document.querySelector('[data-hero-stage]')
  const pinned = Boolean(stage) && !isMobile && !reducedMotion
  if (pinned) {
    stage.classList.add('is-pinned')
    // the extra viewport is the beat's scroll room, nothing else moves
    PUSH.start = 0.02
    PUSH.span = 0.74
    PUSH.contactAt = 0.70
    pinRange = Math.max(1, stage.offsetHeight - window.innerHeight)
  }
  onScroll()

  const onVisibility = () => {
    pageVisible = !document.hidden
    sync()
  }
  document.addEventListener('visibilitychange', onVisibility)

  let resizeTimer = 0
  const onResize = () => {
    clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => {
      const w = window.innerWidth
      const h = window.innerHeight
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(pixelRatio)
      renderer.setSize(w, h)
      post.setSize(w, h, pixelRatio)
      if (pinned && stage) pinRange = Math.max(1, stage.offsetHeight - window.innerHeight)
    }, 140)
  }
  window.addEventListener('resize', onResize)

  /* ── static frame for reduced motion ──────────────────────────────── */
  if (reducedMotion) {
    cycleT = TIMELINE.contactAt + 0.55
    applyCycle(cycleT, cycleT - 0.1)
    sperm.update(1 / 60, 6.2)
    oocyte.update(6.2)
    motes.update(6.2, pixelRatio)
    post.render(6.2)
  } else if (!captureMode) {
    start()
  }

  /* ── live readout, on demand (?debug=1) ───────────────────────────── */
  let overlay = null
  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    overlay = document.createElement('div')
    overlay.style.cssText =
      'position:fixed;bottom:10px;left:10px;z-index:99;font:12px/1.4 monospace;color:#9fe8ff;' +
      'background:rgba(0,0,0,0.6);padding:6px 9px;border-radius:6px;pointer-events:none;direction:ltr'
    container.appendChild(overlay)
    setInterval(() => {
      overlay.textContent =
        `${stats.fps} fps · ${stats.frameTimeMs.toFixed(1)} ms · ${currentTier} · dpr ${(pixelRatio).toFixed(2)}` +
        ` · dof ${post.bokeh && post.bokeh.enabled ? 'on' : 'off'}`
    }, 400)
  }

  /* ── debug / capture hooks (used by the build verification pass) ──── */
  window.__heroDebug = {
    heroInfo() {
      const a = sperm.agents[0]
      const v = a.pos.clone().project(camera)
      const c = contactPoint.clone().project(camera)
      const e = eggCenter.clone().project(camera)
      return {
        hero: { x: v.x, y: v.y, z: v.z, pos: a.pos.toArray(), scale: a.scale, layer: a.layer },
        contact: { x: c.x, y: c.y },
        egg: { x: e.x, y: e.y },
      }
    },
    get stats() {
      return { ...stats, tier: currentTier, quality, spermCount, pixelRatio: +pixelRatio.toFixed(2) }
    },
    setPhase(phase) {
      const map = {
        approach: 4,
        travel: TIMELINE.approachEnd + 1.4,
        contact: TIMELINE.contactAt + 0.18,
        ripple: TIMELINE.contactAt + 0.9,
        settle: TIMELINE.contactAt + 5.5,
      }
      const target = map[phase] ?? 0
      prevCycleT = target - 0.2
      cycleT = target
      applyCycle(cycleT, prevCycleT)
      if (phase === 'contact' || phase === 'ripple') timeline.contact()
    },
    step(dt = 1 / 30) {
      elapsed += dt
      cycleT += dt
      if (cycleT >= CYCLE) cycleT -= CYCLE
      applyCycle(cycleT, prevCycleT)
      prevCycleT = cycleT
      sperm.update(dt, elapsed)
      oocyte.update(elapsed)
      motes.update(elapsed, pixelRatio)
      backdrop.material.uniforms.uTime.value = elapsed
      atmosphere.update(elapsed, dt)
      post.setFocus(camera.position.distanceTo(eggCenter) + Math.sin(elapsed * 0.32) * 0.06)
      if (fxMode === 'none') renderer.render(scene, camera)
      else post.render(elapsed)
      return elapsed
    },
    seekPush(p, steps = 3) {
      pushOverride = p
      const h = 1 / 30
      for (let i = 0; i < steps; i++) {
        elapsed += h
        sperm.update(h, elapsed)
        oocyte.update(elapsed)
        motes.update(elapsed, pixelRatio)
        backdrop.material.uniforms.uTime.value = elapsed
        atmosphere.update(elapsed, h)
      }
      applyPush(p)
      post.setFocus(
        camera.position.distanceTo(sperm.chosen.active ? sperm.agents[0].pos : eggCenter),
      )
      if (fxMode === 'none') renderer.render(scene, camera)
      else post.render(elapsed)
      return p
    },
    seek(t) {
      // integrate the simulation forward in fixed sub-steps instead of jumping,
      // so every capture is deterministic AND the cells have actually swum
      const delta = t - elapsed
      if (delta > 0 && delta < CYCLE) {
        const h = 1 / 30
        let left = delta
        let guard = 0
        while (left > 1e-4 && guard++ < 400) {
          const d = Math.min(h, left)
          elapsed += d
          cycleT += d
          if (cycleT >= CYCLE) cycleT -= CYCLE
          applyCycle(cycleT, prevCycleT)
          prevCycleT = cycleT
          sperm.update(d, elapsed)
          oocyte.update(elapsed)
          motes.update(elapsed, pixelRatio)
          backdrop.material.uniforms.uTime.value = elapsed
          atmosphere.update(elapsed, d)
          left -= d
        }
      } else {
        elapsed = t
        cycleT = t % CYCLE
        prevCycleT = cycleT - 0.001
        applyCycle(cycleT, prevCycleT)
      }
      post.setFocus(camera.position.distanceTo(eggCenter) + Math.sin(elapsed * 0.32) * 0.06)
      if (fxMode === 'none') renderer.render(scene, camera)
      else post.render(elapsed)
      return elapsed
    },
    setPointer(x, y) {
      pointer.tx = x
      pointer.ty = y
      pointer.x = x
      pointer.y = y
    },
    pause: stop,
    resume: start,
  }

  return {
    renderer,
    scene,
    camera,
    stats,
    dispose() {
      disposed = true
      stop()
      observer?.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
      sperm.dispose()
      oocyte.dispose()
      atmosphere.dispose()
      motes.dispose()
      burst.dispose()
      post.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      delete window.__heroDebug
    },
  }
}
