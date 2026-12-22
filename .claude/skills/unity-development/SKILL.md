---
name: unity-development
description: "Unity C# workflows: MonoBehaviour patterns, ECS (DOTS), addressables, UI Toolkit. Reference-only skill — Unity is NOT installed in this environment; use for planning Unity work or generating C# the user runs locally."
---

# Unity Development (Reference — NOT installed)

> Unity is **not installed** here. Use this skill for planning, code review, and generating C# that the user compiles in their local Unity project. Never claim to build Unity projects from this environment.

## MonoBehaviour Patterns
```csharp
// Singletons: use object pooling, not FindObjectOfType in Update
public class GameManager : SingletonBase<GameManager> { }

// Avoid: public void Update() { if (Input.GetKeyDown...) }
// Prefer: IEventSystem / ScriptableEventBus decoupling input from gameplay

// Lifecycle order: Awake → OnEnable → Start → Update → LateUpdate → OnDestroy
// Start runs before first Update, after all Awakes.
```

## Common Gotchas
- **Don't** `FindObjectOfType` in Update — cache in Awake/Start.
- **Don't** allocate in hot loops (new, LINQ, string concat in Update).
- **Do** use `ObjectPool` for frequent spawn/despawn (bullets, particles, enemies).
- **Do** mark serializable fields `[SerializeField]` not public.
- **Do** use `Time.deltaTime`, not `Time.frameCount`, for movement.

## DOTS / ECS
For 10k+ entity scenes (swarms, shooters, city sims):
```csharp
public struct MyComponent : IComponentData {
  public float Health;
  public Entity Owner;
}

[BurstCompile]
public class MySystem : JobSystem {
  protected override JobHandle OnUpdate(JobHandle dependencies) {
    EntityQuery = this.GetEntityQuery<MyComponent>();
    EntityQuery.ForEachEntityBuffer((ref MyComponent c) => {
      c.Health -= 1f; // system update
    });
    return dependencies;
  }
}
```
- Use `IAuthoringProvider` + `OnUpdate` to author entities via GameObjects.
- Burst-compile systems; check IL2CPP codegen output for hot paths.

## Addressables
- Assign Addressable labels to asset groups.
- Load async: `Addressables.LoadAssetAsync<T>(key, cb)` — never sync-load in hot paths.
- Release refs: `Addressables.Release(asset)` after use.

## UI
- **UI Toolkit (UITK)** for 2D UI: USS for styling, Unity UI Toolkit visual editor.
- **Canvas** for legacy 2D UI; use `Canvas Scaler` (Scale With Screen Size, reference 1920×1080).

## Build (user's local machine)
```
Unity Hub → Open project → Build Settings → Platform → Build
# CI: -batchmode -quit -projectPath . -executeMethod MyBuildScript.Execute
```
