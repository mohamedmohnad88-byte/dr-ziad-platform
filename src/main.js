import './style.css'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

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
  // Depth-displaced photographic hero. The photograph above paints first and is
  // the fallback; the module is only fetched when the hero is close to the
  // viewport, and it does nothing at all without WebGL.
  const depthHost = document.querySelector('[data-hero-depth]')
  if (depthHost && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      import('./hero/depth-hero.js')
        .then(({ createDepthHero }) => {
          const hero = createDepthHero({
            container: depthHost,
            mobile: window.matchMedia('(max-width: 720px)').matches,
            scrollEl: document.querySelector('.hero'),
          })
          if (hero) depthHost.classList.add('is-live')
        })
        .catch(() => {})
    }, { rootMargin: '200px' })
    io.observe(depthHost)
  }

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
