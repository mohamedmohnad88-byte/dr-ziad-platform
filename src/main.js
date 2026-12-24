import './style.css'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import * as THREE from 'three'

// Register GSAP plugin
gsap.registerPlugin(ScrollTrigger)

// ── Lenis smooth scrolling ──────────────────────────────────────────────
const lenis = new Lenis({
  duration: 1.2,
  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  smooth: true,
})

// Expose the instance so in-page views (student portal) can control scrolling
window.__lenis = lenis

// Sync Lenis with GSAP ticker (drives both ScrollTrigger and Lenis in one rAF)
gsap.ticker.add((time) => {
  lenis.raf(time * 1000)
})
gsap.ticker.lagSmoothing(0)

// ── Nav scroll state ─────────────────────────────────────────────────────
const nav = document.querySelector('nav')
window.addEventListener('scroll', () => {
  nav?.classList.toggle('scrolled', window.scrollY > 80)
}, { passive: true })

// ── Smooth anchor navigation (Lenis) ─────────────────────────────────────
document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
  anchor.addEventListener('click', (e) => {
    const target = document.querySelector(anchor.getAttribute('href'))
    if (!target) return
    e.preventDefault()
    lenis.scrollTo(target, { offset: -90 })
  })
})

// ── GSAP reveal animations ───────────────────────────────────────────────
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

if (!reducedMotion) {
  gsap.utils.toArray('.reveal').forEach((el, i) => {
    gsap.to(el, {
      opacity: 1,
      y: 0,
      duration: 1,
      ease: 'power3.out',
      delay: i * 0.08,
      scrollTrigger: {
        trigger: el,
        start: 'top 85%',
        toggleActions: 'play none none none',
      },
    })
  })

  // Hero entrance — cinematic load timeline
  gsap.timeline({ defaults: { ease: 'power3.out' } })
    .fromTo('.hero-portrait', { autoAlpha: 0, y: 48 }, { autoAlpha: 1, y: 0, duration: 1.4 }, 0.15)
    .fromTo('.hero-portrait-glow', { autoAlpha: 0 }, { autoAlpha: 1, duration: 1.6, ease: 'power2.out' }, 0.2)
    .to('.hero .hero-enter', { opacity: 1, y: 0, duration: 1, stagger: 0.12 }, 0.3)

  initHeroParticles()
} else {
  // Show everything immediately, no animations
  document.querySelectorAll('.reveal, .hero-enter').forEach((el) => {
    el.style.opacity = '1'
    el.style.transform = 'none'
  })
  ;['.hero-portrait', '.hero-portrait-glow'].forEach((sel) => {
    document.querySelectorAll(sel).forEach((el) => {
      el.style.opacity = '1'
      el.style.visibility = 'visible'
    })
  })
}

// ── Hero particles (decorative, transform/opacity only) ──
function initHeroParticles() {
  const container = document.querySelector('.hero-particles')
  if (!container) return
  const COUNT = 16
  const colors = ['rgba(197,164,255,0.9)', 'rgba(110,231,255,0.7)', 'rgba(242,241,248,0.85)']
  for (let i = 0; i < COUNT; i++) {
    const p = document.createElement('span')
    p.className = 'hero-particle'
    const size = 2 + Math.random() * 4
    p.style.width = `${size}px`
    p.style.height = `${size}px`
    p.style.left = `${Math.random() * 100}%`
    p.style.top = `${Math.random() * 100}%`
    p.style.background = `radial-gradient(circle, ${colors[i % 3]}, transparent 70%)`
    container.appendChild(p)
    gsap.to(p, {
      y: () => -30 - Math.random() * 60,
      opacity: () => 0.4 + Math.random() * 0.5,
      duration: 4 + Math.random() * 5,
      ease: 'sine.inOut',
      repeat: -1,
      yoyo: true,
      delay: Math.random() * 3,
    })
  }
}

