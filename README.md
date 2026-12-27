# MOSSY — Interactive 3D Virtual Pet

**MOSSY** is a real-time, interactive 3D virtual pet built with **React 19 + TypeScript + Three.js (WebGL2) + Blender 5.3 asset pipeline + optional UE 5.5 import templates**.

![Mossy Live Studio](./docs/media/mossy_front.png)

## Highlights
- **Real-time GPU strand fur:** Up to **253,289 strands on High** (scalable Eco → Ultra), Kajiya-Kay / Marschner dual anisotropic specular lobes, backlit SSS halo, dynamic wind, inertia sway, **live hover/slide fur brushing**, body SDF pushout, and Blender groom guide curves.
- **Expressive clay-sculpted face & anatomy:** Two huge turquoise-iris eyes with glossy clearcoat corneas and dilating pupils, raised furry orange-brown eyebrows framed in plush green fur, matte cleft button nose, articulated wide smile with three rounded baby teeth and pillow tongue, baked-AO palms with radiating fingers, and chunky 3-toed feet.
- **True physics & collision:**
  - Volume-preserving soft-body squash/stretch + **6 simultaneous radial compression dimples** shared identically across body skin and fur strands.
  - Multi-ellipsoid torso SDF + arm/leg capsules + floor constraints (**hands never clip through stomach or eyes**, grounded alternating IK footsteps, and **full-body rotating backflip legs**).
  - **XPBD cloth simulation (NvCloth-style architecture):** 3 Gauss-Seidel constraint passes/substep, LRA tethers, diameter struts, self-collision, cuff rim ceiling, protruding eye+nose sphere collision, and cross-cloth separation driving the **velvet Santa cap (`SantaCapCloth`)**, scarf tails, hoodie drawstrings, party-hat tassel, and beanie pom-pom — plus smooth put-on / take-off wardrobe animations and temporary autonomous dress-up when no user outfit is locked.
- **Dedicated 3D particle systems:**
  - **Cry tears (`CryParticleSystem`):** Instanced glossy velocity-stretched teardrops arcing off both lower eye corners, sob mist shimmer puffs, floor splash micro-droplets, and expanding aqua puddle ripples.
  - **Soap bubbles (`BubbleParticleSystem`):** Iridescent clearcoat bubbles rising with sinusoidal drift, live eye-gaze tracking, and pop foley.
  - **Confetti cannon (`ConfettiParticleSystem`):** 140 instanced tumbling rainbow ribbons fluttering down with air drag and floor settling on Party, Dance, and Backflip landings.
- **Real eating physics:** Parabolic cookie toss arc, gaze tracking, hands catching/holding, 3 progressive bites with crunches, 18-piece floor-bouncing crumb physics, gulp rebound, and sparkles.
- **8 Fur Colors × 8 Independent Skin Tones** plus **10 Modular Outfits** (`Natural`, `Santa`, `Beanie`, `Scarf`, `Hoodie`, `Tee`, `Party`, `Specs`, `Kicks`, `Winter`).
- **BehaviorBrain & anti-spam poke escalation (`src/animation/BehaviorBrain.ts`):** Local deterministic combinatorial AI (**32 authored trained behaviors × 6 time-of-day profiles × 4 persistent bond tiers × 10 surface contexts × 8 touch zones × 4 poke stages**, `2,000+` addressable contextual outcomes, anti-repetition memory, and `35+` chat intents — *not a cloud LLM*). Spaced single clicks produce subtle squishes/rustles without spamming reactions on every click, while continuous rapid poking escalates `quiet (1–2) → notice (3–4) → annoyed (5–6) → meltdown (7+)` (rare cry burst + scared escape behind a real card).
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
| Poke / squeeze | Tap any body region — spaced taps give subtle squishes; continuous rapid poking escalates to annoyed warnings & rare crying/hiding! |
| Backflip | Double-tap Mossy or press `R` |
| Activities drawer | Top-right ✨ button or press `A` |
| Jump / Feed / Pet / Dance | `Space` / `F` / `P` / `D` |
| Bubbles / Party / Twirl / Sing | `B` / `T` / `G` / `S` |
| Wave / Laugh / Cry / Sleep | `W` / `L` / `C` / `Z` |
| Orbit / Zoom | Drag background / scroll or pinch |
| Chat commands | Bottom-right chat pill (`"dance"`, `"bubbles"`, `"party"`, `"backflip"`, `"sing"`, `"cry"`, `"cookie"`, `"sleep"`, `"boo"`) |

## Embed on Your Website (`#widget` Mode)

Host the built `dist/` folder (`2.65 MB`, or `~2.0 MB` bare widget since `wardrobe.glb` lazy-loads only when an outfit is used) on Vercel, Cloudflare Pages, Netlify, or GitHub Pages, then drop Mossy into any page with a **transparent iframe**:

