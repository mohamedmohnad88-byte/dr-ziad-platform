---
name: creative-frontend
description: "Creative frontend interactions: custom cursors, advanced hover states, micro-interactions, interactive typography. Use when adding delight-layer interactions on top of a working layout."
---

# Creative Frontend

Layer of delight on top of a functional UI. Always ship a vanilla/accessible fallback.

## Custom Cursor
```js
// follow with lerp for a soft feel
let x=0,y=0,cx=0,cy=0;
addEventListener('pointermove', e=>{x=e.clientX;y=e.clientY});
(function tick(){
  cx+= (x-cx)*0.18; cy+=(y-cy)*0.18;
  cursor.style.transform = `translate(${cx}px,${cy}px)`;
  requestAnimationFrame(tick);
})();
```
- Scale on `[data-cursor]` hover; hide on `prefers-reduced-motion` or coarse pointers (touch).
- Keep a real cursor on touch: `@media (pointer:fine)`.

## Advanced Hover
- Magnify: `transform: scale(1.04)` on hover with `cubic-bezier(.2,.8,.2,1)`.
- Mask reveal: `clip-path` or a pseudo-element wipe.
- Magnetic: translate element toward pointer within range (like cursor).

## Micro-interactions
- Buttons: press state (`:active` scale .97), focus ring always.
- Inputs: floating labels, underline grow on focus.
- Cards: 3D tilt on hover (rotateX/rotateY from pointer position) + glare.
- Rule: one primary motion per interaction; respect `prefers-reduced-motion`.

## Interactive Typography
- Per-char hover (split string to spans, stagger).
- Scramble/decode on view.
- Line-mask reveal on scroll (GSAP `SplitText`-style).

## Accessibility (mandatory)
- All interactive elements keyboard-focusable; visible focus.
- Motion behind `prefers-reduced-motion`.
- No motion that conveys meaning without a non-motion cue.