// ── Three.js — biology-inspired background scene ────────────────────────
function initThreeScene() {
  const container = document.getElementById('three-container')
  if (!container) return

  const isWebGL = (() => {
    try {
      const canvas = document.createElement('canvas')
      return !!(
        window.WebGLRenderingContext &&
        (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
      )
    } catch {
      return false
    }
  })()

  if (!isWebGL) {
    // Graceful fallback — no WebGL
    container.style.display = 'none'
    return
  }

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100)
  camera.position.z = 8

  // Lighting
  const ambient = new THREE.AmbientLight(0x1a1a2e, 0.6)
  scene.add(ambient)

  const keyLight = new THREE.PointLight(0xBC70FF, 1.5, 50)
  keyLight.position.set(4, 4, 4)
  scene.add(keyLight)

  const fillLight = new THREE.PointLight(0x00F5FF, 0.7, 40)
  fillLight.position.set(-4, -2, 3)
  scene.add(fillLight)

  // ── DNA Helix (built from torus + spheres) ─────────────────────────
  const helixGroup = new THREE.Group()

  const RADIUS = 1.2
  const TURN_SPACING = 0.5
  const TOTAL_TURNS = 14
  const STEPS_PER_TURN = 24
  const TOTAL_STEPS = TOTAL_TURNS * STEPS_PER_TURN

  // Backbone material
  const backboneMat = new THREE.MeshStandardMaterial({
    color: 0xBC70FF,
    roughness: 0.3,
    metalness: 0.5,
    transparent: true,
    opacity: 0.85,
  })

  const crossMat = new THREE.MeshStandardMaterial({
    color: 0x00F5FF,
    roughness: 0.4,
    metalness: 0.3,
    transparent: true,
    opacity: 0.6,
  })

  // Create the two helical strands
  const strand1 = []
  const strand2 = []

  for (let i = 0; i <= TOTAL_STEPS; i++) {
    const t = i / TOTAL_STEPS
    const angle = t * TOTAL_TURNS * Math.PI * 2
    const y = t * TOTAL_TURNS * TURN_SPACING - (TOTAL_TURNS * TURN_SPACING) / 2

    const x1 = Math.cos(angle) * RADIUS
    const z1 = Math.sin(angle) * RADIUS
    const x2 = Math.cos(angle + Math.PI) * RADIUS
    const z2 = Math.sin(angle + Math.PI) * RADIUS

    strand1.push(new THREE.Vector3(x1, y, z1))
    strand2.push(new THREE.Vector3(x2, y, z2))
  }

  // Tube geometry for strand 1
  const curve1 = new THREE.CatmullRomCurve3(strand1)
  const tube1 = new THREE.TubeGeometry(curve1, 200, 0.04, 8, false)
  const strand1Mesh = new THREE.Mesh(tube1, backboneMat)
  helixGroup.add(strand1Mesh)

  // Tube geometry for strand 2
  const curve2 = new THREE.CatmullRomCurve3(strand2)
  const tube2 = new THREE.TubeGeometry(curve2, 200, 0.04, 8, false)
  const strand2Mesh = new THREE.Mesh(tube2, backboneMat)
  helixGroup.add(strand2Mesh)

  // Cross-rungs (base pairs) — every 4 steps
  const rungGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.01, 6)
  const rungMat = new THREE.MeshStandardMaterial({
    color: 0x00F5FF,
    roughness: 0.5,
    metalness: 0.2,
    transparent: true,
    opacity: 0.45,
  })

  for (let i = 0; i <= TOTAL_STEPS; i += 4) {
    const p1 = strand1[i]
    const p2 = strand2[i]
    const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5)
    const dir = new THREE.Vector3().subVectors(p2, p1)
    const len = dir.length()

    const rung = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, len, 6),
      rungMat
    )
    rung.position.copy(mid)
    rung.lookAt(mid.clone().add(dir))
    rung.rotateX(Math.PI / 2)
    helixGroup.add(rung)
  }

  // Small glowing spheres at node points
  const nodeGeo = new THREE.SphereGeometry(0.055, 12, 12)
  const nodeMat = new THREE.MeshStandardMaterial({
    color: 0xC5A4FF,
    emissive: 0xBC70FF,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0.9,
  })

  for (let i = 0; i <= TOTAL_STEPS; i += 6) {
    const s1 = new THREE.Mesh(nodeGeo, nodeMat)
    s1.position.copy(strand1[i])
    helixGroup.add(s1)

    const s2 = new THREE.Mesh(nodeGeo, nodeMat)
    s2.position.copy(strand2[i])
    helixGroup.add(s2)
  }

  // Position helix — slightly off-center, tilted for perspective
  helixGroup.rotation.z = 0.35
  helixGroup.rotation.y = -0.4
  helixGroup.position.x = 3.2
  scene.add(helixGroup)

  // ── Particles ────────────────────────────────────────────────────────
  const PARTICLE_COUNT = 350
  const positions = new Float32Array(PARTICLE_COUNT * 3)
  const colors = new Float32Array(PARTICLE_COUNT * 3)

  const purpleColor = new THREE.Color(0xBC70FF)
  const cyanColor = new THREE.Color(0x00F5FF)
  const whiteColor = new THREE.Color(0xF5F5FA)

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 24
    positions[i * 3 + 1] = (Math.random() - 0.5) * 16
    positions[i * 3 + 2] = (Math.random() - 0.5) * 16

    // Random mix of colors
    const c = [purpleColor, cyanColor, whiteColor][Math.floor(Math.random() * 3)]
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }

  const particleGeo = new THREE.BufferGeometry()
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const particleMat = new THREE.PointsMaterial({
    size: 0.06,
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })

  const particles = new THREE.Points(particleGeo, particleMat)
  scene.add(particles)

  // ── Mouse parallax ───────────────────────────────────────────────────
  let mouseX = 0
  let mouseY = 0
  window.addEventListener('mousemove', (e) => {
    mouseX = (e.clientX / window.innerWidth - 0.5) * 2
    mouseY = (e.clientY / window.innerHeight - 0.5) * 2
  }, { passive: true })

  // ── Scroll-linked rotation ──────────────────────────────────────────
  let scrollY = 0
  window.addEventListener('scroll', () => {
    scrollY = window.scrollY
  }, { passive: true })

  // ── Animation loop ───────────────────────────────────────────────────
  const clock = new THREE.Clock()

  function animate() {
    requestAnimationFrame(animate)

    const elapsed = clock.getElapsedTime()
    const scrollOffset = scrollY * 0.001

    // Rotate DNA helix slowly
    helixGroup.rotation.y = elapsed * 0.15 + scrollOffset

    // Gentle floating
    helixGroup.position.y = Math.sin(elapsed * 0.4) * 0.15

    // Particle drift
    particles.rotation.y = elapsed * 0.03
    particles.rotation.x = mouseY * 0.05

    // Camera parallax
    camera.position.x = mouseX * 0.5
    camera.position.y = -mouseY * 0.4
    camera.lookAt(0, 0, 0)

    renderer.render(scene, camera)
  }

  animate()

  // ── Resize ───────────────────────────────────────────────────────────
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })
}

initThreeScene()

// ── Cleanup on page hide (battery optimization) ─────────────────────────
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    lenis.stop()
    gsap.globalTimeline.pause()
  } else {
    lenis.start()
    gsap.globalTimeline.resume()
  }
})
