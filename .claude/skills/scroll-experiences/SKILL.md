---
name: scroll-experiences
description: "Scroll-driven storytelling, parallax systems, scroll-pinned scenes, and cinematic scroll experiences. Use GSAP ScrollTrigger (global gsap-scrolltrigger skill) as the primary tool."
---

# Scroll Experiences

Primary tool: **GSAP ScrollTrigger** — load the global `gsap-scrolltrigger` skill before writing scroll code.

## Patterns

### 1. Pin a section, scrub through scenes
```js
gsap.timeline({
  scrollTrigger: {
    trigger: '.pin',
    pin: true,
    scrub: true,
    start: 'top top',
    end: '+=3000',  // 3000px of scroll drives the animation
  }
})
.to('.scene-1', { autoAlpha: 0, y: -40, ease: 'power1.out' }, 0)
.from('.scene-2', { autoAlpha: 0, y: 40 }, 0.5)
.to('.scene-2', { autoAlpha: 0 }, 1);
```

### 2. Horizontal scroll (pinned)
```js
const xTween = gsap.to('.h-track', {
  x: () => -(document.querySelector('.h-track').scrollWidth - innerWidth),
  ease: 'none',
  scrollTrigger: { trigger: '.h-section', pin: true, scrub: 1, end: '+=2000' },
});
```

### 3. Parallax layers
```js
gsap.utils.toArray('[data-speed]').forEach(el => {
  gsap.to(el, {
    y: () => (el.dataset.speed - 1) * innerHeight * 0.5,
    ease: 'none',
    scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: 1 },
  });
});
```

### 4. Progress-driven 3D
Drive a Three.js camera or uniform by scroll progress:
```js
ScrollTrigger.create({
  trigger: '.three-section',
  start: 'top top', end: 'bottom bottom',
  scrub: true,
  onUpdate: self => {
    uniforms.uProgress.value = self.progress;  // 0..1
  }
});
```

## Rules
- Pin + scrub for cinematic feel; `scrub: 1` adds smooth lerp.
- Never use `snap: true` without testing — it causes jank.
- Respect `prefers-reduced-motion`: disable all scroll animations.
- Preload images in the first 100vh above the pin so there's no pop-in.
- Test on mobile: touch scroll + momentum differs; scrub can feel laggy — consider `inertia` plugin (Club) or simplify.

## QA
- Scroll up and down 10×: no drift, no jump at start/end.
- Verify `end` calculation is correct (pin section scrolls exactly N px).
- 60fps during scroll (Chrome DevTools → Performance tab).
