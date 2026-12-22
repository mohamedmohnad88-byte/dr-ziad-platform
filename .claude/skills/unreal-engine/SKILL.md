---
name: unreal-engine
description: "Unreal Engine reference: Blueprint vs C++, material system, Niagara VFX, Nanite/Lumen. Reference-only skill — Unreal is NOT installed in this environment; use for planning Unreal work, code review, or generating C++/Blueprint guidance the user runs locally."
---

# Unreal Engine (Reference — NOT installed)

> Unreal Engine is **not installed** here. This skill provides authoritative knowledge for planning, code review, and writing C++/Blueprint guidance that the user executes in their local UE project. Never claim to run or build UE projects from this environment.

## C++ vs Blueprint
| Use C++ when | Use Blueprint when |
|--------------|-------------------|
| Core systems (save/load, networking, AI framework) | Content: level layout, UI wiring, gameplay tuning |
| Performance hot paths | Quick iteration, prototyping |
| Replication logic | Cinematics, sequences |

## Key Subsystems
- **Niagara** — VFX (particles, simulation, shaders). Prefer over Cascade.
- **Chaos** — physics (destruction, cloth, vehicle).
- **Nanite** — virtualized geometry; enable for static high-poly; not for dynamic objects.
- **Lumen** — dynamic global illumination; pair with hardware ray tracing on high-end.
- **World Partition** — replace traditional level streaming for large open worlds.
- **Mass Entity** — ECS for large actor counts (crowds, swarms).

## Common C++ Pattern
```cpp
// Header
UCLASS()
class AMyActor : public AActor {
  GENERATED_BODY()
public:
  AMyActor();
  UPROPERTY(EditAnywhere, Category="Gameplay")
  float Speed = 500.f;
};
```
- `UPROPERTY` on exposed fields, `UFUNCTION` on callable functions.
- Use `FTransform` / `FVector` math; avoid raw `GetLocation()` allocations in tick.

## Build (user's local machine)
```bash
# Generate project files
UnrealVersionSelector -GenerateProjectFiles -Project="MyGame.uproject"
# Build
RunUAT BuildGraph -project=MyGame -target=Development Win64
```

## QA
- Profiler (CPU/GPU/Net) before shipping any gameplay feature.
- `stat unit`, `stat game`, `stat gpu` in-game.
- Check PIE (Play In Editor) with `bAllowDebugging` on.
