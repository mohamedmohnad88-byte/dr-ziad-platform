---
name: creative-quality-assurance
description: "Verification procedure for all creative output: run it before declaring any design, video, 3D, or game work complete. Checks rendering, timing, accessibility, performance, and delivery specs."
---

# Creative Quality Assurance

Run this check **before** telling the user work is complete. Adapt to the output type.

## 1. Web / Frontend
- [ ] Build passes (`npm run build` or dev server with no console errors).
- [ ] Opened in a browser; golden path works end-to-end.
- [ ] Console: zero errors (warnings reviewed).
- [ ] Responsive: 375px, 768px, 1280px, 1920px — no overflow, no broken layout.
- [ ] 60fps during all animations (DevTools → Performance).
- [ ] Accessibility: WCAG 2.1 AA contrast on all text; `prefers-reduced-motion` respected; keyboard-only flow works.
- [ ] No hardcoded hex colors outside `tokens.css` (if a design system is in use).

## 2. Video / Edit
Verify with `ffprobe` + spot checks:
```bash
# Duration, codec, resolution, framerate
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,r_frame_rate \
  -of default=nw=1 output.mp4
```
- [ ] Duration matches edit plan (±0.5s).
- [ ] No black frames at cuts (spot-check frames around each transition).
- [ ] Audio: no clipping (FFmpeg `volumedetect`, max < -1 dB); music under speech (speech ≈ -6 dB, music ≈ -18 dB).
- [ ] Export spec met (e.g. TikTok: 1080×1920, H.264, 30fps, < 287s).
- [ ] Subtitles: burn-in positions safe from UI chrome, readable size.
- [ ] Final file plays in at least one external player.

## 3. Motion Graphics / Animation
- [ ] Loop points match (first and last frame) for looping assets.
- [ ] No easing pops at keyframe boundaries.
- [ ] Text legible at 50% scale (mobile viewing).
- [ ] Timing beats: major events land on strong beats, not mid-drift.

## 4. 3D
- [ ] Renders at target resolution without artifacts (banding, Z-fighting).
- [ ] Silhouettes read from the camera positions actually used.
- [ ] Web delivery budget: GLTF < 5MB compressed, textures ≤ 2K.

## 5. Game
- [ ] 60fps sustained on mid-range hardware (profile the update/render split).
- [ ] No unhandled input edge cases (key held through state change, rapid double-tap).
- [ ] Save/load round-trip: state restores correctly.
- [ ] Win/lose conditions trigger correctly; restart path tested.

## 6. Universal
- [ ] All promised deliverables exist on disk — list them and verify with `ls` before claiming.
- [ ] No placeholder text or lorem in final output.
- [ ] User-facing file paths/URLs in the final message are correct.
- [ ] Anything not verified is explicitly called out — never claim success on an untested path.

## Reporting Format
```
QA PASS / FAIL — <output name>
✅ checks passed
❌ failures (specific check + how to fix)
⚠️ not verified (and why)
```
