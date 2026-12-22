---
name: 3d-animation
description: "Character rigging, keyframe animation, physics simulation, and motion principles. Use for planning or generating Blender rig/animation Python scripts."
---

# 3D Animation

> Blender not installed in this environment. Use for animation planning and generating Python scripts to run in local Blender.

## Motion Principles (apply to all 3D animation)
1. **Squash & stretch** — convey mass.
2. **Anticipation** — signal an action before it happens.
3. **Slow in / out** — every move accelerates and decelerates.
4. **Follow-through & overlap** — secondary parts lag behind.
5. **Arc** — most natural motion follows an arc path.
6. **Exaggeration** — push silhouettes to read clearly.

## Blender Rigging (Python)
```python
import bpy, math

# Create a simple armature
arm_data = bpy.data.armatures.new('Armature')
arm_obj = bpy.data.objects.new('Armature', arm_data)
bpy.context.collection.objects.link(arm_obj)

bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode='EDIT')

# Add a root bone
edit_bones = arm_data.edit_bones
root = edit_bones.new('root')
root.head = (0, 0, 0)
root.tail = (0, 0, 1)

shoulder = edit_bones.new('shoulder_L')
shoulder.head = (0.5, 0, 1.5)
shoulder.tail = (1.0, 0, 1.5)
shoulder.parent = root

bpy.ops.object.mode_set(mode='OBJECT')
```

## Keyframe Animation via Python
```python
import bpy, math

cube = bpy.data.objects['Cube']

# Frame 1: start position
cube.location = (0, 0, 0)
cube.keyframe_insert('location', frame=1)

# Frame 30: move up
cube.location = (0, 0, 3)
cube.keyframe_insert('location', frame=30)

# Frame 60: back down
cube.location = (0, 0, 0)
cube.keyframe_insert('location', frame=60)

# Set interpolation to CUBIC (smooth)
for fc in cube.animation_data.action.fcurves:
    for kp in fc.keyframe_points:
        kp.interpolation = 'CUBIC'
```

## Physics Simulations
| Simulation | Blender Setup |
|-----------|---------------|
| Rigid body | Object Properties → Physics → Rigid Body |
| Cloth | Modifiers → Cloth; set collision object |
| Smoke/fluid | Object Properties → Physics → Smoke/Fluid |
| Particles | Particle System; emit by frame range |

## Rendering Animation
```bash
blender -b scene.blend -o //anim/frame_ -F PNG -s 1 -e 120 -a
# Combine with FFmpeg:
ffmpeg -framerate 30 -i //anim/frame_%04d.png -c:v libx264 -pix_fmt yuv420p output.mp4
```

## QA
- Scrub through keyframes: no pops or jumps.
- Check silhouette at each pose.
- Timing: 24fps standard; action beats on 2s/12 frames.
