# MOSSY — Unreal Engine 5.5 Migration & Import Guide

> [!IMPORTANT]
> **Honest Status:** These UE 5.5 files are **uncompiled import templates/specifications**. Unreal Engine 5.5 is **not installed** on the development machine (26.3 GB free disk on `C:` vs ~60–100+ GB required for UE5 + Visual Studio C++ game toolchain + DDC cache). The primary runnable, tested, and visually verified application lives in the repository root (`npm run dev`).

## Technology Evaluation (Current Support vs Legacy/Obsolete)

| Requirement | Legacy / Obsolete (Avoid) | UE 5.5 Recommended Replacement | Our Live WebGL2 / TS App Equivalent |
| :--- | :--- | :--- | :--- |
| Rigid Body & Collision | NVIDIA **PhysX** (replaced as default in UE5) | **Chaos Physics** (`PhysicsAsset` capsule proxies) | `src/physics/CollisionWorld.ts` (SDF ellipsoid + arm/leg capsules) |
| Fur & Hair Groom | NVIDIA **HairWorks** (discontinued) | **Unreal Groom System** (Alembic `.abc` strands + HairStrands plugin + Niagara sim) | `src/scene/FurEngine.ts` (up to 136k GPU-instanced Kajiya-Kay/Marschner strands) |
| Cloth Simulation | NVIDIA **NvCloth** (superseded in UE5) | **Chaos Cloth** (XPBD solver with collision + self-collision) | `src/physics/ClothSim.ts` (real-time XPBD stretch/shear/bend + capsule collision) |
| Soft-Body Compression | Legacy Apex SoftBody | **Chaos Flesh** / **ML Deformer** / radial morph targets | `src/physics/SoftBody.ts` (6-slot GPU uniform radial spring-mass deformer) |
| Animation & IK | Legacy Persona only | **Control Rig** + **IK Rig** + Animation Blueprints | `src/animation/AnimationStateMachine.ts` + `src/physics/TwoBoneIK.ts` |
| Lighting & Reflections | Static Lightmass only | **Lumen** GI/Reflections + **Virtual Shadow Maps** + **DX12 SM6** | `src/scene/StudioScene.ts` (HDR PMREM softbox env + `PCFSoftShadowMap` + ACES) |
| GPU Features (RTX 4050) | — | DLSS Super Resolution plugin (optional, for 1440p/4K Groom hair AA) | Hardware-accelerated WebGL2 instancing + DPR scaling + 4 Quality tiers |

## How to Open in UE 5.5 (on a machine with ≥100 GB free disk)

1. Install **Unreal Engine 5.5+** via Epic Games Launcher.
2. Open `unreal/MOSSY.uproject` and allow plugin activation (`HairStrands`, `ControlRig`, `IKRig`, `ChaosClothAsset`, `GLTFImporter`, `MetaSound`).
3. Run `Tools -> Execute Python Script -> unreal/Scripts/ue5_import_mossy.py`.
4. Open `blender/output/mossy.blend` in Blender 5.x, convert preview fur to Hair Curves if desired, and export as Alembic (`.abc`) with `Curves` enabled for Unreal Groom import.
5. Configure the `PhysicsAsset` capsules matching `MOSSY_METRICS` in `src/physics/CollisionWorld.ts`.
6. Paint **Chaos Cloth** Max Distance weights on `Scarf`, `Hoodie` hem, and `Beanie` pom-pom; enable backstop and capsule collision.
