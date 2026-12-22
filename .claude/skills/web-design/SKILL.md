---
name: web-design
description: "Premium website design with deliberate visual identity and art direction. Use for portfolio, product, and brand sites that must feel custom, not templated. For full award-caliber builds, defer to the global awwwards skill."
---

# Web Design

## Non-Negotiables
- **No default layouts**: reject centered-hero + three-equal-cards.
- Every project gets: a distinct type system, a color story, and one signature interaction.
- Content must be real (provided or plausible), not lorem ipsum.

## Art Direction Checklist
1. **Concept** — one-word idea the whole design orbits.
2. **Type** — a distinctive display face + a legible body face; strong size contrast (e.g. 48:14).
3. **Color** — restrained palette, one accent; avoid default blue-purple gradients.
4. **Grid** — asymmetric or editorial; use whitespace deliberately.
5. **Signature move** — one memorable interaction (custom cursor, mask reveal, scroll-scene, 3D tilt).

## Process
- Define direction first (mood, palette, type). Then build.
- Build in Next.js (default) or the project's existing stack.
- Add motion with GSAP (see global `gsap-core`/`gsap-scrolltrigger`) — never linear robotic CSS.
- Verify in a browser: layout, interaction, mobile, console errors.

## QA
- Contrast ≥ 4.5:1 for body text.
- 60fps interactions; no layout thrash.
- Responsive at 375 / 768 / 1280 / 1440.
- Run `creative-quality-assurance` before delivery.
