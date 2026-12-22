---
name: motion-graphics
description: "2D/3D motion design, kinetic typography, logo and product animation, and infographic animation. Use for motion graphics that can be produced with FFmpeg, HTML/CSS/GSAP (global gsap-* skills), or generated code."
---

# Motion Graphics

Execution paths available in this environment:
- **HTML/CSS + GSAP** — richest for logos, kinetic type, product animations on web. Use the global `gsap-core`, `gsap-timeline`, `gsap-scrolltrigger` skills.
- **FFmpeg** — for compositing finished motion layers into video.
- **Generated code** (Three.js/WebGL) — for 3D motion.

After Effects / Blender / CapCut are **not installed**; produce motion via the web stack or FFmpeg, not by faking AE.

## Kinetic Typography
- Lead with the key phrase; reveal word-by-word or char-by-char.
- GSAP example: staggered text with `stagger: 0.05`, ease `power3.out`.
- Keep type on-beat: time reveals to music subdivisions.
- Max 1–2 type styles; contrast via size/weight, not color soup.

## Logo Animation
- 5–10s loop.
- One dominant move (draw-on, mask-wipe, scale+blur-in).
- End on the static logo for ≥1.5s (brand read).
- Loop-friendly: first and last frames nearly identical.

## Product Animation
- 3/4 hero angle, slow orbital or parallax.
- Highlight one feature per beat.
- Use a turntable or GSAP scroll-linked 3D (Three.js) for interactive.

## Infographic / Data
- Reveal data in sequence, not all at once.
- Animate numbers up (`gsap.to(obj,{value})` with snap) and bars growing.
- Maintain a single accent color for emphasis.

## Social Motion
- 9:16 (1080x1920) for Reels/TikTok/Shorts.
- Center-safe zone for UI overlays.
- Loop or hard-stop every 5–8s to re-hook.

## Verification
- Render a still at 0s and 100% to confirm loop/hold.
- Check type legibility at mobile scale.
- Confirm motion eases (no linear robotic movement).
