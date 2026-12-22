---
name: gsap-motion
description: "Router for GSAP motion work. Loads the official global gsap-* skills (gsap-core, gsap-timeline, gsap-scrolltrigger, gsap-plugins, gsap-react, gsap-frameworks, gsap-performance, gsap-utils) instead of duplicating them. Use as the entry point for any GSAP task."
---

# GSAP Motion (Router)

Do not duplicate GSAP knowledge here — the official GSAP skill set is installed globally and is authoritative. Load the relevant one(s):

| Task | Load skill |
|------|-----------|
| Basic tweens, easing, properties | `gsap-core` |
| Sequences, staggers, labels | `gsap-timeline` |
| Scroll animations, pinning, scrub | `gsap-scrolltrigger` |
| Flip, MorphSVG, DrawSVG, SplitText, others | `gsap-plugins` |
| React (useGSAP, cleanup) | `gsap-react` |
| Vue / Svelte / Nuxt | `gsap-frameworks` |
| 60fps, performance pitfalls | `gsap-performance` |
| gsap.utils (snap, distribute, random, array) | `gsap-utils` |

## House rules (project conventions on top of the official skills)
- One timeline per interaction; never scatter tweens across multiple timelines for the same element.
- Kill on unmount via the framework's lifecycle (see `gsap-react` / `gsap-frameworks`).
- `matchMedia()` for `prefers-reduced-motion`: render final state, skip tweens.
- Default easing: `power2` / `power3`; avoid `elastic` and `back` on large elements.
- For scroll-pinned hero sections, prefer the `scroll-experiences` project skill patterns.
- For micro-interactions (hover, click, entrance), prefer the `creative-frontend` project skill patterns.
