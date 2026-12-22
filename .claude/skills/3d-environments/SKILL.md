---
name: 3d-environments
description: "3D environment modeling, scene composition, and procedural techniques. Use for planning Blender environment scenes or generating scene-building Python scripts."
---

# 3D Environments

> Blender not installed in this environment. Use for environment art direction and script generation.

## Composition
- **Rule of thirds**: place the focal point at 1/3 intersections.
- **Leading lines**: use edges, roads, walls to guide the eye to the subject.
- **Depth**: foreground, midground, background layers; atmospheric fog for distance.
- **Framing**: arches, doorways, foliage framing the subject.

## Modeling Workflow
1. **Blockout**: grey-box the major volumes first. Get scale right before detailing.
2. **Dressing**: add secondary shapes, props, details.
3. **UV + texture**: PBR maps (albedo, roughness, normal, AO).
4. **Lighting**: HDRI for natural look; area lights for specific moods.

## Geometry Nodes (Procedural)
For repetitive elements (grass, rubble, buildings):
```python
import bpy

# Add a simple geometry nodes setup
node_group = bpy.data.node_groups.new('GN_Plants', 'GeometryNodeTree')
node_group.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
node_group.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')

# Distribute points on faces
dist = node_group.nodes.new('GeometryNodeDistributePointsOnFaces')
dist.inputs['Density'].default_value = 50

node_group.nodes.new('GeometryNodeJoinGeometry')
```

## Fog / Depth of Field
```python
import bpy, math

# World volume for fog
world = bpy.context.scene.world
world.volume = bpy.data.volumes.new('Fog')
world.volume.primitive = 'HOMOGENEOUS'
world.volume.ior = 1.0
world.volume.absorption_color = (0.7, 0.7, 0.8, 1.0)
world.volume.absorption_density = 0.02

# DoF on camera
cam = bpy.data.objects['Camera']
cam.data.dof.use_dof = True
cam.data.dof.aperture_fstop = 2.8
cam.data.dof.focus_distance = 5.0
```

## Export / Handoff
- For game use: `bpy.ops.export_scene.gltf` with materials + textures packed.
- For rendering: Cycles, 128+ samples, AgX color management.
- For video: render to PNG sequence, assemble with FFmpeg.
