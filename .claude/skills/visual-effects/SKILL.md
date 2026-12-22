---
name: visual-effects
description: "Compositing, particle/glitch/light effects, and 3D compositing using FFmpeg filters and programmatic approaches. Use for VFX work that can be executed with FFmpeg filters or generated code (Blender/After Effects not installed in this environment)."
---

# Visual Effects

Available execution: **FFmpeg filters** (installed). Blender, After Effects, and compositing suites are **not installed** — so VFX here are built with FFmpeg filters or via generated procedural code. Do not pretend AE/Blender effects are available.

## FFmpeg VFX Recipes

### Glitch / RGB-split
```bash
ffmpeg -i in.mp4 -vf "split=2[a][b];[a]rgbashift=r=6:g=-6:eb=true,eq=saturation=1.5[ar];[b]rgbashift=r=-4:g=4,eq=saturation=0.8[br];[ar][br]blend=all_mode=addition" out.mp4
```

### RGB color-split (chromatic aberration)
```bash
ffmpeg -i in.mp4 -vf "rgbashift=r=8:g=8:b=-8:gr=0" out.mp4
```

### Grain (filmic)
```bash
ffmpeg -i in.mp4 -vf "noise=alls=12:allf=t+u" out.mp4
```
`t` = temporal (animated), `u` = uniform.

### Vignette
```bash
ffmpeg -i in.mp4 -vf "vignette=angle=PI/4" out.mp4
```

### Chroma / color grade (LUT-like, via curves)
```bash
ffmpeg -i in.mp4 -vf "eq=contrast=1.1:saturation=1.2:brightness=-0.03,curves=preset=cross_process" out.mp4
```
`curves=preset` options: `cross_process`, `faded`, `vintage`, `monochrome`, etc.

### Split-screen / picture-in-picture
```bash
ffmpeg -i main.mp4 -i pip.mp4 -filter_complex "[1:v]scale=320:-1[pip];[0:v][pip]overlay=W-w-10:10" out.mp4
```

### Particle overlay
Generate or supply a particle loop (PNG sequence / transparent video), then:
```bash
ffmpeg -i base.mp4 -i particles.mov -filter_complex "blend=all_mode=screen:all_opacity=0.6" out.mp4
```
`screen`/`lighten` blend modes suit additive light/particle layers.

### Shake / camera shake
```bash
ffmpeg -i in.mp4 -vf "crop=iw-20:ih-20:x='(iw-ow)/2+10*sin(t*8)':y='(ih-oh)/2+10*cos(t*7)',scale=iw+20:ih+20" out.mp4
```

## When Real Compositing Is Needed
For true motion tracking, rotoscoping, keying (green-screen), or GPU particle sims, the honest answer is: this environment lacks the software. Options:
1. Provide the FFmpeg-achievable subset above.
2. Export intermediate footage and hand off to a compositing suite the user runs locally.
3. For procedural particles/light, generate the layer with code (WebGL/Three.js or an image) and composite with FFmpeg.

Always state which path was taken.
