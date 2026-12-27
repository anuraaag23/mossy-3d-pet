# MOSSY — Interactive 3D Virtual Pet

**MOSSY** is a real-time, interactive 3D virtual pet built with **React 19 + TypeScript + Three.js (WebGL2) + Blender 5.3 asset pipeline + optional UE 5.5 import templates**.

![Mossy Live Studio](./docs/media/mossy_front.png)

## Highlights
- **Real-time GPU strand fur:** Up to **253,289 strands on High** (scalable Eco → Ultra), Kajiya-Kay / Marschner dual anisotropic specular lobes, backlit SSS halo, dynamic wind, inertia sway, **live hover/slide fur brushing**, body SDF pushout, and Blender groom guide curves.
- **Expressive clay-sculpted face & anatomy:** Two huge turquoise-iris eyes with glossy clearcoat corneas and dilating pupils, raised furry orange-brown eyebrows framed in plush green fur, matte cleft button nose, articulated wide smile with three rounded baby teeth and pillow tongue, baked-AO palms with radiating fingers, and chunky 3-toed feet.
- **True physics & collision:**
  - Volume-preserving soft-body squash/stretch + **6 simultaneous radial compression dimples** shared identically across body skin and fur strands.
  - Multi-ellipsoid torso SDF + arm/leg capsules + floor constraints (**hands never clip through stomach or eyes**, grounded alternating IK footsteps, and **full-body rotating backflip legs**).
  - **XPBD cloth simulation** driving scarf tails, hoodie drawstrings, party-hat tassel, and beanie pom-pom.
- **Dedicated 3D particle systems:**
  - **Cry tears (`CryParticleSystem`):** Instanced glossy velocity-stretched teardrops arcing off both lower eye corners, sob mist shimmer puffs, floor splash micro-droplets, and expanding aqua puddle ripples.
  - **Soap bubbles (`BubbleParticleSystem`):** Iridescent clearcoat bubbles rising with sinusoidal drift, live eye-gaze tracking, and pop foley.
  - **Confetti cannon (`ConfettiParticleSystem`):** 140 instanced tumbling rainbow ribbons fluttering down with air drag and floor settling on Party, Dance, and Backflip landings.
- **Real eating physics:** Parabolic cookie toss arc, gaze tracking, hands catching/holding, 3 progressive bites with crunches, 18-piece floor-bouncing crumb physics, gulp rebound, and sparkles.
- **8 Fur Colors × 8 Independent Skin Tones** plus **9 Modular Outfits** (`Natural`, `Scarf`, `Tee`, `Hoodie`, `Party`, `Beanie`, `Specs`, `Kicks`, `Winter`).
- **Apple iOS 27 Liquid Glass UI:** Minimal translucent dock with spring-stretch indicator, dual-mode ceramic-to-liquid toggles, **Activities Drawer**, Wardrobe & Settings sheets, adaptive light/dark theme, and live diagnostics.
- **Formant-synthesized Web Audio creature voice:** Independent **Master / Voice / SFX** buses covering happy chirps, giggles, laughs, crying, chewing crunches, gulps, purrs, sneezes, singing, dance beats, bubble pops, confetti cork pops, and flip whooshes.

## Demo Video (60 FPS) & Screenshots

https://github.com/user-attachments/assets/df604649-592a-457b-a5a5-3c4db1fe3f5a