```html
<iframe
  id="mossy-widget"
  src="https://your-site.com/mossy/?widget=1&color=Sky&quality=eco&density=0.7&greet=Hi!#widget"
  style="position:fixed;right:16px;bottom:16px;width:240px;height:260px;border:0;background:transparent;z-index:9999;"
  allow="autoplay"
  allowtransparency="true"
  title="Mossy"
></iframe>
```

See [examples/embed.html](./examples/embed.html) for a complete working demo with live `postMessage` controls:

![Transparent Widget Embed Demo](./docs/media/mossy_embed.png)

| URL Parameter | Values | Effect |
| :--- | :--- | :--- |
| `#widget` / `widget=1` | flag | Transparent background, hides Dock/HUD/floor/reflections, lazy-loads wardrobe |
| `color` | `Lime`, `Sky`, `Berry`, `Tangerine`, `Mint`, `Lavender`, `Gold`, `Coral` | Fur color |
| `skin` | `Match`, `Lime`, `Peach`, `Mint`, `Cream`, `Sky`, `Lavender`, `Cocoa` | Independent skin/paw tone |
| `outfit` | `none`, `santahat`, `beanie`, `scarf`, `tshirt`, `hoodie`, `partyhat`, `glasses`, `sneakers`, `winter` | Initial outfit |
| `quality` | `eco`, `balanced`, `high`, `ultra` | Quality preset (`eco` recommended for small corner widgets) |
| `density` | `0.45`–`1.25` | Fur strand density scale |
| `greet` | text or `0`/`none` | Custom greeting bubble (`#widget` defaults to silent) |
| `auto` | `0` / `1` | Toggle autonomous wandering |
| `spin` | `1` | Enable gentle turntable spin |
| `zoom` | `0.65`–`1.9` | Camera zoom (`1.35` recommended for tiny `120–160px` roaming boxes) |
| `theme` | `auto`, `light`, `dark` | Theme preference |

### Roaming Website Mascot (`mossy-roamer.js`)

Make a tiny **`148px`** (live resizable `96–280px`) Mossy walk, climb, hide, peek, and swing across your headings, cards, images, and slides with **one script tag** — **transparent iframe stays `pointer-events: none` everywhere except Mossy's unclipped 3D body**, so real website buttons underneath remain 100% clickable!

![Mossy Roaming Mascot perched on a headline](./docs/media/mossy_roam.png)

```html
<script
  src="https://your-site.com/mossy/mossy-roamer.js"
  data-mossy-src="https://your-site.com/mossy/"
  data-color="Lime"
  data-size="148"
  data-zoom="1.35"
  data-perch="h1, .card, img, .slide.active"
></script>
```

Try the interactive sample page at [examples/roam-demo.html](./examples/roam-demo.html) (includes Liquid Glass **Day/Night/Sunset/Ocean** switcher, **Style** wardrobe/color/skin/size popover, **Hide Top**, **Peek**, **Swing**, **Blend**, **Camo**, **Flip**) or control live via `window.MossyRoamer`:
- `MossyRoamer.goTo('#photo-1', 'sit')` — card-by-card ballistic jump & walk platformer physics (zero cross-screen teleporting!)
- `MossyRoamer.walkTo('#hero-title', 0.82)` — natural forward walking gait
- `MossyRoamer.climbText('#card-1 p', '#hero-title')` — turns around, hangs, climbs hand-over-hand, then turns back around smiling
- `MossyRoamer.peekBest()` / `MossyRoamer.peekCorner('left' | 'right')` / `MossyRoamer.hideTopBest()` — walks to card corner, steps down, and peeks behind **real cards/text only** using exact card-rect `polygon(evenodd, ...)` cutout occlusion (**any part of Mossy extending past a short or narrow card stays visible as it is!**)
- `MossyRoamer.popOut('Ta-da!')` — `0.42s` `easeOutBack` unhide pop-out animation with live cutout reveal, sparkles, wave & simultaneous GPU camo morph back to your chosen coat
- `MossyRoamer.swingBottom('.carousel', 0.5)` — hangs forward-facing from a card's bottom edge with raised fists & performs a damped pendulum swing before dropping cleanly
- `MossyRoamer.blendNow()` / `setChameleon(bool)` / `syncBg()` — exact surface & gradient/image color matching
- `MossyRoamer.setColor('Sky')` / `setSkinTone('Peach')` / `setOutfit('santahat')` / `setSize(180)` / `pause()` / `resume()` / `destroy()`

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
  animation/    # AnimationStateMachine (incl. peek, climb, swing), PersonalityAI, BehaviorBrain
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
