---
name: godot-development
description: "Godot 4 GDScript and C# workflows: scenes, signals, node patterns, and physics. Reference-only skill — Godot is NOT installed in this environment; use for planning Godot work or generating code the user runs locally."
---

# Godot Development (Reference — NOT installed)

> Godot is **not installed** here. Use this skill for planning, code review, and generating GDScript/C# that the user runs in their local Godot project. Never claim to build Godot projects from this environment.

## Scene = Object + Prefab
- Every `.tscn` file is a scene (hierarchy of nodes).
- A `Node` is the base type; `CharacterBody2D`, `Area2D`, `RigidBody2D`, etc. add physics.
- Instantiate scenes in code:
```gdscript
var enemy := preload("res://scenes/enemy.tscn").instantiate()
add_child(enemy)
```

## GDScript Basics
```gdscript
class_name Player
extends CharacterBody2D

@export var speed := 300.0
@export var jump_vel := -400.0

func _physics_process(_delta: float) -> void:
    var input_dir := Input.get_axis("move_left", "move_right")
    velocity.x = input_dir * speed
    if Input.is_action_just_pressed("jump") and is_on_floor():
        velocity.y = jump_vel
    move_and_slide()
```
- `@export` — expose to inspector.
- `@onready` — nodes found after `_ready()`.
- Use `class_name` (PascalCase) for global types.

## Signals (Decoupled Events)
```gdscript
# Emitter
signal health_changed(new_health: int)
func _on_dmg(d: int) -> void:
    health -= d
    health_changed.emit(health)

# Listener
enemy.health_changed.connect(func(h): hud.update(h))
```
- Prefer signals over direct method calls across scenes.
- `connect(callable, CONNECT_ONE_SHOT)` for one-time events.

## Common Patterns
| Need | Use |
|------|-----|
| State machine (idle/run/jump) | `Node` with substates + `change_state()` signal |
| Object pool | Pre-instantiate N nodes, hide/enable on spawn |
| Save/load | `RefCounted` with `get_state()`/`set_state()` → `ResourceSaver` |
| Pathfinding | `AStar` / `NavigationAgent2D` + `NavigationServer2D` |
| Multiplayer (high-level) | `MultiplayerSpawner` + `MultiplayerSynchronizer` |

## C# in Godot
- Use `Node`-derived classes with `[Export]` attributes.
- Prefer GDScript for gameplay (fast iteration); C# for heavy logic (performance, shared code with Unity backend).

## Build / Export (user's local machine)
```
Godot → Project → Export → Platform → Export Project
# Headless test: godot --headless --check-only scene.gd
```

## QA
- Scene tree: no leaking singletons, no node paths deeper than 3 levels.
- Frame time: check `OS.get_ticks_usec()` delta in debug.
- Run `--headless` in CI to catch script errors before opening editor.