[Watch / Download full 1280×720 60 FPS MP4 launch ad (`4.35 MB`: Wave → Seamless 8-Color Morph → Bubbles → Confetti Party → Backflip → Cry)](https://github.com/anuraaag23/mossy-3d-pet/releases/download/v1.0.0/mossy_demo.mp4)

### 8 Fur Color Variants (Seamless Real-Time GPU Morphing)

![Mossy 8 Color Variants Showcase](./docs/media/mossy_colors_showcase.png)

| Lime | Sky | Berry | Tangerine |
| :---: | :---: | :---: | :---: |
| ![Lime](./docs/media/colors/lime.png) | ![Sky](./docs/media/colors/sky.png) | ![Berry](./docs/media/colors/berry.png) | ![Tangerine](./docs/media/colors/tangerine.png) |

| Mint | Lavender | Gold | Coral |
| :---: | :---: | :---: | :---: |
| ![Mint](./docs/media/colors/mint.png) | ![Lavender](./docs/media/colors/lavender.png) | ![Gold](./docs/media/colors/gold.png) | ![Coral](./docs/media/colors/coral.png) |

### Feature & Action Screenshots

| Close-Up Face | Activities Drawer | Backflip |
| :---: | :---: | :---: |
| ![Close-Up Face](./docs/media/mossy_closeup.png) | ![Activities Drawer](./docs/media/mossy_activities.png) | ![Mid-Air Backflip](./docs/media/mossy_backflip.png) |

| Crying Particles | Bubbles | Confetti Party |
| :---: | :---: | :---: |
| ![Crying Particles](./docs/media/mossy_cry.png) | ![Bubbles](./docs/media/mossy_bubbles.png) | ![Party Confetti](./docs/media/mossy_party.png) |

## Quick Start

```bash
git clone https://github.com/anuraaag23/mossy-3d-pet.git
cd mossy-3d-pet
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

### Commands
- `npm run dev` — Start live Vite dev server
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm test` — Run Vitest unit tests (collision, soft-body, XPBD cloth, IK, toy physics, cry/bubble/confetti particle systems, AI, storage)
- `npm run build` — Typecheck + optimized production bundle (`dist/`)
- `npm run preview` — Preview production build locally

## Interaction & Shortcuts

| Action | Trigger |
| :--- | :--- |
| Pet / brush fur | Move cursor or gently rub across furry head, back, or belly |
| Poke / squeeze | Tap any body region (`5+` rapid pokes triggers rare crying!) |
| Backflip | Double-tap Mossy or press `R` |
| Activities drawer | Top-right ✨ button or press `A` |
| Jump / Feed / Pet / Dance | `Space` / `F` / `P` / `D` |
| Bubbles / Party / Twirl / Sing | `B` / `T` / `G` / `S` |
| Wave / Laugh / Cry / Sleep | `W` / `L` / `C` / `Z` |
| Orbit / Zoom | Drag background / scroll or pinch |
| Chat commands | Bottom-right chat pill (`"dance"`, `"bubbles"`, `"party"`, `"backflip"`, `"sing"`, `"cry"`, `"cookie"`, `"sleep"`, `"boo"`) |

## Blender 5.3 Asset Pipeline

```bash
blender --background --python blender/build_mossy.py
blender --background --python blender/build_wardrobe.py
blender --background --python blender/render_turntable.py
```

Outputs:
- `blender/output/mossy.blend` — Rigged character with shape keys
- `blender/output/mossy_wardrobe.blend` — Fitted modular wardrobe
- `public/models/mossy.glb` — Runtime body mesh
- `public/models/wardrobe.glb` — Runtime wardrobe meshes
- `public/models/mossy_guides.json` — Groom guide curves driving `FurEngine`

## Unreal Engine 5.5 Blueprint
See [unreal/README_UE5.md](./unreal/README_UE5.md) for the UE 5.5 tech evaluation (Chaos vs PhysX/NvCloth, Groom vs HairWorks) and import steps.

## Architecture

```text
src/
  animation/    # AnimationStateMachine (29 states), PersonalityAI
  audio/        # Web Audio formant voice & foley synthesizer
  core/         # Types, color/skin palettes, persistence, math helpers
  physics/      # CollisionWorld, SoftBodySim, XPBD ClothPatch, TwoBoneIK, ToyPhysics
  scene/        # MossyEngine, FurEngine, FaceRig, Cry/Bubble/Confetti particles,
                # StudioScene, StudioHDRI, PlanarReflector, WardrobeSystem, CameraRig
  ui/           # Dock, Hud, ActionsSheet, WardrobeSheet, SettingsSheet, Liquid Glass CSS/SVG
blender/        # Headless Blender 5.3 asset generators & preview renders
unreal/         # Optional UE 5.5 project & import templates
tests/          # Vitest deterministic physics, particle & AI tests
```

## License
[MIT](./LICENSE)
