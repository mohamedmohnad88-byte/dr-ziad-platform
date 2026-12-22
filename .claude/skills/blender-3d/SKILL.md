---
name: blender-3d
description: "Blender 3D workflows: modeling, materials, lighting, camera composition, and rendering. Reference skill — Blender is not installed in this environment; use for planning Blender work or generating .py scripts for Blender's Python API."
---

# Blender 3D

> Blender is **not installed** in this environment. This skill is for planning Blender work, writing Blender Python scripts (run in the user's local Blender), and establishing 3D art direction before execution.

## Blender Python API — Headless Render Script
Save as `render.py`, run in Blender: `blender -b scene.blend --python render.py`

```python
import bpy, math

# Set up camera
cam = bpy.data.objects['Camera']
cam.location = (0, -5, 2)
cam.rotation_euler = (math.radians(75), 0, 0)

# Lighting: key + fill
key = bpy.data.objects.new('Key', None)
key.data = bpy.data.lights.new('KeyLight', type='AREA')
key.data.energy = 200
key.location = (3, -3, 5)
bpy.context.scene.collection.objects.link(key)

# Set Cycles, 64 samples
bpy.context.scene.render.engine = 'CYCLES'
bpy.context.scene.cycles.samples = 64
bpy.context.scene.cycles.use_denoising = True

# Output
bpy.context.scene.render.filepath = '/tmp/render_'
bpy.context.scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(animation=True, write_still=True)
```

## Hard-Surface Modeling Workflow
1. Box-model: start from a cube, bevel + loop cuts to define primary forms.
2. Support loops: add edge loops near hard edges before bevel.
3. Clean topology: 4-sided faces, no n-gons, even edge flow.
4. UV unwrap: Smart UV Project for hard surface; manual for characters.
5. PBR materials: Base Color, Roughness, Metallic, Normal, AO maps.

## Lighting Setup (3-Point)
- **Key**: main source, 45° above, slightly off-axis. Area or sun.
- **Fill**: opposite side, 50% intensity of key, softer.
- **Rim/Back**: behind subject, catches edges, adds separation.
- Use HDRI for ambient; 3-point for controlled looks.

## Render Settings
| Setting | Value |
|---------|-------|
| Engine | Cycles (production) / EEVEE (preview) |
| Samples | 64 (still) / 32 (anim) |
| Denoiser | OpenImageDenoise |
| Resolution | 1920×1080 minimum |
| Color management | Filmic / AgX |

## Common Blender CLI Commands
```bash
# List objects
blender -b scene.blend --python-expr "import bpy; [print(o.name) for o in bpy.data.objects]"

# Export GLTF
blender -b scene.blend --python-expr "import bpy; bpy.ops.export_scene.gltf(filepath='out.glb', export_format='GLB')"

# Batch render
blender -b scene.blend -o //renders/frame_ -F PNG -s 1 -e 120 -a
```
