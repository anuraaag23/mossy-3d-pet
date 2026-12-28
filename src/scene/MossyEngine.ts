import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  AppSettings,
  FloatingFx,
  FurColorName,
  HudSnapshot,
  MossyCommandApi,
  NeedsState,
  OutfitId,
  PersonalityTraits,
  PetAction,
  SkinToneName,
  TouchZone,
} from '../core/types';
import { FUR_PALETTES, QUALITY_PRESETS, SKIN_TONES } from '../core/types';
import { clamp, pick, rand, wrapAngle } from '../core/math';
import {
  clearPetStorage,
  loadBondStats,
  loadColor,
  loadNeeds,
  loadOutfit,
  loadSkinTone,
  loadTraits,
  saveBondStats,
  saveColor,
  saveNeeds,
  saveOutfit,
  saveSkinTone,
} from '../core/storage';
import { parseEmbedConfig } from '../core/embedConfig';
import { CollisionWorld, MOSSY_METRICS, sculptedFaceZ, type CapsuleProxy } from '../physics/CollisionWorld';
import { JumpPhysics, type JumpPhase } from '../physics/JumpPhysics';
import { SoftBodySim } from '../physics/SoftBody';
import { solveTwoBoneIK } from '../physics/TwoBoneIK';
import { ToyPhysics } from '../physics/ToyPhysics';
import { AnimationStateMachine } from '../animation/AnimationStateMachine';
import { BehaviorBrain, type BondStats } from '../animation/BehaviorBrain';
import { PersonalityAI, computeMoodLabel } from '../animation/PersonalityAI';
import { SoundEngine } from '../audio/SoundEngine';
import { createStudioScene, type StudioRig } from './StudioScene';
import { FurEngine, bodySurfacePointThree, type GroomGuideData } from './FurEngine';
import { FaceRig } from './FaceRig';
import { CryParticleSystem } from './CryParticleSystem';
import { BubbleParticleSystem } from './BubbleParticleSystem';
import { ConfettiParticleSystem } from './ConfettiParticleSystem';
import { createSkinPbrMaps, type PbrMapSet } from './PbrTextures';
import { CameraRig } from './CameraRig';
import { WardrobeSystem } from './WardrobeSystem';

interface ArmRig {
  side: -1 | 1;
  upper: THREE.Group;
  fore: THREE.Group;
  hand: THREE.Group;
  fingers: Array<{ a: THREE.Group; b: THREE.Group; offset: number }>;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  curl: number;
}

interface FootRig {
  side: -1 | 1;
  thigh: THREE.Group;
  shin: THREE.Group;
  foot: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  step: { t: number; from: THREE.Vector3; yaw: number } | null;
  shadow: THREE.Mesh;
}

interface PointerPress {
  sx: number;
  sy: number;
  x: number;
  y: number;
  startTime: number;
  mode: 'touch' | 'rub' | 'hold' | 'carry' | 'orbit' | 'ball';
  zone: TouchZone;
  localHit: THREE.Vector3;
  localNorm: THREE.Vector3;
  offset: THREE.Vector3;
  target: THREE.Vector3;
  shake: number;
  lastDir: number;
  fvx: number;
  fvy: number;
  rubAccum: number;
  wasPeeking?: boolean;
}

export interface EngineCallbacks {
  onHud: (snapshot: HudSnapshot) => void;
  onFx: (fx: FloatingFx) => void;
}

export class MossyEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: EngineCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly studio: StudioRig;
  private readonly cameraRig = new CameraRig();
  private readonly collision = new CollisionWorld();
  private readonly jumpPhysics = new JumpPhysics();
  private readonly softBody = new SoftBodySim();
  private readonly toyPhysics = new ToyPhysics(0.28);
  private readonly anim = new AnimationStateMachine();
  private readonly brain = new BehaviorBrain();
  private readonly ai = new PersonalityAI(this.brain);
  private bond: BondStats = loadBondStats();
  public readonly sound: SoundEngine;
  private readonly fur: FurEngine;
  private readonly face: FaceRig;
  private readonly cryFx: CryParticleSystem;
  private readonly bubbleFx: BubbleParticleSystem;
  private readonly confettiFx: ConfettiParticleSystem;
  private readonly cryEyeL = new THREE.Vector3();
  private readonly cryEyeR = new THREE.Vector3();
  private readonly wardrobe: WardrobeSystem;

  private readonly pet = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly tuftGroup = new THREE.Group();
  private readonly collisionDebugOverlay: THREE.Group;
  private readonly bodyMat: THREE.MeshPhysicalMaterial;
  private readonly limbUnderMat: THREE.MeshStandardMaterial;
  private readonly pawMat: THREE.MeshPhysicalMaterial;
  private readonly handMat: THREE.MeshPhysicalMaterial;
  private readonly nailMat: THREE.MeshPhysicalMaterial;
  private readonly limbCreaseMat: THREE.MeshStandardMaterial;
  private readonly skinPbr: PbrMapSet;

  private arms: [ArmRig, ArmRig];
  private feet: [FootRig, FootRig];
  private readonly zones: THREE.Mesh[] = [];
  private readonly cookieMesh: THREE.Group;
  private readonly crumbs: Array<{
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    spin: THREE.Vector3;
    life: number;
    maxLife: number;
    active: boolean;
  }> = [];
  private readonly landingPuffs: Array<{
    sprite: THREE.Sprite;
    vel: THREE.Vector3;
    life: number;
    maxLife: number;
    active: boolean;
  }> = [];
  private landingPuffTex: THREE.CanvasTexture | null = null;
  private bitesTaken = 0;
  private swallowedThisEat = false;
  private readonly toyMesh: THREE.Mesh;
  private readonly toyShadow: THREE.Mesh;

  private settings: AppSettings;
  private needs: NeedsState;
  private traits: PersonalityTraits;
  private furColor: FurColorName;
  private skinTone: SkinToneName;
  private outfit: OutfitId;
  private userOutfitLocked = false;
  private autoOutfitActive = false;
  private autoOutfitRevertAt = 0;
  private nextAutoOutfitAt = 10.5;
  private lastAutoOutfitId: OutfitId = 'none';
  private guides: GroomGuideData | null = null;
  private modelSource: 'blender-glb' | 'procedural-fallback' = 'procedural-fallback';
  private gpuRenderer = 'Unknown GPU';
  private bodyFurMesh: THREE.Mesh | null = null;

  // Live animation / action state
  private simTime = 0;
  private act: PetAction = 'idle';
  private actStart = 0;
  private actUntil = 0;
  private nextThinkAt = 4.2;
  private speech: string | null = null;
  private speechUntil = 0;
  private talkUntil = 0;
  private pos = new THREE.Vector3(0, 0, 0);
  private prevPos = new THREE.Vector3(0, 0, 0);
  private vel = new THREE.Vector3(0, 0, 0);
  private faceYaw = 0;
  private moveTarget = new THREE.Vector2(0, 0);
  private hasMoveTarget = false;
  private running = false;
  private kickState: { t: number; footIdx: number } | null = null;
  private sneezedThisAct = false;
  private bubbleWaveTimer = 0;
  private singNoteTimer = 0;
  private flipDirection: 1 | -1 = -1;
  private sway = new THREE.Vector3();
  private swayVel = new THREE.Vector3();
  private crouch = 0;
  private weightShift = 0;
  private leanPitch = 0;
  private gazeX = 0;
  private gazeY = 0;
  private lastZone: TouchZone | null = null;

  // Interaction state
  private raycaster = new THREE.Raycaster();
  private dragPlane = new THREE.Plane();
  private pointers = new Map<number, [number, number]>();
  private press: PointerPress | null = null;
  private pinchDist = 0;
  private lastTapTime = 0;
  private rightClickWindow: number[] = [];
  private lastCasualRightAt = -100;
  private tapTimestamps: number[] = [];
  private troubleTimestamps: number[] = [];
  private userPlayUntil = 0;
  private touchFurStrength = 0;
  private touchFurPos = new THREE.Vector3();
  private touchFurDir = new THREE.Vector3();
  private hoverHasPrev = false;
  private hoverPrevX = 0;
  private hoverPrevY = 0;
  private hoverSliding = false;
  private readonly tmpInvQuat = new THREE.Quaternion();
  private readonly tmpQuatA = new THREE.Quaternion();
  private readonly tmpQuatB = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  // Smooth real-time fur/skin color-morph state (zero cost when idle)
  private colorMorphActive = false;
  private readonly tgtBase = new THREE.Color();
  private readonly tgtDeep = new THREE.Color();
  private readonly tgtMid = new THREE.Color();
  private readonly tgtCream = new THREE.Color();
  private readonly tgtBelly = new THREE.Color();
  private readonly tgtSkin = new THREE.Color();
  private readonly tgtPaw = new THREE.Color();
  private readonly tgtUnder = new THREE.Color();
  private readonly curUnder = new THREE.Color();
  private readonly curSkin = new THREE.Color();
  private readonly curDeep = new THREE.Color();
  private readonly curBase = new THREE.Color();
  private readonly curCrease = new THREE.Color();
  private readonly curLimbUnder = new THREE.Color();
  private colorMorphBodyMesh: THREE.Mesh | null = null;
  private colorMorphFaceMask: Float32Array | null = null;
  private colorMorphMeshRef: THREE.BufferGeometry | null = null;
  private holdTick = 0;
  private zzzTimer = 0;
  private saveTimer = 0;
  private hudTimer = 0;
  private fxSeq = 1;
  private fpsSamples = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private currentFrameMs = 16.6;
  private lastFrameNow = performance.now();
  private rafId = 0;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private readonly isWidget: boolean;
  private readonly hostBubble: boolean;
  private lastHostSpeech = '';
  private lastWidgetHover = false;
  private lastHoverReleaseAt = -1;
  private roamFacing: -1 | 0 | 1 | 2 = 0; // 2 = turned around showing back (climbing text/cards)
  private roamWalking = false;
  private roamPeek: 'none' | 'top' | 'left' | 'right' = 'none';
  private roamGrab: 'none' | 'hang' | 'climb' | 'swing' | 'sideUpLeft' | 'sideUpRight' | 'sideDownLeft' | 'sideDownRight' = 'none';
  private roamSwingAngle = 0;
  private swingArmStretchL = 1;
  private swingArmStretchR = 1;
  private roamTurnSnapTimer = 0;
  private roamFallMood: 'none' | 'fall' | 'afterFall' | 'fear' = 'none';
  private fearTimer = 0;
  private afterFallTimer = 0;
  private afterFallDuration = 0.9;
  private lastFlipAngle = 0;
  private rightClickSeq = 0;
  private roamDragging = false;
  private roamDragTilt = 0;
  private roamDragLastSX = 0;
  private roamDragLastSY = 0;
  private roamStepTimer = 0;
  private customColorActive = false;
  private envLightActive = false;
  private envLightTarget = { r: 1, g: 1, b: 1, lum: 0.82 };
  private readonly envLightColor = new THREE.Color(1, 1, 1);
  private wardrobeLoaded = false;
  private wardrobeLoading: Promise<void> | null = null;
  private readonly initialGreetOverride: string | null | undefined;

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpInvRig = new THREE.Matrix4();
  public readonly api: MossyCommandApi;

  constructor(canvas: HTMLCanvasElement, initialSettings: AppSettings, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.settings = {
      ...initialSettings,
      audio: { ...initialSettings.audio },
      physics: { ...initialSettings.physics },
      rendering: { ...initialSettings.rendering },
    };
    const embed = parseEmbedConfig(window.location.search, window.location.hash);
    this.isWidget = embed.isWidget;
    this.hostBubble = Boolean(embed.hostBubble && this.isWidget);
    this.initialGreetOverride = embed.greet;
    if (this.isWidget) {
      document.documentElement.dataset['widget'] = 'true';
    } else {
      delete document.documentElement.dataset['widget'];
    }
    if (embed.quality) this.settings.quality = embed.quality;
    if (embed.density !== undefined) this.settings.furDensityScale = embed.density;
    if (embed.theme) this.settings.theme = embed.theme;
    if (embed.autoBehavior !== undefined) this.settings.autoBehavior = embed.autoBehavior;
    else if (this.isWidget) this.settings.autoBehavior = false;

    const loadedNeeds = loadNeeds();
    this.needs = loadedNeeds.needs;
    this.traits = loadTraits();
    this.furColor = embed.color ?? loadColor();
    this.skinTone = embed.skin ?? loadSkinTone();
    this.outfit = embed.outfit ?? (this.isWidget ? 'none' : loadOutfit());
    this.userOutfitLocked = this.outfit !== 'none';
    this.autoOutfitActive = false;
    this.nextAutoOutfitAt = rand(8.5, 14.0);
    if (embed.spin) this.cameraRig.spin = true;
    if (embed.zoom !== undefined) this.cameraRig.setInitialZoom(embed.zoom);

    const preset = QUALITY_PRESETS[this.settings.quality];

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: this.isWidget,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dprCap));
    this.renderer.shadowMap.enabled = true;
    // PCFShadowMap honors shadow.radius for true creamy soft penumbras (PCFSoftShadowMap ignores shadow.radius)
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Detect GPU name for diagnostics
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        this.gpuRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      }
    } catch {
      // Ignore extension errors
    }

    this.studio = createStudioScene(this.renderer, preset.shadowSize);
    if (this.isWidget) {
      // Disable distance fog in transparent widget mode so larger unclipped camera padding never washes Mossy pale
      this.studio.scene.fog = null;
    }
    this.sound = new SoundEngine(this.settings.audio);
    this.skinPbr = createSkinPbrMaps();
    const palette = FUR_PALETTES[this.furColor];

    this.pet.name = 'Mossy_Root';
    this.rig.name = 'Mossy_BodyRig';
    this.pet.add(this.rig);
    this.studio.scene.add(this.pet);

    // Build FurEngine, Body Undercoat, Tuft, and FaceRig
    this.fur = new FurEngine(this.softBody, palette, preset.furSegs);

    this.bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      normalMap: this.skinPbr.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: this.skinPbr.roughnessMap,
      roughness: 0.94,
      metalness: 0,
      sheen: 0.0,
      envMapIntensity: 0.08,
    });
    // Inject shared soft-body deformation (locked 0 across bare face) AND make furred undercoat 100% dead-matte
    // (zero specular/glossy skin glint peeking through back, side, or belly fur under rim light!)
    this.bodyMat.onBeforeCompile = (shader) => {
      shader.uniforms['uDeformPos'] = this.fur.uniforms.uDeformPos;
      shader.uniforms['uDeformDir'] = this.fur.uniforms.uDeformDir;
      shader.uniforms['uDeformParams'] = this.fur.uniforms.uDeformParams;
      shader.vertexShader =
        'varying float vUnderFur;\n' +
        SoftBodySim.glslDeformFunction() +
        '\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `vec3 softDisp = applySoftBody(position) - position;
           float faceLock = 1.0;
           if (position.z > 0.12) {
             float dEL = length(vec2((position.x + 0.278) / 0.43, (position.y - 0.34) / 0.445));
             float dER = length(vec2((position.x - 0.278) / 0.43, (position.y - 0.34) / 0.445));
             float dBr = length(vec2(position.x / 0.23, (position.y - 0.18) / 0.28));
             float dJ = length(vec2(position.x / 0.68, (position.y + 0.15) / 0.48));
             faceLock = smoothstep(0.98, 1.28, min(min(dEL, dER), min(dBr, dJ)));
           }
           vUnderFur = faceLock;
           vec3 transformed = position + softDisp * faceLock;`,
        );
      shader.fragmentShader =
        'varying float vUnderFur;\n' +
        shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             roughnessFactor = mix(roughnessFactor, 1.0, vUnderFur);`,
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
             reflectedLight.directSpecular *= (1.0 - vUnderFur);
             reflectedLight.indirectSpecular *= (1.0 - vUnderFur);`,
          );
    };

    const fallbackBody = this.buildOrganicBodyGeometry();
    const bodyMesh = new THREE.Mesh(fallbackBody, this.bodyMat);
    bodyMesh.name = 'Mossy_BodyMesh';
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.rig.add(bodyMesh);

    this.bodyFurMesh = this.fur.populateBodyFur(
      this.rig,
      Math.round(preset.bodyStrands * this.settings.furDensityScale),
      preset.clumpCount,
      null,
    );

    // Spiky orange-brown crown hair tuft seated prominently on top of lime crown fur
    this.tuftGroup.name = 'Mossy_CrownTuft';
    this.tuftGroup.position.set(0, MOSSY_METRICS.BODY_RY - 0.055, 0.06);
    this.rig.add(this.tuftGroup);
    this.fur.populateHeadTuft(this.tuftGroup, null);

    // Expressive face (enormous white eyes, turquoise iris, furry orange brows, nose, mouth, teeth, tongue)
    this.face = new FaceRig(this.rig, this.fur, this.skinPbr, palette);

    // Jointed limbs (short thick arms + 4 compact curled fingers; sturdy legs + 3 pillowy toes)
    // Inner core stays deeply matte & recessed completely inside 360° limb/joint fur domes.
    this.limbUnderMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.undercoat).multiplyScalar(0.76),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    this.pawMat = new THREE.MeshPhysicalMaterial({
      color: palette.paw,
      normalMap: this.skinPbr.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: this.skinPbr.roughnessMap,
      roughness: 0.74,
      metalness: 0.0,
      sheen: 0.06,
      sheenRoughness: 0.86,
      sheenColor: new THREE.Color(palette.cream),
      envMapIntensity: 0.16,
    });
    this.handMat = this.pawMat.clone();
    this.handMat.vertexColors = true;
    this.handMat.roughness = 0.72;
    this.handMat.sheen = 0.12;
    this.limbCreaseMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.skin).multiplyScalar(0.32),
      roughness: 0.90,
      envMapIntensity: 0.06,
    });
    this.nailMat = new THREE.MeshPhysicalMaterial({
      color: 0xf6ebd0,
      roughness: 0.2,
      clearcoat: 0.85,
      envMapIntensity: 0.55,
    });

    this.arms = [this.buildArm(-1), this.buildArm(1)];
    this.feet = [this.buildFoot(-1), this.buildFoot(1)];

    // Collision wireframe overlay for Settings -> Collision Debug
    this.collisionDebugOverlay = this.collision.createRigDebugOverlay();
    this.collisionDebugOverlay.visible = this.settings.physics.collisionDebug;
    this.rig.add(this.collisionDebugOverlay);

    // Wardrobe + XPBD Cloth system
    this.wardrobe = new WardrobeSystem(
      this.rig,
      this.studio.scene,
      this.feet[0].foot,
      this.feet[1].foot,
    );
    this.applyOutfitFurMasks(this.outfit);
    this.wardrobe.setOutfit(this.outfit);

    // Touch hit-zone proxies mapped to physical body regions
    this.registerTouchZones();

    // Props: Cookie treat + reusable 3D physics crumb pool + bouncy beach ball + 3D cry tear particle system
    this.cookieMesh = this.buildCookieProp();
    this.studio.scene.add(this.cookieMesh);
    this.initCookieCrumbPool();
    this.initLandingPuffPool();
    this.cryFx = new CryParticleSystem(this.studio.scene, MOSSY_METRICS.FLOOR_Y);
    this.bubbleFx = new BubbleParticleSystem(this.studio.scene, MOSSY_METRICS.FLOOR_Y);
    this.confettiFx = new ConfettiParticleSystem(this.studio.scene, MOSSY_METRICS.FLOOR_Y);
    this.applyPaletteAndSkin();

    const { ball, shadow } = this.buildToyBallProp();
    this.toyMesh = ball;
    this.toyShadow = shadow;
    this.studio.scene.add(ball, shadow);
    this.addZone('ball', this.toyMesh, 0.42, 0, 0, 0);

    // Resize handling
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.handleResize();

    // Apply initial theme
    this.applyTheme();

    // Pointer + wheel events
    this.bindEvents();

    // Public command API (compatible with legacy mossy-pet.html window.pet & postMessage)
    this.api = this.createApi();
    (window as unknown as { pet: MossyCommandApi }).pet = this.api;

    // Kick off async load of Blender-generated assets (mossy_guides.json, mossy.glb, wardrobe.glb)
    void this.loadBlenderAssets();

    // Context loss guard
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    // Welcome greeting (skipped by default in #widget unless ?greet=... is supplied)
    const backMsg = this.ai.welcomeBackLine(loadedNeeds.hoursAway, this.bond);
    const greetLine =
      this.initialGreetOverride !== undefined
        ? this.initialGreetOverride
        : this.isWidget
          ? null
          : (backMsg ?? 'Hi! Tap, pet, or squeeze me — try dressing me up too!');
    if (greetLine) {
      window.setTimeout(() => {
        if (!this.disposed) {
          this.say(greetLine, 4.8);
        }
      }, 220);
    }

    // Start frame loop
    this.lastFrameNow = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private async loadBlenderAssets(): Promise<void> {
    // Load Blender-exported groom guides
    try {
      const res = await fetch('/models/mossy_guides.json');
      if (res.ok) {
        this.guides = (await res.json()) as GroomGuideData;
        if (!this.disposed) {
          this.rebuildBodyFur();
        }
      }
    } catch {
      // Fallback deterministic grooming already active
    }

    // Verify Blender-exported base character GLB
    try {
      const gltf = await new GLTFLoader().loadAsync('/models/mossy.glb');
      const bodyObj = gltf.scene.getObjectByName('Mossy_Body');
      if (bodyObj instanceof THREE.Mesh && !this.disposed) {
        const existing = this.rig.getObjectByName('Mossy_BodyMesh');
        if (existing instanceof THREE.Mesh) {
          const geo = bodyObj.geometry.clone();
          // Match Mossy's slightly taller oval egg silhouette consistently with MOSSY_METRICS & FurEngine
          const sx = MOSSY_METRICS.BODY_RX / 1.06;
          const sy = MOSSY_METRICS.BODY_RY / 1.12;
          const posAttr = geo.attributes['position'] as THREE.BufferAttribute;
          for (let i = 0; i < posAttr.count; i++) {
            const nx = posAttr.getX(i) * sx;
            const ny = posAttr.getY(i) * sy;
            let nz = posAttr.getZ(i);
            if (nz > 0.14) {
              // Lock bare front face Z smoothly to exact sculptedFaceZ (wide 0.72..1.38 fade = ZERO step/gap seam at 60°/90°!)
              const dFace = Math.hypot(nx / 0.76, (ny - 0.14) / 0.70);
              if (dFace < 1.38) {
                const faceBlend = 1 - Math.pow(clamp((dFace - 0.72) / 0.66, 0, 1), 1.8);
                const targetZ = sculptedFaceZ(nx, ny, 0);
                nz = nz * (1 - faceBlend) + targetZ * faceBlend;
              }
              const dMouth = Math.hypot(nx / 0.58, (ny + 0.19) / 0.34);
              if (dMouth < 1.08) {
                const tM = clamp((1.08 - dMouth) / 0.22, 0, 1);
                nz -= tM * tM * (3 - 2 * tM) * 0.022;
              }
            }
            posAttr.setXYZ(i, nx, ny, nz);
          }
          const morphPos = geo.morphAttributes['position'];
          if (morphPos) {
            for (const mAttr of morphPos) {
              for (let i = 0; i < mAttr.count; i++) {
                mAttr.setXYZ(i, mAttr.getX(i) * sx, mAttr.getY(i) * sy, mAttr.getZ(i));
              }
            }
          }
          geo.computeVertexNormals();
          // Always apply our calibrated sRGB/palette undercoat vertex colors so the face
          // seamlessly matches Mossy's lime eyelids, lips, paws, and fur palette changes.
          this.applyUndercoatVertexColors(geo);
          existing.geometry.dispose();
          existing.geometry = geo;
          // Critical: initialize morphTargetInfluences for Blender shape keys (SmileWide, Surprised, CheekPuff, BellyBreath)
          existing.updateMorphTargets();
          this.modelSource = 'blender-glb';
        }
      }
    } catch {
      this.modelSource = 'procedural-fallback';
    }

    // Lazy-load Blender wardrobe immediately for full app or dressed widgets; skip 616 KB for bare corner widgets!
    if (!this.isWidget || this.outfit !== 'none') {
      await this.ensureWardrobeLoaded();
    }
  }

  private ensureWardrobeLoaded(): Promise<void> {
    if (this.wardrobeLoaded) return Promise.resolve();
    if (!this.wardrobeLoading) {
      this.wardrobeLoading = this.wardrobe.loadBlenderWardrobe('/models/wardrobe.glb').then(() => {
        this.wardrobeLoaded = true;
      });
    }
    return this.wardrobeLoading;
  }

  private applyUndercoatVertexColors(geo: THREE.BufferGeometry): void {
    const pos = geo.attributes['position'] as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const pal = FUR_PALETTES[this.furColor];
    const tone = SKIN_TONES[this.skinTone];
    const cSkin = new THREE.Color(tone.skin || pal.skin);
    const cBase = new THREE.Color(pal.base);
    const cDeep = new THREE.Color(pal.deep);
    const cUndercoat = new THREE.Color(pal.undercoat);
    const tmp = new THREE.Color();
    const furRoot = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      // Compute exact same oval bare-face mask as FurEngine.ts:
      // BRIGHT juicy lime ONLY on bare face; DEEP shadowy forest-olive undercoat EVERYWHERE under fur
      // so parting/touching/bouncing fur NEVER exposes a bright bald plastic body sphere!
      // Keep bright lime skin extending safely past the wider open face clearing (0 gray halo!)
      let faceMask = 0;
      if (z > 0.14) {
        const dEyeL = Math.hypot((x + 0.278) / 0.42, (y - 0.34) / 0.435);
        const dEyeR = Math.hypot((x - 0.278) / 0.42, (y - 0.34) / 0.435);
        const dBridge = Math.hypot(x / 0.22, (y - 0.18) / 0.27);
        const dJaw = Math.hypot(x / 0.65, (y + 0.15) / 0.46);
        const d = Math.min(Math.min(dEyeL, dEyeR), Math.min(dBridge, dJaw));
        const t = clamp((d - 0.96) / 0.26, 0, 1);
        faceMask = 1 - t * t * (3 - 2 * t);
      }

      furRoot.copy(cUndercoat).lerp(cDeep, clamp((0.35 - z) / 1.1, 0, 1) * 0.55);
      furRoot.lerp(cBase, clamp((y - 0.62) / 0.55, 0, 1) * 0.16);
      furRoot.multiplyScalar(0.46);

      tmp.copy(furRoot).lerp(cSkin, faceMask);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  private buildOrganicBodyGeometry(): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(1, 72, 56);
    const pos = geo.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const u = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const p = bodySurfacePointThree(u.x, u.y, u.z);
      if (p.z > 0.14) {
        const dMouth = Math.hypot(p.x / 0.58, (p.y + 0.19) / 0.34);
        if (dMouth < 1.08) {
          const tM = clamp((1.08 - dMouth) / 0.22, 0, 1);
          p.z -= tM * tM * (3 - 2 * tM) * 0.022;
        }
      }
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    geo.computeVertexNormals();
    this.applyUndercoatVertexColors(geo);
    return geo;
  }

  private makeLimbSegment(r0: number, r1: number, len: number, furCount: number, seed: number, maxT = 0.96): THREE.Group {
    const g = new THREE.Group();
    const isUpper = maxT >= 0.95;
    // Truncate lower limb inner cores well behind furry cuffs so dark core can NEVER peek out at wrists/ankles
    const cylLen = len * (isUpper ? 1.0 : Math.max(0.32, maxT - 0.14));
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r0 * 0.62, r1 * 0.62, cylLen, 16, 1), this.limbUnderMat);
    cyl.position.y = -cylLen / 2;
    cyl.castShadow = true;
    const proxCap = new THREE.Mesh(new THREE.SphereGeometry(r0 * 0.62, 16, 12), this.limbUnderMat);
    proxCap.castShadow = true;
    g.add(cyl, proxCap);
    if (isUpper) {
      const distCap = new THREE.Mesh(new THREE.SphereGeometry(r1 * 0.62, 16, 12), this.limbUnderMat);
      distCap.position.y = -len;
      distCap.castShadow = true;
      g.add(distCap);
    }
    const scale = this.settings.furDensityScale * (this.settings.quality === 'eco' ? 0.55 : 1.0);
    this.fur.populateLimbFur(g, r0, r1, len, Math.round(furCount * scale), seed, maxT);
    return g;
  }

  private buildArm(side: -1 | 1): ArmRig {
    const upper = this.makeLimbSegment(0.28, 0.24, MOSSY_METRICS.ARM_UPPER_LEN, 2600, side < 0 ? 41 : 42, 0.98);
    // Helper to bake soft organic clay AO directly onto hand/finger vertex colors (no floating dark bars!)
    const applyHandAO = (geo: THREE.BufferGeometry, aoFn: (vx: number, vy: number, vz: number) => number): void => {
      const pos = geo.attributes['position'] as THREE.BufferAttribute;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const ao = clamp(aoFn(pos.getX(i), pos.getY(i), pos.getZ(i)), 0.36, 1.0);
        // Slightly richer mossy-green tint in dark creases
        cols[i * 3] = ao * ao * 0.96 + ao * 0.04;
        cols[i * 3 + 1] = ao;
        cols[i * 3 + 2] = ao * ao * 0.85 + ao * 0.15;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    };

    // Smooth tapered wrist collar tucked snugly inside the forearm fur cuff (maxT=0.86 -> seamless exit, 0 gap!)
    const fore = this.makeLimbSegment(0.25, 0.23, MOSSY_METRICS.ARM_FORE_LEN, 3400, side < 0 ? 51 : 52, 0.86);
    const hand = new THREE.Group();
    hand.name = `Hand_${side < 0 ? 'L' : 'R'}`;

    const wristGeo = new THREE.SphereGeometry(0.185, 28, 20);
    applyHandAO(wristGeo, (_vx, vy) => 1.0 - clamp((vy - 0.04) / 0.16, 0, 1) * 0.22);
    const wristBridge = new THREE.Mesh(wristGeo, this.handMat);
    wristBridge.position.set(0.01 * side, 0.075, -0.008);
    wristBridge.scale.set(0.98, 1.05, 0.88);
    wristBridge.castShadow = true;
    wristBridge.receiveShadow = true;
    hand.add(wristBridge);

    // Single seamless high-res sculpted Pixar clay clenched fist (1 continuous mesh, ZERO pasted-on sausage spheres!).
    // Mirrors cleanly in hand-local space: u = +1 outer dorsal knuckles, u = -1 inner belly-facing curled fingers.
    const fistPivot = new THREE.Group();
    fistPivot.position.set(0.005 * side, -0.066, 0.026);
    fistPivot.rotation.set(0.06, -side * 0.22, -side * 0.16);
    hand.add(fistPivot);

    const smoothS = (e0: number, e1: number, x: number): number => {
      const t = clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };

    const fistGeo = new THREE.SphereGeometry(1, 76, 56);
    const fPos = fistGeo.attributes['position'] as THREE.BufferAttribute;
    const fCols = new Float32Array(fPos.count * 3);

    // Reference-exact plush pillowy clenched fist: 2/3 smooth rounded dorsal hand + 1/3 softly tucked curved finger cushions
    const grooves = [0.38, 0.10, -0.18, -0.45];
    const grooveWidths = [0.105, 0.088, 0.088, 0.082];
    const grooveDepths = [0.095, 0.068, 0.066, 0.056];
    const lobeCenters = [0.58, 0.24, -0.04, -0.315, -0.60];
    const lobeWidths = [0.21, 0.145, 0.148, 0.140, 0.150];
    const lobeHeights = [0.052, 0.062, 0.072, 0.060, 0.042];

    for (let i = 0; i < fPos.count; i++) {
      const nx = fPos.getX(i);
      const ny = fPos.getY(i);
      const nz = fPos.getZ(i);

      const u = nx * side; // +1 = outer smooth back of hand, -1 = inner curled fingers
      const v = ny;        // +1 = wrist / thumb top, -1 = pinky heel bottom
      const w = nz;        // +1 = front viewer-facing, -1 = rear back side

      // Plump pear/teardrop baby-fist silhouette
      const wProfile =
        0.94 +
        0.14 * Math.exp(-Math.pow((v + 0.04) / 0.62, 2)) -
        0.17 * clamp((v - 0.36) / 0.64, 0, 1) -
        0.13 * clamp((-v - 0.48) / 0.52, 0, 1);
      const dProfile = 0.90 + 0.12 * Math.exp(-Math.pow((v - 0.06) / 0.60, 2));

      let x = u * 0.245 * wProfile;
      let y = v * 0.270;
      let z = w * 0.218 * dProfile;

      // Gentle outward dorsal convexity curving smoothly into inner curled fingertips
      x += Math.exp(-Math.pow((v + 0.02) / 0.65, 2)) * 0.024;
      z -= Math.pow(Math.max(0, -u), 1.7) * 0.040;

      // Strong graceful radial fan curving down-inward toward Mossy's belly
      const vf = v + (0.14 - u) * 0.30;

      // Keep outer 60% dorsal back 100% smooth & unbroken; tuck carved finger cushions gently inward!
      const uMask = smoothS(0.24, -0.34, u);
      const wMask = smoothS(-0.22, 0.36, w);
      const sculptMask = uMask * wMask;

      // Soft round C-shaped valleys (no harsh grill/vent lines!)
      let grooveSum = 0;
      for (let g = 0; g < grooves.length; g++) {
        const gc = grooves[g]!;
        const gw = grooveWidths[g]!;
        const gd = grooveDepths[g]!;
        const dist = Math.abs(vf - gc);
        const valley = Math.exp(-Math.pow(dist / gw, 1.9)) * gd;
        grooveSum = Math.max(grooveSum, valley);
      }

      // Chubby pillowy baby-finger swells
      let lobeSum = 0;
      for (let l = 0; l < lobeCenters.length; l++) {
        const lc = lobeCenters[l]!;
        const lw = lobeWidths[l]!;
        const lh = lobeHeights[l]!;
        const swell = Math.exp(-Math.pow((vf - lc) / lw, 2.0)) * lh;
        lobeSum += swell;
      }

      // Subtle inner thumb-to-index crook pocket
      const crook =
        Math.exp(-Math.pow((u + 0.45) / 0.36, 2)) *
        Math.exp(-Math.pow((vf - 0.36) / 0.115, 2)) *
        smoothS(-0.1, 0.55, w) *
        0.055;

      // Smooth outer knuckle puff
      const knuckleArc =
        Math.exp(-Math.pow((u - 0.16) / 0.28, 2)) *
        Math.exp(-Math.pow((v + 0.02) / 0.54, 2)) *
        smoothS(0.05, 0.72, w) *
        0.028;

      const disp = (lobeSum - grooveSum - crook) * sculptMask + knuckleArc;
      const radScale = 1.0 + disp * 0.90;

      const frontPuff = lobeSum * sculptMask * 0.16;
      x *= radScale;
      y *= 1.0 + (lobeSum * 0.05 - grooveSum * 0.05) * sculptMask;
      z = z * radScale + frontPuff * 0.16;

      fPos.setXYZ(i, x * side, y, z);

      // Soft natural ambient occlusion (let real 3D geometry & soft studio lights carve the pillows!)
      const creaseAO = clamp((grooveSum * 1.95 + crook * 1.8) * sculptMask, 0, 0.32);
      const wristAO = clamp((v - 0.62) / 0.38, 0, 1) * 0.15;
      const underAO = clamp((-v - 0.56) / 0.44, 0, 1) * 0.14;
      const innerShadow = clamp((-u - 0.60) / 0.40, 0, 1) * smoothS(-0.4, 0.2, w) * 0.10;
      const ao = clamp(1.0 - creaseAO - wristAO - underAO - innerShadow, 0.58, 1.0);
      fCols[i * 3] = ao * ao * 0.95 + ao * 0.05;
      fCols[i * 3 + 1] = ao;
      fCols[i * 3 + 2] = ao * ao * 0.84 + ao * 0.16;
    }
    fistGeo.setAttribute('color', new THREE.BufferAttribute(fCols, 3));
    fistGeo.computeVertexNormals();

    const fistMesh = new THREE.Mesh(fistGeo, this.handMat);
    fistMesh.name = `FistSculpt_${side < 0 ? 'L' : 'R'}`;
    fistMesh.castShadow = true;
    fistMesh.receiveShadow = true;
    fistPivot.add(fistMesh);

    // Lightweight rig stub keeps ArmRig interface compatible while flexing the sculpted fist subtly in tick()
    const fingers = [{ a: fistPivot, b: fistMesh as unknown as THREE.Group, offset: 0 }];

    this.rig.add(upper, fore, hand);
    return {
      side,
      upper,
      fore,
      hand,
      fingers,
      pos: new THREE.Vector3(1.04 * side, -0.72, 0.54),
      vel: new THREE.Vector3(),
      curl: 0.88,
    };
  }

  private buildFoot(side: -1 | 1): FootRig {
    const thigh = this.makeLimbSegment(0.28, 0.24, MOSSY_METRICS.LEG_UPPER_LEN, 2600, side < 0 ? 61 : 62, 0.98);
    // Shin ankle cuff ends cleanly above the brioche toes (maxT=0.70) so fur NEVER pokes into or below the feet!
    const shin = this.makeLimbSegment(0.25, 0.21, MOSSY_METRICS.LEG_LOWER_LEN, 2400, side < 0 ? 71 : 72, 0.70);
    const foot = new THREE.Group();
    foot.name = `Foot_${side < 0 ? 'L' : 'R'}`;

    // Snug rear heel/ankle bridge tucked seamlessly up inside the higher ankle fur cuff (0 dark gap!)
    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.215, 24, 18), this.pawMat);
    heel.position.set(0, 0.032, -0.025);
    heel.scale.set(1.08, 0.82, 0.94);
    heel.castShadow = true;
    heel.receiveShadow = true;
    foot.add(heel);

    // Reference-accurate 3-lobed fresh-baked brioche pillowy foot:
    // 3 plump, wide teardrop toes pressed tightly together with flattened soles grounded on the floor.
    const makeBriocheToe = (radius: number, sx: number, sy: number, sz: number): THREE.BufferGeometry => {
      const geo = new THREE.SphereGeometry(radius, 28, 22);
      const pos = geo.attributes['position'] as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) * sx;
        let vy = pos.getY(i) * sy;
        const vz = pos.getZ(i) * sz;
        if (vy < -radius * sy * 0.56) {
          vy = -radius * sy * 0.56 + (vy + radius * sy * 0.56) * 0.12;
        }
        const widen = vz > 0 ? 1.0 + (vz / (radius * sz)) * 0.12 : 1.0 + (vz / (radius * sz)) * 0.18;
        pos.setXYZ(i, vx * widen, vy, vz);
      }
      geo.computeVertexNormals();
      return geo;
    };

    const toeSpecs = [
      { x: -0.168, z: 0.172, rotY: -0.10, r: 0.176, sx: 0.90, sy: 1.00, sz: 1.48 },
      { x: 0.0,    z: 0.202, rotY:  0.0,  r: 0.184, sx: 0.92, sy: 1.04, sz: 1.54 },
      { x:  0.168, z: 0.172, rotY:  0.10, r: 0.176, sx: 0.90, sy: 1.00, sz: 1.48 },
    ];
    toeSpecs.forEach((ts) => {
      const toe = new THREE.Mesh(makeBriocheToe(ts.r, ts.sx, ts.sy, ts.sz), this.pawMat);
      toe.position.set(ts.x, -0.045, ts.z);
      toe.rotation.y = ts.rotY;
      toe.castShadow = true;
      toe.receiveShadow = true;
      foot.add(toe);
    });

    // Subtle soft vertical dark-olive crease grooves tucked strictly inside the 2 inter-toe valleys
    [-0.084, 0.084].forEach((gx) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(gx, 0.045, 0.07),
        new THREE.Vector3(gx * 1.06, 0.062, 0.25),
        new THREE.Vector3(gx * 1.12, -0.042, 0.38),
      ]);
      const gMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.011, 8, false), this.limbCreaseMat);
      foot.add(gMesh);
    });

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.96, 0.96),
      this.studio.contactShadow.material,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = MOSSY_METRICS.FLOOR_Y + 0.005;

    this.studio.scene.add(thigh, shin, foot, shadow);
    return {
      side,
      thigh,
      shin,
      foot,
      pos: new THREE.Vector3(0.45 * side, MOSSY_METRICS.FLOOR_Y + MOSSY_METRICS.ANKLE_HEIGHT, 0.14),
      vel: new THREE.Vector3(),
      yaw: 0,
      step: null,
      shadow,
    };
  }

  private addZone(
    zone: TouchZone,
    parent: THREE.Object3D,
    r: number,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial());
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.visible = false;
    m.userData['zone'] = zone;
    parent.add(m);
    this.zones.push(m);
  }

  private registerTouchZones(): void {
    this.addZone('body', this.rig, 1.15, 0, 0, 0, MOSSY_METRICS.BODY_RX, MOSSY_METRICS.BODY_RY, MOSSY_METRICS.BODY_RZ);
    // Keep head & stomach zones strictly in the FURRY crown & belly (never overlapping brows, eyes, mouth, or chin!)
    this.addZone('head', this.rig, 0.62, 0, 0.86, 0.02, 1.25, 0.58, 1.05);
    this.addZone('stomach', this.rig, 0.44, 0, -0.78, 0.68, 1.25, 0.62, 0.65);
    this.addZone('nose', this.rig, 0.18, 0, MOSSY_METRICS.NOSE_Y, 1.05);
    this.face.eyes.forEach((e) => this.addZone('eye', e.root, 0.34, 0, 0, 0.14));
    this.arms.forEach((a) => this.addZone('hand', a.hand, 0.28, 0, -0.14, 0));
    this.feet.forEach((f) => this.addZone('foot', f.foot, 0.35, 0, 0, 0.1));
  }

  private isOnBareFaceOrFeature(zone: TouchZone, localPoint: THREE.Vector3): boolean {
    if (zone === 'eye' || zone === 'nose') return true;
    if (localPoint.z > 0.14) {
      const dEL = Math.hypot((localPoint.x + 0.278) / 0.44, (localPoint.y - 0.34) / 0.455);
      const dER = Math.hypot((localPoint.x - 0.278) / 0.44, (localPoint.y - 0.34) / 0.455);
      const dBr = Math.hypot(localPoint.x / 0.24, (localPoint.y - 0.18) / 0.29);
      const dJaw = Math.hypot(localPoint.x / 0.68, (localPoint.y + 0.15) / 0.48);
      if (Math.min(Math.min(dEL, dER), Math.min(dBr, dJaw)) < 1.04) return true;
    }
    return false;
  }

  private buildCookieProp(): THREE.Group {
    const g = new THREE.Group();
    const dough = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 24, 18),
      new THREE.MeshStandardMaterial({ color: 0xd59748, roughness: 0.88 }),
    );
    dough.scale.set(1, 1, 0.42);
    dough.castShadow = true;
    g.add(dough);
    const chipMat = new THREE.MeshStandardMaterial({ color: 0x432010, roughness: 0.42 });
    [
      [-0.08, 0.05],
      [0.09, 0.07],
      [0.01, -0.09],
      [-0.09, -0.07],
      [0.1, -0.05],
    ].forEach(([cx, cy]) => {
      const chip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), chipMat);
      chip.position.set(cx!, cy!, 0.095);
      g.add(chip);
    });
    g.visible = false;
    return g;
  }

  private initCookieCrumbPool(): void {
    const doughMat = new THREE.MeshStandardMaterial({ color: 0xd99b43, roughness: 0.88 });
    const chipMat = new THREE.MeshStandardMaterial({ color: 0x3b1b0e, roughness: 0.48 });
    const crumbGeo = new THREE.DodecahedronGeometry(0.034, 0);
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(crumbGeo, i % 3 === 0 ? chipMat : doughMat);
      mesh.castShadow = true;
      mesh.visible = false;
      this.studio.scene.add(mesh);
      this.crumbs.push({
        mesh,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        life: 0,
        maxLife: 1.2,
        active: false,
      });
    }
  }

  private spawnCookieCrumbs(origin: THREE.Vector3, count: number): void {
    let spawned = 0;
    const fwX = Math.sin(this.faceYaw);
    const fwZ = Math.cos(this.faceYaw);
    const rtX = Math.cos(this.faceYaw);
    const rtZ = -Math.sin(this.faceYaw);
    for (const c of this.crumbs) {
      if (c.active) continue;
      c.active = true;
      c.life = 0;
      c.maxLife = rand(0.95, 1.55);
      c.mesh.visible = true;
      c.mesh.scale.setScalar(rand(0.65, 1.25));
      c.mesh.position.set(
        origin.x + rand(-0.14, 0.14),
        origin.y + rand(-0.08, 0.08),
        origin.z + rand(-0.06, 0.08),
      );
      const sideVel = rand(-1.6, 1.6);
      const fwdVel = rand(0.8, 2.3);
      c.vel.set(
        fwX * fwdVel + rtX * sideVel,
        rand(1.2, 2.8),
        fwZ * fwdVel + rtZ * sideVel,
      );
      c.spin.set(rand(-10, 10), rand(-10, 10), rand(-10, 10));
      spawned++;
      if (spawned >= count) break;
    }
  }

  private buildToyBallProp(): { ball: THREE.Mesh; shadow: THREE.Mesh } {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ['#ff594d', '#fff8eb', '#ffb92e', '#fff8eb', '#3b82f6', '#fff8eb'].forEach((hex, i) => {
      ctx.fillStyle = hex;
      ctx.fillRect((i * 256) / 6, 0, 44, 128);
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.2,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.7,
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(this.toyPhysics.ball.radius, 32, 24), mat);
    ball.castShadow = true;
    ball.visible = false;

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.86),
      this.studio.contactShadow.material,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = MOSSY_METRICS.FLOOR_Y + 0.006;
    shadow.visible = false;
    return { ball, shadow };
  }

  private rebuildBodyFur(): void {
    if (this.bodyFurMesh) {
      this.rig.remove(this.bodyFurMesh);
      this.fur.removeMesh(this.bodyFurMesh);
      this.bodyFurMesh = null;
    }
    const preset = QUALITY_PRESETS[this.settings.quality];
    this.bodyFurMesh = this.fur.populateBodyFur(
      this.rig,
      Math.round(preset.bodyStrands * this.settings.furDensityScale),
      preset.clumpCount,
      this.guides,
    );
  }

  public applySettings(next: AppSettings): void {
    const prevQuality = this.settings.quality;
    const prevDensity = this.settings.furDensityScale;
    const prevTheme = this.settings.theme;

    this.settings = {
      ...next,
      audio: { ...next.audio },
      physics: { ...next.physics },
      rendering: { ...next.rendering },
    };
    this.sound.updateSettings(this.settings.audio);
    this.collisionDebugOverlay.visible = this.settings.physics.collisionDebug;
    this.studio.setHdriIntensity(this.settings.rendering.hdriIntensity);
    this.syncReflectorConfig();

    if (prevTheme !== this.settings.theme) {
      this.applyTheme();
    }
    if (prevQuality !== this.settings.quality || Math.abs(prevDensity - this.settings.furDensityScale) > 0.04) {
      const preset = QUALITY_PRESETS[this.settings.quality];
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dprCap));
      this.studio.setShadowQuality(preset.shadowSize, this.settings.rendering.softShadows);
      this.fur.setSegments(preset.furSegs);
      this.rebuildBodyFur();
    } else {
      this.studio.setShadowQuality(QUALITY_PRESETS[this.settings.quality].shadowSize, this.settings.rendering.softShadows);
    }
  }

  private getReflectionScale(): number {
    if (!this.settings.rendering.planarReflections || this.isWidget) return 0;
    const map = { eco: 0, balanced: 0.5, high: 0.75, ultra: 1.0 };
    return map[this.settings.quality];
  }

  private syncReflectorConfig(): void {
    const scale = this.getReflectionScale();
    const w = this.canvas.clientWidth || 800;
    const h = this.canvas.clientHeight || 600;
    this.studio.reflector.configure(
      scale > 0,
      scale,
      this.settings.rendering.reflectionStrength,
      w,
      h,
    );
  }

  private isDarkMode(): boolean {
    if (this.settings.theme === 'dark') return true;
    if (this.settings.theme === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  }

  public applyTheme(): void {
    const dark = this.isDarkMode();
    document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
    if (!this.isWidget) {
      this.studio.setTheme(this.renderer, dark);
      this.studio.setHdriIntensity(this.settings.rendering.hdriIntensity);
      this.syncReflectorConfig();
    } else {
      this.renderer.setClearColor(0x000000, 0);
      this.studio.scene.background = null;
      this.studio.scene.fog = null;
      this.studio.floorShadowPlane.visible = false;
      this.studio.shadowReceiver.visible = false;
      this.studio.reflector.mesh.visible = false;
      this.studio.cyclorama.visible = false;
    }
    this.fur.uniforms.uBrightness.value = dark ? 1.06 : 0.96;
  }

  public toggleSpin(): boolean {
    this.cameraRig.spin = !this.cameraRig.spin;
    this.sound.playUiTick();
    return this.cameraRig.spin;
  }

  public resetCamera(): void {
    this.cameraRig.focusPreset('reset', this.faceYaw);
    this.sound.playUiTick();
  }

  public focusFace(): void {
    this.cameraRig.focusPreset('face', this.faceYaw);
    this.sound.playUiTick();
  }

  public resetPet(): void {
    clearPetStorage();
    this.needs = { hunger: 0.22, energy: 0.88, fun: 0.74, love: 0.68 };
    this.skinTone = 'Match';
    saveSkinTone('Match');
    this.setColor('Lime');
    this.setOutfit('none');
    this.pos.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.cameraRig.focusPreset('reset');
    this.startAction('wave', 2.2);
    this.say('Fresh start! Hi again!', 3);
  }

  private syncColorTargets(): void {
    const pal = FUR_PALETTES[this.furColor];
    const tone = SKIN_TONES[this.skinTone];
    this.tgtBase.set(pal.base);
    this.tgtDeep.set(pal.deep);
    this.tgtMid.set(pal.mid);
    this.tgtCream.set(pal.cream);
    this.tgtBelly.set(pal.bellyTint);
    this.tgtSkin.set(tone.skin || pal.skin);
    this.tgtPaw.set(tone.paw || pal.paw);
    this.tgtUnder.set(pal.undercoat);
  }

  private ensureBodyFaceMask(geo: THREE.BufferGeometry): Float32Array {
    if (this.colorMorphMeshRef === geo && this.colorMorphFaceMask) {
      return this.colorMorphFaceMask;
    }
    const pos = geo.attributes['position'] as THREE.BufferAttribute;
    const mask = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      let faceMask = 0;
      if (z > 0.14) {
        const dEyeL = Math.hypot((x + 0.278) / 0.42, (y - 0.34) / 0.435);
        const dEyeR = Math.hypot((x - 0.278) / 0.42, (y - 0.34) / 0.435);
        const dBridge = Math.hypot(x / 0.22, (y - 0.18) / 0.27);
        const dJaw = Math.hypot(x / 0.65, (y + 0.15) / 0.46);
        const d = Math.min(Math.min(dEyeL, dEyeR), Math.min(dBridge, dJaw));
        const t = clamp((d - 0.96) / 0.26, 0, 1);
        faceMask = 1 - t * t * (3 - 2 * t);
      }
      mask[i] = faceMask;
    }
    this.colorMorphMeshRef = geo;
    this.colorMorphFaceMask = mask;
    return mask;
  }

  private stepBodyUndercoatColors(skinCol: THREE.Color, baseCol: THREE.Color, deepCol: THREE.Color, underCol: THREE.Color): void {
    if (!this.colorMorphBodyMesh) {
      const obj = this.rig.getObjectByName('Mossy_BodyMesh');
      if (obj instanceof THREE.Mesh) this.colorMorphBodyMesh = obj;
    }
    const bodyMesh = this.colorMorphBodyMesh;
    if (!bodyMesh) return;
    const geo = bodyMesh.geometry;
    const colAttr = geo.attributes['color'] as THREE.BufferAttribute | undefined;
    const pos = geo.attributes['position'] as THREE.BufferAttribute;
    if (!colAttr) {
      this.applyUndercoatVertexColors(geo);
      return;
    }
    const mask = this.ensureBodyFaceMask(geo);
    const tmp = new THREE.Color();
    const furRoot = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      furRoot.copy(underCol).lerp(deepCol, clamp((0.35 - z) / 1.1, 0, 1) * 0.55);
      furRoot.lerp(baseCol, clamp((y - 0.62) / 0.55, 0, 1) * 0.16);
      furRoot.multiplyScalar(0.46);
      tmp.copy(furRoot).lerp(skinCol, mask[i] ?? 0);
      colAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    colAttr.needsUpdate = true;
  }

  private applyPaletteAndSkin(): void {
    const pal = FUR_PALETTES[this.furColor];
    const tone = SKIN_TONES[this.skinTone];
    const skinHex = tone.skin || pal.skin;
    const pawHex = tone.paw || pal.paw;
    this.syncColorTargets();
    this.curBase.copy(this.tgtBase);
    this.curDeep.copy(this.tgtDeep);
    this.curUnder.copy(this.tgtUnder);
    this.curSkin.copy(this.tgtSkin);
    this.colorMorphActive = false;
    this.fur.setPalette(pal);
    this.face.setPalette(pal, skinHex);
    this.limbUnderMat.color.set(pal.undercoat).multiplyScalar(0.76);
    this.pawMat.color.set(pawHex);
    this.pawMat.sheenColor.set(pal.cream);
    this.handMat.color.set(pawHex);
    this.handMat.sheenColor.set(pal.cream);
    this.bodyMat.sheenColor.set(pal.cream);
    this.limbCreaseMat.color.set(skinHex).multiplyScalar(0.32);
    const bodyMesh = this.rig.getObjectByName('Mossy_BodyMesh');
    if (bodyMesh instanceof THREE.Mesh) {
      this.colorMorphBodyMesh = bodyMesh;
      this.applyUndercoatVertexColors(bodyMesh.geometry);
    }
  }

  public setColor(name: FurColorName): void {
    this.customColorActive = false;
    this.furColor = name;
    saveColor(name);
    this.syncColorTargets();
    this.colorMorphActive = true;
    this.hudTimer = 0;
    this.softBody.addSquashVelocity(2.2);
    this.sound.playUiTick();
  }

  /** Smoothly morphs Mossy's fur, face clay, lips, hands, feet & undercoat to match the EXACT sampled surface color. */
  public setCustomColor(hex: string): void {
    const baseCol = new THREE.Color(hex);
    const hsl = { h: 0, s: 0, l: 0 };
    baseCol.getHSL(hsl);
    // Preserve exact sampled hue & true neutrals (zero fake tint on white/gray/warm-cream cards)
    const lExact = clamp(hsl.l, 0.08, 0.94);
    const sExact = clamp(hsl.s, 0.0, 0.96);
    this.tgtBase.setHSL(hsl.h, sExact, lExact);
    this.tgtDeep.setHSL(hsl.h, clamp(sExact * 1.02, 0.0, 0.96), clamp(lExact * 0.80, 0.06, 0.86));
    this.tgtMid.setHSL(hsl.h, sExact, clamp(lExact * 0.94, 0.07, 0.92));
    this.tgtCream.setHSL(hsl.h, clamp(sExact * 0.72, 0.0, 0.85), clamp(lExact + 0.08, 0.16, 0.97));
    this.tgtBelly.setHSL(hsl.h, clamp(sExact * 0.85, 0.0, 0.90), clamp(lExact + 0.04, 0.12, 0.95));
    this.tgtSkin.setHSL(hsl.h, clamp(sExact * 0.82, 0.0, 0.90), clamp(lExact + 0.05, 0.12, 0.95));
    this.tgtPaw.setHSL(hsl.h, clamp(sExact * 0.85, 0.0, 0.92), clamp(lExact + 0.03, 0.10, 0.94));
    this.tgtUnder.setHSL(hsl.h, clamp(sExact * 1.02, 0.0, 0.96), clamp(lExact * 0.68, 0.05, 0.78));
    this.customColorActive = true;
    this.colorMorphActive = true;
    this.hudTimer = 0;
    this.softBody.addSquashVelocity(1.5);
  }

  public setSkinTone(name: SkinToneName): void {
    this.customColorActive = false;
    this.skinTone = name;
    saveSkinTone(name);
    this.syncColorTargets();
    this.colorMorphActive = true;
    this.hudTimer = 0;
    this.softBody.addSquashVelocity(1.8);
    this.sound.playUiTick();
  }

  private applyOutfitFurMasks(id: OutfitId): void {
    const isWinter = id === 'winter';
    const hasBeanie = id === 'beanie' || id === 'santahat' || isWinter;
    const hasScarf = id === 'scarf' || isWinter;
    const hasTorso = id === 'tshirt' || id === 'hoodie';
    this.fur.uniforms.uFurTrimHat.value = hasBeanie ? 1.0 : 0.0;
    this.fur.uniforms.uFurTrimScarf.value = hasScarf ? 1.0 : 0.0;
    this.fur.uniforms.uFurTrimTorso.value = hasTorso ? 1.0 : 0.0;
    // Tuck orange-brown crown tuft neatly inside the beanie dome when worn
    this.tuftGroup.visible = !hasBeanie;
  }

  private applyVisualOutfit(id: OutfitId, animate: boolean, isAuto = false): void {
    this.outfit = id;
    if (id !== 'none') {
      void this.ensureWardrobeLoaded();
    }
    this.hudTimer = 0;
    if (id !== 'none') {
      this.applyOutfitFurMasks(id);
      this.wardrobe.setOutfit(id, animate);
      this.softBody.addSquashVelocity(animate ? 3.8 : 1.8);
      if (animate) {
        this.sound.playUiTick();
        this.emitFx('✨', '#fde047', 4);
      }
      if (this.act === 'idle' && !this.roamWalking && this.roamPeek === 'none') {
        this.startAction('giggle', 1.25);
      }
      if (Math.random() < (isAuto ? 0.62 : 0.72)) {
        this.say(
          isAuto
            ? pick(['Trying this on!', 'Ooh, fashion time!', 'Fancy fit!'])
            : pick(['Fancy!', 'Ooh, how do I look?', 'So cozy!']),
          1.9,
        );
      }
    } else {
      this.wardrobe.setOutfit('none', animate, () => {
        this.applyOutfitFurMasks('none');
      });
      this.softBody.addSquashVelocity(animate ? 2.4 : 1.4);
      if (animate) this.sound.playUiTick();
      if (isAuto && Math.random() < 0.55) {
        this.say(pick(['Back to comfy fluff!', 'All cozy again!']), 1.7);
      }
    }
    if (this.hostBubble && window.parent !== window) {
      window.parent.postMessage({ mossyEvent: 'autoOutfit', outfit: id, auto: isAuto }, '*');
    }
  }

  public setOutfit(id: OutfitId): void {
    saveOutfit(id);
    this.autoOutfitActive = false;
    this.autoOutfitRevertAt = 0;
    if (id !== 'none') {
      this.userOutfitLocked = true;
    } else {
      this.userOutfitLocked = false;
      this.nextAutoOutfitAt = this.simTime + rand(8.0, 13.5);
    }
    this.applyVisualOutfit(id, true, false);
  }

  private tryAutoOutfit(forceNow = false): boolean {
    if (this.userOutfitLocked || this.autoOutfitActive) return false;
    if (this.roamPeek !== 'none' || this.customColorActive) return false;
    if (!forceNow && this.act === 'sleep') return false;
    const pool: OutfitId[] = [
      'santahat',
      'beanie',
      'scarf',
      'hoodie',
      'tshirt',
      'partyhat',
      'glasses',
      'sneakers',
      'winter',
    ].filter((x) => x !== this.lastAutoOutfitId) as OutfitId[];
    const chosen = pick(pool);
    this.lastAutoOutfitId = chosen;
    this.autoOutfitActive = true;
    this.autoOutfitRevertAt = this.simTime + rand(5.2, 7.6);
    this.applyVisualOutfit(chosen, true, true);
    return true;
  }

  private need(k: keyof NeedsState, delta: number): void {
    this.needs[k] = clamp(this.needs[k] + delta, 0, 1);
  }

  private startAction(a: PetAction, duration: number): void {
    this.act = a;
    this.actStart = this.simTime;
    this.actUntil = this.simTime + duration;
    this.nextThinkAt = this.actUntil + rand(1.1, 2.2);
    this.hudTimer = 0;
    this.cookieMesh.visible = a === 'eat';
    this.sneezedThisAct = false;
    if (a === 'eat') {
      this.bitesTaken = 0;
      this.swallowedThisEat = false;
      this.cookieMesh.scale.setScalar(1.0);
    }
  }

  private say(text: string, sec?: number): void {
    const clean = String(text).slice(0, 160);
    if (!clean) {
      this.speech = null;
      this.speechUntil = 0;
      this.talkUntil = 0;
      return;
    }
    this.speech = clean;
    this.speechUntil = this.simTime + (sec ?? 2.2 + clean.length * 0.048);
    this.talkUntil = this.simTime + Math.min(2.1, clean.length * 0.042);
    this.sound.playTalk(clean.length);
  }

  private emitFx(symbol: string, color: string, count = 3): void {
    for (let i = 0; i < count; i++) {
      const sp = this.projectToScreen(
        this.tmpVecA.set(this.pos.x + rand(-0.7, 0.7), this.pos.y + rand(0.35, 1.25), this.pos.z + 0.55),
      );
      this.callbacks.onFx({
        id: this.fxSeq++,
        symbol,
        color,
        x: sp.x,
        y: sp.y,
        dx: rand(-34, 34),
      });
    }
  }

  private projectToScreen(worldPos: THREE.Vector3): { x: number; y: number } {
    const p = worldPos.clone().project(this.studio.camera);
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
  }

  private wake(quiet = false): void {
    if (this.act === 'sleep') {
      this.startAction('idle', 0);
      this.softBody.addSquashVelocity(3.0);
      if (!quiet) {
        this.sound.playYawn();
        this.say(pick(['*yawn* Hi! I dreamt of cookies.', 'Ooh, morning already?']), 2.6);
      }
    }
  }

  private initLandingPuffPool(): void {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0, 'rgba(246, 250, 240, 0.9)');
      grad.addColorStop(0.45, 'rgba(232, 242, 224, 0.45)');
      grad.addColorStop(1, 'rgba(232, 242, 224, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    this.landingPuffTex = new THREE.CanvasTexture(c);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.landingPuffTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.studio.scene.add(sprite);
      this.landingPuffs.push({
        sprite,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.48,
        active: false,
      });
    }
  }

  private spawnLandingPuffs(origin: THREE.Vector3, intensity: number): void {
    const count = clamp(Math.round(8 + intensity * 0.9), 8, 14);
    const speedBase = clamp(1.3 + intensity * 0.25, 1.4, 3.2);
    for (let i = 0; i < count; i++) {
      const p = this.landingPuffs[i];
      if (!p) break;
      const angle = (i / count) * Math.PI * 2 + rand(-0.22, 0.22);
      const sp = speedBase * rand(0.75, 1.2);
      p.active = true;
      p.life = 0;
      p.maxLife = rand(0.36, 0.56);
      p.sprite.visible = true;
      p.sprite.position.set(
        origin.x + Math.cos(angle) * 0.68,
        MOSSY_METRICS.FLOOR_Y + 0.14,
        origin.z + Math.sin(angle) * 0.36 + 0.16,
      );
      const sz = rand(0.36, 0.56);
      p.sprite.scale.set(sz * 1.35, sz * 0.72, 1);
      p.vel.set(Math.cos(angle) * sp * 1.15, rand(0.42, 0.95) * clamp(intensity / 5.5, 0.5, 1.2), Math.sin(angle) * sp * 0.8);
      p.sprite.material.opacity = clamp(0.42 + intensity * 0.032, 0.38, 0.68);
    }
  }

  private hop(vy: number, flip = false): void {
    if (this.jumpPhysics.requestJump(vy, flip, this.pos.y)) {
      this.softBody.addSquashVelocity(-5.2);
    }
  }

  private createApi(): MossyCommandApi {
    const api: MossyCommandApi = {
      say: (text, sec) => this.say(text, sec),
      jump: () => {
        this.wake();
        this.startAction('jump', 1.22);
        this.hop(6.05);
        this.need('fun', 0.08);
        this.say('Boing!', 1.5);
      },
      backflip: () => {
        this.wake();
        this.startAction('jump', 1.32);
        this.flipDirection = -1;
        this.hop(6.45, true);
        this.need('fun', 0.16);
        this.need('energy', -0.04);
        this.sound.playExcited();
        this.say('Backflip! Wheeee!', 1.9);
      },
      spin: () => {
        this.wake();
        this.startAction('spin', 1.6);
        this.need('fun', 0.14);
        this.sound.playWhoosh();
        this.sound.playGiggle();
        this.emitFx('✦', '#facc15', 4);
        this.say('Twirl time!', 1.8);
      },
      bubbles: () => {
        this.wake();
        this.startAction('bubbles', 4.8);
        this.bubbleWaveTimer = 1.9;
        this.bubbleFx.emitWave(this.pos, this.faceYaw, 15);
        this.need('fun', 0.20);
        this.sound.playGiggle();
        this.emitFx('○', '#9ef0ff', 3);
        this.say('Ooh, shiny bubbles!', 2.4);
      },
      party: () => {
        this.wake();
        this.startAction('party', 4.2);
        this.confettiFx.emitBurst(this.pos, 110, 1.05);
        this.need('fun', 0.28);
        this.need('love', 0.08);
        this.sound.playPartyPop();
        this.sound.playDanceBeat();
        this.emitFx('✦', '#f59e0b', 5);
        this.say('Confetti party!!', 2.4);
      },
      sing: () => {
        this.wake();
        this.startAction('sing', 2.6);
        this.singNoteTimer = 0.25;
        this.need('fun', 0.16);
        this.sound.playSing();
        this.emitFx('♪', '#34d399', 4);
        this.say('La la la~', 2.2);
      },
      clap: () => {
        this.wake();
        this.startAction('clap', 2.4);
        this.need('fun', 0.10);
        this.sound.playHappy();
        this.say('Yay! Clap clap!', 1.8);
      },
      wink: () => {
        this.wake();
        this.startAction('wink', 1.6);
        this.need('love', 0.06);
        this.sound.playGiggle();
        this.emitFx('♥', '#fb7185', 2);
        this.say('Hehe, wink!', 1.6);
      },
      sneeze: () => {
        this.wake();
        this.startAction('sneeze', 1.6);
        this.sound.playSneeze();
        this.say('Ah... ah... ACHOO!', 1.8);
      },
      cuddle: () => {
        this.wake(true);
        this.startAction('cuddle', 2.8);
        this.need('love', 0.20);
        this.sound.playPurr();
        this.emitFx('♥', '#ff4f7b', 5);
        this.say('Warmest hug ever!', 2.4);
      },
      run: () => {
        this.wake();
        this.running = true;
        this.hasMoveTarget = true;
        this.moveTarget.set(rand(-1, 1) * this.cameraRig.walkLimitX, rand(-0.6, 0.5));
        this.startAction('run', 3.4);
        this.need('fun', 0.12);
        this.need('energy', -0.06);
        this.sound.playExcited();
        this.say('Zoomies!', 1.8);
      },
      dance: () => {
        this.wake();
        this.startAction('dance', 5.2);
        this.need('fun', 0.22);
        this.need('energy', -0.08);
        this.sound.playDanceBeat();
        this.sound.playHappy();
        this.emitFx('♪', '#22c55e', 4);
        this.say('Dance party!', 2.6);
      },
      wave: () => {
        this.wake();
        this.startAction('wave', 2.4);
        this.sound.playHappy();
        this.say('Hi friend!', 2.0);
      },
      pet: () => {
        this.wake(true);
        this.startAction('giggle', 2.0);
        this.need('love', 0.14);
        this.softBody.addLocalImpulse({ x: 0, y: 0.72, z: 0.45 }, { x: 0, y: -1, z: -0.2 }, 0.18, 0.55);
        this.sound.playPurr();
        this.sound.playGiggle();
        this.emitFx('♥', '#ff4f7b', 4);
        this.say(pick(['Hehe, so soft!', 'Mmm, right there!', 'I adore you!']), 2.2);
      },
      laugh: () => {
        this.wake();
        this.startAction('laugh', 2.6);
        this.need('fun', 0.16);
        this.sound.playLaugh();
        this.emitFx('✦', '#f59e0b', 4);
        this.say('Haha, that tickles!', 2.2);
      },
      surprised: () => {
        this.wake();
        this.startAction('surprised', 1.8);
        this.softBody.addSquashVelocity(4.2);
        this.sound.playSurprised();
        this.say('WHOA!', 1.5);
      },
      cry: () => {
        this.wake(true);
        this.startAction('cry', 3.4);
        this.need('love', -0.06);
        this.sound.playSad();
        this.emitFx('💧', '#7ee8ff', 3);
        this.say('Aww, I need a hug... *sniff*', 2.8);
      },
      feed: () => {
        this.wake(true);
        if (this.needs.hunger < 0.08) {
          this.startAction('no', 1.6);
          this.sound.playSad();
          this.say('Oof, my tummy is full!', 2.2);
          return;
        }
        this.startAction('eat', 2.9);
        this.face.pulseNose();
        this.sound.playExcited();
        this.say('Ooh, cookie time!', 1.8);
      },
      play: () => {
        this.wake();
        if (this.needs.energy < 0.14) {
          this.sound.playYawn();
          this.say('Too sleepy to play right now...', 2.4);
          return;
        }
        this.startAction('play', 14);
        this.need('fun', 0.28);
        this.need('energy', -0.1);
        this.toyPhysics.spawn(rand(-1, 1) * this.cameraRig.walkLimitX, 1.5, 0.75, rand(-1.6, 1.6), 0, 0);
        this.toyMesh.visible = true;
        this.sound.playExcited();
        this.say('Ball time! Flick it to bounce!', 2.6);
      },
      stretch: () => {
        this.wake();
        this.startAction('stretch', 2.8);
        this.sound.playYawn();
        this.say('Biiig stretch!', 2.0);
      },
      sit: () => {
        this.wake();
        this.startAction('sit', 5.2);
        this.say('Just chilling here.', 2.0);
      },
      peekaboo: () => {
        this.wake();
        this.startAction('peekaboo', 3.1);
        this.sound.playGiggle();
        this.say('Where did I go?', 1.7);
      },
      sleep: () => {
        this.startAction('sleep', 22 + (1 - this.needs.energy) * 28);
        this.sound.playYawn();
        this.say('Zzz... sweet dreams.', 2.6);
      },
      wake: () => this.wake(false),
      setColor: (name) => this.setColor(name),
      setSkinTone: (name) => this.setSkinTone(name),
      setOutfit: (id) => this.setOutfit(id),
      onAsk: async (raw) => {
        this.bond.interactions++;
        const resp = this.brain.answerChat(raw, this.needs, this.bond);
        if (resp.command && typeof api[resp.command] === 'function') {
          api[resp.command]();
        } else if (resp.action) {
          this.startAction(resp.action, 2.2);
        }
        return resp.reply;
      },
    };
    return api;
  }

  private raycastZone(e: PointerEvent): THREE.Intersection | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    this.studio.scene.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.studio.camera);
    const hits = this.raycaster.intersectObjects(this.zones, false);
    if (hits.length === 0) return null;
    // Prioritize specific body regions over the enveloping body ellipsoid
    const specific = hits.find((h) => {
      const z = h.object.userData['zone'] as TouchZone;
      return z !== 'body' && h.distance < hits[0]!.distance + 0.55;
    });
    return specific ?? hits[0] ?? null;
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
  };

  private markUserPlaying(durationSec = 4.8): void {
    this.userPlayUntil = Math.max(this.userPlayUntil, this.simTime + durationSec);
    this.nextThinkAt = Math.max(this.nextThinkAt, this.userPlayUntil);
    if (this.isWidget && window.parent !== window) {
      window.parent.postMessage({ mossyEvent: 'userPlay', durationMs: Math.round(durationSec * 1000) }, '*');
    }
  }

  private registerTrouble(reason: 'poke' | 'shake' | 'rightClick', force = false): boolean {
    if (reason === 'shake' || force) {
      this.troubleTimestamps = [];
      this.userPlayUntil = 0;
      if (this.isWidget && window.parent !== window) {
        window.parent.postMessage({ mossyEvent: 'troubled', reason }, '*');
      } else {
        this.running = false;
        this.hasMoveTarget = true;
        const side = this.pos.x >= 0 ? -1 : 1;
        this.moveTarget.set(
          clamp(this.pos.x + side * Math.min(1.4, this.cameraRig.walkLimitX), -this.cameraRig.walkLimitX, this.cameraRig.walkLimitX),
          clamp(this.pos.z - 0.35, -0.8, 0.8),
        );
      }
      return true;
    }
    this.troubleTimestamps = this.troubleTimestamps.filter((t) => this.simTime - t < 3.2);
    this.troubleTimestamps.push(this.simTime);
    if (this.troubleTimestamps.length >= 7) {
      this.troubleTimestamps = [];
      this.userPlayUntil = 0;
      if (this.isWidget && window.parent !== window) {
        window.parent.postMessage({ mossyEvent: 'troubled', reason }, '*');
      } else {
        // Standalone big pet backs away slightly & turns pouty when troubled
        this.running = false;
        this.hasMoveTarget = true;
        const side = this.pos.x >= 0 ? -1 : 1;
        this.moveTarget.set(
          clamp(this.pos.x + side * Math.min(1.4, this.cameraRig.walkLimitX), -this.cameraRig.walkLimitX, this.cameraRig.walkLimitX),
          clamp(this.pos.z - 0.35, -0.8, 0.8),
        );
      }
      return true;
    }
    return false;
  }

  private handleRightClick(zone: TouchZone, localHit: THREE.Vector3, localNorm: THREE.Vector3): void {
    this.wake(true);
    this.hudTimer = 0;
    if (this.isWidget && window.parent !== window && this.roamPeek !== 'none') {
      this.roamPeek = 'none';
      this.fearTimer = 1.5;
      this.sound.playSurprised();
      this.say('Eek!!', 1.4);
      window.parent.postMessage({ mossyEvent: 'peekTouched' }, '*');
      return;
    }
    if (this.registerTrouble('rightClick')) {
      this.rightClickWindow = [];
      this.fearTimer = 1.8;
      this.startAction('cry', 2.8);
      this.sound.playSad();
      this.emitFx('💧', '#7ee8ff', 3);
      this.say('Hmph! Too rough! Leaving...', 2.1);
      return;
    }
    this.markUserPlaying(4.8);
    if (this.isWidget && window.parent !== window) {
      window.parent.postMessage({ mossyEvent: 'rightClick' }, '*');
    }
    if (!this.isOnBareFaceOrFeature(zone, localHit)) {
      this.softBody.addLocalImpulse(localHit, localNorm, 0.22, 0.44);
    }
    this.softBody.addSquashVelocity(4.2);
    this.rightClickWindow = this.rightClickWindow.filter((t) => this.simTime - t < 3.4);
    this.rightClickWindow.push(this.simTime);
    const rapidRight = this.rightClickWindow.length >= 3;
    const cooledRight = this.simTime - this.lastCasualRightAt >= 3.2;
    if (!rapidRight && !cooledRight) {
      // Quiet physical squish only on casual closely-spaced right clicks (no spam!)
      if (zone === 'nose') this.face.pulseNose();
      this.sound.playFurRustle();
      return;
    }
    this.lastCasualRightAt = this.simTime;
    if (rapidRight && this.rightClickWindow.length >= 4) {
      this.startAction('no', 1.5);
      this.sound.playSurprised();
      this.say('Hey! Easy with the right-clicks!', 1.7);
      return;
    }
    if (zone === 'nose') {
      this.face.pulseNose();
      this.startAction('sneeze', 1.5);
      this.sound.playSneeze();
      this.say('Bwah! Right-click boop!', 1.8);
      return;
    }
    if (zone === 'eye') {
      this.startAction('wink', 1.2);
      this.sound.playSurprised();
      this.emitFx('✦', '#38bdf8', 3);
      this.say('Aha! Secret wink!', 1.7);
      return;
    }
    if (zone === 'foot') {
      this.hop(4.4);
      this.startAction('giggle', 1.5);
      this.sound.playGiggle();
      this.say('Eek! Sneaky toe tickle!', 1.8);
      return;
    }
    const idx = this.rightClickSeq++ % 5;
    switch (idx) {
      case 0:
        this.startAction('surprised', 1.3);
        this.hop(4.6);
        this.sound.playSurprised();
        this.emitFx('!', '#f59e0b', 2);
        this.say('Whoa! Silly click!', 1.8);
        break;
      case 1:
        this.startAction('spin', 1.4);
        this.sound.playWhoosh();
        this.sound.playGiggle();
        this.emitFx('✦', '#facc15', 4);
        this.say('Right-click twirl!', 1.8);
        break;
      case 2:
        this.startAction('wink', 1.3);
        this.sound.playHappy();
        this.emitFx('♥', '#fb7185', 3);
        this.say('Ooh, secret button!', 1.8);
        break;
      case 3:
        this.startAction('peekaboo', 2.2);
        this.sound.playGiggle();
        this.say('Caught me!', 1.8);
        break;
      default:
        this.startAction('laugh', 1.9);
        this.sound.playLaugh();
        this.emitFx('✦', '#8be026', 3);
        this.say('Haha! That tickles!', 1.8);
        break;
    }
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.sound.unlock();
    if (e.button === 2) {
      const hit = this.raycastZone(e);
      if (this.isWidget && !hit) {
        if (window.parent !== window) {
          this.lastWidgetHover = false;
          window.parent.postMessage({ mossyEvent: 'hoverState', onPet: false }, '*');
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const zone: TouchZone = (hit?.object.userData['zone'] as TouchZone | undefined) ?? 'body';
      const localHit = new THREE.Vector3();
      const localNorm = new THREE.Vector3(0, 0, -1);
      if (hit) {
        this.rig.worldToLocal(localHit.copy(hit.point));
        localNorm.copy(localHit).negate().normalize();
      }
      this.handleRightClick(zone, localHit, localNorm);
      return;
    }
    const hit = this.raycastZone(e);
    if (this.isWidget && !hit) {
      // Never orbit or trap clicks on transparent background pixels inside a website widget iframe!
      if (window.parent !== window) {
        this.lastWidgetHover = false;
        window.parent.postMessage({ mossyEvent: 'hoverState', onPet: false }, '*');
      }
      return;
    }
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.pointers.size > 1) {
      this.press = null;
      const pts = [...this.pointers.values()];
      this.pinchDist = Math.hypot(pts[0]![0] - pts[1]![0], pts[0]![1] - pts[1]![1]);
      return;
    }

    const zone: TouchZone = (hit?.object.userData['zone'] as TouchZone | undefined) ?? 'body';
    this.lastZone = hit ? zone : null;

    const localHit = new THREE.Vector3();
    const localNorm = new THREE.Vector3(0, 0, -1);
    if (hit) {
      this.rig.worldToLocal(localHit.copy(hit.point));
      localNorm.copy(localHit).negate().normalize();
      // NEVER dent or ruffle the rigid bare face/eyes/nose/mouth region (prevents skin tearing!)
      if (zone !== 'ball' && !this.isOnBareFaceOrFeature(zone, localHit)) {
        this.softBody.addLocalImpulse(localHit, localNorm, 0.10, 0.42);
        this.touchFurPos.copy(localHit);
        this.touchFurDir.set(0, 0, 0);
        this.touchFurStrength = 0.52;
      }
    }

    const press: PointerPress = {
      sx: e.clientX,
      sy: e.clientY,
      x: e.clientX,
      y: e.clientY,
      startTime: this.simTime,
      mode: hit ? (zone === 'ball' && this.toyPhysics.ball.active ? 'ball' : 'touch') : 'orbit',
      zone,
      localHit,
      localNorm,
      offset: hit ? hit.point.clone().sub(this.pos) : new THREE.Vector3(),
      target: this.pos.clone(),
      shake: 0,
      lastDir: 0,
      fvx: 0,
      fvy: 0,
      rubAccum: 0,
    };

    if (hit) {
      const wasPeeking = this.isWidget && window.parent !== window && this.roamPeek !== 'none';
      press.wasPeeking = wasPeeking;
      const camDir = this.studio.camera.getWorldDirection(new THREE.Vector3());
      this.dragPlane.setFromNormalAndCoplanarPoint(camDir, hit.point);
      this.markUserPlaying(4.5);
    }
    this.press = press;
  };

  private updateFurSlide(e: PointerEvent, dx: number, dy: number, speedScale: number): boolean {
    const hit = this.raycastZone(e);
    if (!hit) {
      this.hoverSliding = false;
      return false;
    }
    const zone = hit.object.userData['zone'] as TouchZone;
    if (zone === 'ball') return false;
    this.rig.worldToLocal(this.tmpVecA.copy(hit.point));
    if (this.isOnBareFaceOrFeature(zone, this.tmpVecA)) {
      this.hoverSliding = false;
      return false;
    }
    // Transform screen slide direction into rig-local space so fur brushes visually right from ANY orbit angle
    this.tmpVecB.set(1, 0, 0).applyQuaternion(this.studio.camera.quaternion).multiplyScalar(dx);
    const upSlide = new THREE.Vector3(0, 1, 0).applyQuaternion(this.studio.camera.quaternion).multiplyScalar(-dy);
    this.tmpVecB.add(upSlide);
    this.rig.getWorldQuaternion(this.tmpInvQuat).invert();
    this.tmpVecB.applyQuaternion(this.tmpInvQuat).multiplyScalar(0.14).clampLength(0, 1.0);

    const speed = Math.hypot(dx, dy);
    if (this.touchFurStrength < 0.05) this.touchFurPos.copy(this.tmpVecA);
    else this.touchFurPos.lerp(this.tmpVecA, 0.55);
    if (speed > 0.4) {
      this.touchFurDir.lerp(this.tmpVecB, 0.65);
    }
    this.touchFurStrength = Math.max(this.touchFurStrength, clamp((0.46 + speed * 0.048) * speedScale, 0.46, 1.0));
    this.hoverSliding = true;
    return true;
  }

  private handlePointerLeave = (): void => {
    this.hoverHasPrev = false;
    this.hoverSliding = false;
    if (this.isWidget && this.lastWidgetHover && window.parent !== window) {
      this.lastWidgetHover = false;
      window.parent.postMessage({ mossyEvent: 'hoverState', onPet: false }, '*');
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) {
      if (this.isWidget && window.parent !== window && !this.press) {
        const overPet = Boolean(this.raycastZone(e));
        if (overPet) {
          if (!this.lastWidgetHover) {
            this.lastWidgetHover = true;
            window.parent.postMessage({ mossyEvent: 'hoverState', onPet: true }, '*');
          }
        } else if (this.lastWidgetHover || this.simTime - this.lastHoverReleaseAt > 0.06) {
          // Always tell host to drop iframe pointer-events back to 'none' on transparent pixels!
          this.lastWidgetHover = false;
          this.lastHoverReleaseAt = this.simTime;
          window.parent.postMessage({ mossyEvent: 'hoverState', onPet: false }, '*');
        }
      }
      // Live cursor slide/hover fur brushing (reacts even without clicking!)
      const dxH = this.hoverHasPrev ? e.clientX - this.hoverPrevX : 0;
      const dyH = this.hoverHasPrev ? e.clientY - this.hoverPrevY : 0;
      this.hoverPrevX = e.clientX;
      this.hoverPrevY = e.clientY;
      this.hoverHasPrev = true;
      if (!this.press && Math.hypot(dxH, dyH) > 0.5) {
        this.updateFurSlide(e, dxH, dyH, 0.92);
      }
      return;
    }
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.pointers.size > 1) {
      const pts = [...this.pointers.values()];
      const d = Math.hypot(pts[0]![0] - pts[1]![0], pts[0]![1] - pts[1]![1]);
      if (!this.isWidget && this.pinchDist > 0) this.cameraRig.adjustZoom(this.pinchDist / d);
      this.pinchDist = d;
      return;
    }

    const p = this.press;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (p.mode === 'ball') {
      p.fvx = p.fvx * 0.5 + dx * 0.5;
      p.fvy = p.fvy * 0.5 + dy * 0.5;
      return;
    }
    if (p.mode === 'orbit') {
      if (this.isWidget) return;
      this.cameraRig.orbit(dx, dy);
      return;
    }

    // Update live local hit for fur parting + gentle petting/rubbing detection (skipping bare face)
    const hit = this.raycastZone(e);
    if (hit && p.mode !== 'carry' && (p.mode === 'touch' || p.mode === 'rub' || p.mode === 'hold')) {
      const onFur = this.updateFurSlide(e, dx, dy, 1.05);
      const localCheck = this.rig.worldToLocal(this.tmpVecA.copy(hit.point));
      const onFace = !onFur && this.isOnBareFaceOrFeature(p.zone, localCheck);

      if (!p.wasPeeking && (p.zone === 'head' || p.zone === 'stomach')) {
        const moveDist = Math.hypot(dx, dy);
        p.rubAccum += moveDist;
        if (moveDist > 1.5) {
          p.mode = 'rub';
          if (!onFace) {
            this.softBody.sustainSqueeze(
              this.touchFurPos,
              this.touchFurPos.clone().negate().normalize(),
              p.zone === 'stomach' ? 0.14 : 0.10,
              0.52,
            );
          }
          if (p.rubAccum > 58) {
            p.rubAccum = 0;
            this.wake(true);
            this.need('love', 0.05);
            this.sound.playFurRustle();
            this.sound.playPurr();
            if (p.zone === 'stomach') {
              this.startAction('giggle', 1.4);
              this.emitFx('✦', '#fbbf24', 1);
            } else {
              this.startAction('cuddle', 1.4);
              this.emitFx('♥', '#ff4f7b', 1);
            }
          }
        }
        return;
      }
    }

    const totalDrag = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
    const dragHeldSec = this.simTime - p.startTime;
    const canDragFromPeek = Boolean(p.wasPeeking && totalDrag > 10);
    const canNormalDrag = totalDrag > (this.isWidget ? 14 : 18) && (totalDrag > 24 || dragHeldSec > 0.08);
    if (p.mode !== 'carry' && (canDragFromPeek || canNormalDrag)) {
      p.mode = 'carry';
      if (p.wasPeeking) {
        this.roamPeek = 'none';
      }
      this.wake(true);
      this.startAction('idle', 0);
      this.sound.playSurprised();
      if (Math.random() < 0.55) this.say(this.isWidget ? 'Wheee!' : 'Whoa, I am flying!', 1.4);
      if (this.isWidget && window.parent !== window) {
        this.roamDragging = true;
        this.roamDragLastSX = e.screenX;
        this.roamDragLastSY = e.screenY;
        window.parent.postMessage({ mossyEvent: 'dragStart', sx: e.screenX, sy: e.screenY }, '*');
      }
    }

    if (p.mode === 'carry') {
      if (this.roamDragging && window.parent !== window) {
        const sdx = e.screenX - this.roamDragLastSX;
        const sdy = e.screenY - this.roamDragLastSY;
        this.roamDragLastSX = e.screenX;
        this.roamDragLastSY = e.screenY;
        this.roamDragTilt = clamp(this.roamDragTilt * 0.72 + (-sdx * 0.022), -0.45, 0.45);
        window.parent.postMessage({ mossyEvent: 'dragMove', sx: e.screenX, sy: e.screenY, dx: sdx, dy: sdy }, '*');
        const d = Math.sign(sdx);
        if (d !== 0 && d !== p.lastDir && Math.abs(sdx) > 4) {
          p.shake++;
          p.lastDir = d;
        }
        return;
      }
      const r = this.canvas.getBoundingClientRect();
      this.raycaster.setFromCamera(
        new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1),
        this.studio.camera,
      );
      if (this.raycaster.ray.intersectPlane(this.dragPlane, this.tmpVecA)) {
        p.target.copy(this.tmpVecA).sub(p.offset);
      }
      const d = Math.sign(dx);
      if (d !== 0 && d !== p.lastDir && Math.abs(dx) > 4) {
        p.shake++;
        p.lastDir = d;
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.pinchDist = 0;
    const p = this.press;
    if (!p) return;
    this.press = null;

    if (p.mode === 'ball') {
      const right = new THREE.Vector3(Math.cos(this.cameraRig.yaw), 0, -Math.sin(this.cameraRig.yaw));
      this.toyPhysics.ball.velocity
        .copy(right.multiplyScalar(clamp(p.fvx * 0.38, -8, 8)))
        .setY(clamp(-p.fvy * 0.38, 1.8, 8.5));
      this.startAction('play', 12);
      this.sound.playBallBounce(6);
      return;
    }

    if (p.mode === 'carry') {
      if (this.roamDragging && window.parent !== window) {
        this.roamDragging = false;
        this.roamDragTilt = 0;
        window.parent.postMessage({ mossyEvent: 'dragEnd', sx: e.screenX, sy: e.screenY }, '*');
      }
      // Prevent accidental velocity slingshots from small/quick drag-clicks in standalone view
      const dragDist = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
      if (dragDist < 28) {
        this.vel.set(0, 0, 0);
      } else {
        this.vel.x = clamp(this.vel.x, -3.5, 3.5);
        this.vel.z = clamp(this.vel.z, -3.0, 3.0);
        this.vel.y = clamp(this.vel.y, -4.0, 4.5);
      }
      if (p.shake > 5) {
        this.fearTimer = 1.6;
        this.registerTrouble('shake');
        this.startAction('dizzy', 3.0);
        this.need('love', -0.04);
        this.sound.playSurprised();
        this.say('Whoa... too shaky! Hiding!', 2.2);
      } else {
        this.markUserPlaying(4.8);
      }
      return;
    }

    if (p.mode === 'hold' || p.mode === 'rub') {
      if (this.act !== 'sleep') {
        this.sound.playHappy();
        this.say(
          p.wasPeeking
            ? 'Hehe, still peeking!'
            : p.zone === 'stomach'
              ? 'Hehe, nice tummy tickle!'
              : 'That felt wonderful!',
          1.8,
        );
      }
      return;
    }

    if (p.mode === 'touch' && e.type === 'pointerup') {
      // Quick tap while peeking triggers startled drop; tap-and-hold/drag stay in the user's control!
      if (p.wasPeeking && this.isWidget && window.parent !== window) {
        this.roamPeek = 'none';
        this.fearTimer = 1.5;
        this.sound.playSurprised();
        this.say('Eek!!', 1.4);
        window.parent.postMessage({ mossyEvent: 'peekTouched' }, '*');
        return;
      }
      this.handleZoneTap(p.zone, p.localHit, p.localNorm);
    }
  };

  private handleZoneTap(zone: TouchZone, localHit: THREE.Vector3, localNorm: THREE.Vector3): void {
    if (this.act === 'sleep') {
      this.wake(false);
      this.need('love', -0.02);
      return;
    }

    this.bond.interactions++;
    this.bond.pokes++;
    // Anti-spam poke escalation: spaced single clicks give a quiet squish/rustle (not big reactions every click!),
    // while continuous rapid poking escalates: quiet -> notice -> annoyed -> meltdown (cry / escape behind a card!).
    const doubleTap = this.simTime - this.lastTapTime < 0.3 && this.brain.poke.streak < 2;
    if (doubleTap) {
      this.lastTapTime = 0;
      this.brain.poke.reset();
      this.startAction('jump', 1.32);
      this.flipDirection = -1;
      this.hop(6.45, true);
      this.need('fun', 0.14);
      this.bond.plays++;
      this.sound.playExcited();
      this.say('Wheeee! Backflip!', 1.8);
      return;
    }
    this.lastTapTime = this.simTime;

    const decision = this.brain.poke.registerPoke(this.simTime, zone);
    this.tapTimestamps = this.tapTimestamps.filter((t) => this.simTime - t < 3.8);
    this.tapTimestamps.push(this.simTime);
    this.markUserPlaying(4.8);

    // Physical local compression dimple ONLY outside the bare face/eyes/nose/mouth region
    if (!this.isOnBareFaceOrFeature(zone, localHit)) {
      this.softBody.addLocalImpulse(localHit, localNorm, decision.stage === 'quiet' ? 0.15 : 0.22, 0.44);
    } else {
      this.softBody.addSquashVelocity(decision.stage === 'quiet' ? -1.4 : -2.6);
    }
    if (zone === 'nose') this.face.pulseNose();

    // 7+ continuous pokes -> meltdown: rare tearful cry burst + escape behind a real card!
    if (decision.shouldCry || decision.shouldEscape) {
      this.tapTimestamps = [];
      this.registerTrouble('poke', true);
      this.fearTimer = 1.9;
      this.startAction('cry', 3.2);
      this.need('love', -0.08);
      this.sound.playSad();
      this.emitFx('💧', '#7ee8ff', 3);
      this.say(decision.line ?? 'Hey! Too much poking! Hiding!', 2.4);
      return;
    }

    // 5-6 continuous pokes -> annoyed warning!
    if (decision.stage === 'annoyed') {
      this.softBody.addSquashVelocity(-3.8);
      this.need('love', -0.02);
      this.startAction(decision.action ?? 'no', decision.duration);
      this.sound.playSurprised();
      if (decision.line) this.say(decision.line, 1.9);
      return;
    }

    // 3-4 continuous pokes -> playful notice!
    if (decision.stage === 'notice') {
      this.need('fun', 0.02);
      if (zone === 'foot') this.hop(4.2);
      this.startAction(decision.action ?? 'curious', decision.duration);
      if (zone === 'nose') this.sound.playSneeze();
      else if (zone === 'foot') this.sound.playGiggle();
      else this.sound.playSurprised();
      if (decision.line) this.say(decision.line, 1.6);
      return;
    }

    // Quiet single / spaced click: do NOT fire a loud reaction or speech bubble every single click!
    if (!decision.express) {
      this.sound.playFurRustle();
      return;
    }
    this.need('fun', 0.04);
    if (decision.action) this.startAction(decision.action, decision.duration);
    if (zone === 'head') {
      this.need('love', 0.06);
      this.sound.playPurr();
      this.emitFx('♥', '#ff4f7b', 1);
    } else if (zone === 'hand') {
      this.sound.playHappy();
      this.emitFx('★', '#f59e0b', 1);
    } else if (zone === 'stomach') {
      this.sound.playGiggle();
    } else if (zone === 'nose') {
      this.sound.playSurprised();
    } else {
      this.sound.playGiggle();
    }
    if (decision.line) this.say(decision.line, 1.45);
  }

  private handleWheel = (e: WheelEvent): void => {
    // Never zoom camera inside a fixed transparent widget iframe (clips hat, feet & shadow); let host page scroll instead!
    if (this.isWidget) return;
    e.preventDefault();
    this.cameraRig.adjustZoom(1 + e.deltaY * 0.001);
  };

  private handleMessage = (e: MessageEvent): void => {
    const data = e.data as {
      petCmd?:
        | keyof MossyCommandApi
        | 'face'
        | 'roamWalk'
        | 'roamRun'
        | 'roamJump'
        | 'roamPeek'
        | 'roamGrab'
        | 'roamSwing'
        | 'roamFall'
        | 'setCustomColor'
        | 'setZoom'
        | 'autoOutfit'
        | 'envLight'
        | 'hide'
        | 'reveal';
      arg?: unknown;
    } | null;
    if (e.source !== window.parent || !data?.petCmd) return;
    const cmd = data.petCmd;
    if (cmd === 'face') {
      if (data.arg === -1 || data.arg === 0 || data.arg === 1 || data.arg === 2) {
        this.roamFacing = data.arg;
      } else if (data.arg === 'back') {
        this.roamFacing = 2;
      }
      return;
    }
    if (cmd === 'roamPeek') {
      const p = data.arg;
      if (p === 'top' || p === 'left' || p === 'right' || p === 'none') {
        this.roamPeek = p;
        if (p !== 'none') {
          this.roamWalking = false;
          this.roamGrab = 'none';
          this.roamSwingAngle = 0;
          this.running = false;
          this.startAction('idle', 0);
        }
      }
      return;
    }
    if (cmd === 'roamGrab') {
      const g = data.arg;
      if (
        g === 'hang' ||
        g === 'climb' ||
        g === 'swing' ||
        g === 'sideUpLeft' ||
        g === 'sideUpRight' ||
        g === 'sideDownLeft' ||
        g === 'sideDownRight' ||
        g === 'none'
      ) {
        const wasSide =
          this.roamGrab === 'sideUpLeft' ||
          this.roamGrab === 'sideUpRight' ||
          this.roamGrab === 'sideDownLeft' ||
          this.roamGrab === 'sideDownRight';
        this.roamGrab = g;
        if (g === 'hang' || g === 'climb') {
          this.roamPeek = 'none';
          this.roamWalking = false;
          this.running = false;
          this.roamFallMood = 'none';
          this.roamSwingAngle = 0;
          // Turn around to face the text/wall while climbing!
          this.roamFacing = 2;
          this.startAction('idle', 0);
        } else if (g === 'sideUpLeft' || g === 'sideDownLeft') {
          this.roamPeek = 'none';
          this.roamWalking = false;
          this.running = false;
          this.roamFallMood = 'none';
          this.roamSwingAngle = 0;
          this.roamFacing = -1;
          this.roamTurnSnapTimer = 0.45;
          this.startAction('idle', 0);
        } else if (g === 'sideUpRight' || g === 'sideDownRight') {
          this.roamPeek = 'none';
          this.roamWalking = false;
          this.running = false;
          this.roamFallMood = 'none';
          this.roamSwingAngle = 0;
          this.roamFacing = 1;
          this.roamTurnSnapTimer = 0.45;
          this.startAction('idle', 0);
        } else if (g === 'swing') {
          this.roamPeek = 'none';
          this.roamWalking = false;
          this.running = false;
          this.roamFallMood = 'none';
          // Stay facing forward with a joyful smiling face while swinging from a card bottom edge!
          this.roamFacing = 0;
          this.roamTurnSnapTimer = 0.45;
          this.startAction('idle', 0);
        } else {
          this.roamSwingAngle = 0;
          // Turn back around cleanly to show smiling face once on top or back on the floor!
          if (this.roamFacing === 2 || wasSide) {
            this.roamFacing = 0;
            this.roamTurnSnapTimer = 0.85;
          }
        }
      }
      return;
    }
    if (cmd === 'roamSwing') {
      const a = Number(data.arg);
      if (Number.isFinite(a)) {
        this.roamSwingAngle = clamp(a, -0.75, 0.75);
      }
      return;
    }
    if (cmd === 'roamFall') {
      const f = data.arg;
      if (f === 'fall' || f === 'afterFall' || f === 'fear' || f === 'none') {
        this.roamFallMood = f;
        if (f === 'afterFall') {
          this.afterFallTimer = this.afterFallDuration;
          this.softBody.addSquashVelocity(-9.0);
        } else if (f === 'fear') {
          this.fearTimer = 1.9;
          this.softBody.addSquashVelocity(3.2);
          this.sound.playSurprised();
        } else if (f === 'none') {
          this.fearTimer = 0;
        }
      }
      return;
    }
    if (cmd === 'roamWalk') {
      if (data.arg) {
        this.wake(true);
        this.running = false;
        this.roamWalking = true;
        this.hasMoveTarget = false;
        this.startAction('walk', 600.0);
      } else {
        this.roamWalking = false;
        if (this.act === 'walk') this.startAction('idle', 0);
      }
      return;
    }
    if (cmd === 'setZoom') {
      const z = Number(data.arg);
      if (Number.isFinite(z)) this.cameraRig.setInitialZoom(z);
      return;
    }
    if (cmd === 'autoOutfit') {
      this.tryAutoOutfit(true);
      return;
    }
    if (cmd === 'setCustomColor') {
      const hex = typeof data.arg === 'string' ? data.arg : (data.arg as { hex?: string } | null)?.hex;
      if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
        this.setCustomColor(hex);
      }
      return;
    }
    if (cmd === 'envLight') {
      const env = data.arg as { r?: number; g?: number; b?: number; lum?: number } | null;
      if (env && Number.isFinite(env.lum)) {
        this.envLightActive = true;
        this.envLightTarget = {
          r: clamp(env.r ?? 1, 0.25, 1),
          g: clamp(env.g ?? 1, 0.25, 1),
          b: clamp(env.b ?? 1, 0.25, 1),
          lum: clamp(env.lum ?? 0.8, 0.1, 1),
        };
      }
      return;
    }
    if (cmd === 'hide') {
      const p = (data.arg ?? {}) as { hex?: string; line?: string };
      if (p.hex && /^#[0-9a-f]{6}$/i.test(p.hex)) {
        this.setCustomColor(p.hex);
      }
      this.roamWalking = false;
      this.running = false;
      if (this.act === 'idle') this.startAction('sit', 4.6);
      if (p.line) this.say(p.line, 1.8);
      return;
    }
    if (cmd === 'reveal') {
      const p = (data.arg ?? {}) as { line?: string; color?: FurColorName; silent?: boolean };
      this.roamPeek = 'none';
      this.customColorActive = false;
      if (p.color && p.color in FUR_PALETTES) {
        this.furColor = p.color;
      }
      this.syncColorTargets();
      this.colorMorphActive = true;
      this.hudTimer = 0;
      if (!p.silent) {
        this.startAction('wave', 1.7);
        this.softBody.addSquashVelocity(5.2);
        this.emitFx('✦', '#fde047', 3);
        this.sound.playGiggle();
        this.say(p.line || 'Ta-da! Peekaboo!', 2.0);
      }
      return;
    }
    if (cmd === 'roamJump') {
      const payload = (typeof data.arg === 'object' && data.arg !== null ? data.arg : { phase: data.arg }) as {
        phase?: JumpPhase | 'land';
        duration?: number;
        flip?: boolean;
      };
      const phase = payload.phase;
      if (
        phase === 'anticipation' ||
        phase === 'rise' ||
        phase === 'apex' ||
        phase === 'fall' ||
        phase === 'land' ||
        phase === 'idle'
      ) {
        this.wake(true);
        this.flipDirection = -1;
        this.jumpPhysics.setExternalPhase(phase, payload.duration ?? 0.24, Boolean(payload.flip));
        if (phase === 'anticipation') {
          this.startAction('jump', 1.4);
          this.softBody.addSquashVelocity(-5.2);
        } else if (phase === 'rise') {
          this.startAction('jump', 1.2);
          this.softBody.addSquashVelocity(7.4);
          this.swayVel.y -= 9.5;
          this.sound.playTakeoff();
          if (payload.flip) this.sound.playWhoosh();
        } else if (phase === 'land') {
          this.softBody.addSquashVelocity(-8.2);
          this.swayVel.y -= 13.5;
          this.spawnLandingPuffs(this.pos, 7.2);
          this.sound.playLandThump(1.0);
        } else if (phase === 'idle' && this.act === 'jump') {
          this.startAction('idle', 0);
        }
      }
      return;
    }
    if (cmd === 'roamRun') {
      if (data.arg) {
        this.wake(true);
        this.running = true;
        this.hasMoveTarget = false;
        this.startAction('run', 2.4);
      } else {
        this.running = false;
        this.roamFacing = 0;
        if (this.act === 'run') this.startAction('idle', 0);
      }
      return;
    }
    if (cmd === 'setColor' && typeof data.arg === 'string' && data.arg in FUR_PALETTES) {
      this.api.setColor(data.arg as FurColorName);
    } else if (cmd === 'setSkinTone' && typeof data.arg === 'string' && data.arg in SKIN_TONES) {
      this.api.setSkinTone(data.arg as SkinToneName);
    } else if (cmd === 'setOutfit' && typeof data.arg === 'string') {
      this.api.setOutfit(data.arg as OutfitId);
    } else if (cmd === 'say' && typeof data.arg === 'string') {
      this.api.say(data.arg);
    } else if (cmd !== 'onAsk' && typeof this.api[cmd] === 'function') {
      (this.api[cmd] as () => void)();
    }
  };

  private resetPointerState = (): void => {
    if (this.roamDragging && window.parent !== window) {
      this.roamDragging = false;
      this.roamDragTilt = 0;
      window.parent.postMessage({ mossyEvent: 'dragEnd' }, '*');
    }
    this.pointers.clear();
    this.press = null;
    this.pinchDist = 0;
  };

  private bindEvents(): void {
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('lostpointercapture', this.resetPointerState);
    window.addEventListener('blur', this.resetPointerState);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('message', this.handleMessage);
  }

  private handleResize(): void {
    const host = this.canvas.parentElement;
    if (!host) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.cameraRig.resize(w, h, this.studio.camera);
    this.studio.reflector.resize(w, h);
  }

  private tick = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = Math.max(0.001, (now - this.lastFrameNow) / 1000);
    const dt = Math.min(0.033, rawDt);
    this.lastFrameNow = now;
    this.simTime += dt;

    // FPS tracking
    this.fpsSamples++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccum);
      this.currentFrameMs = (this.fpsAccum / this.fpsSamples) * 1000;
      this.fpsSamples = 0;
      this.fpsAccum = 0;
    }

    const sleeping = this.act === 'sleep';
    const prevVx = this.vel.x;

    // Slow realistic needs progression
    this.need('hunger', dt / 600);
    this.need('fun', -dt / 420);
    this.need('love', -dt / 600);
    this.need('energy', sleeping ? dt / 36 : -dt / 520);

    // Jump anticipation release & ballistic stepping happen right below with pos/vel integration

    // Long press cuddle transition
    if (
      this.press &&
      this.press.mode === 'touch' &&
      this.simTime - this.press.startTime > (this.press.wasPeeking ? 0.22 : 0.45)
    ) {
      this.press.mode = 'hold';
      this.wake(true);
      this.say('Mmm... warm cuddle.', 2.2);
      this.sound.playPurr();
      this.holdTick = 0;
    }
    if (this.press && this.press.mode === 'hold') {
      this.need('love', dt * 0.08);
      this.holdTick -= dt;
      if (this.holdTick < 0) {
        this.holdTick = 0.72;
        this.emitFx('♥', '#ff4f7b', 1);
        this.sound.playPurr();
        this.softBody.addSquashVelocity(-0.9);
      }
      if (this.simTime - this.press.startTime > 6.5 && !sleeping) {
        this.api.sleep();
      }
    }

    // Auto temporary outfit lifecycle: reverts back to Natural ('none') after a few seconds
    if (this.autoOutfitActive && this.simTime >= this.autoOutfitRevertAt) {
      this.autoOutfitActive = false;
      this.autoOutfitRevertAt = 0;
      this.nextAutoOutfitAt = this.simTime + rand(11.0, 18.0);
      if (!this.userOutfitLocked) {
        this.applyVisualOutfit('none', true, true);
      }
    }

    // Autonomous dress-up during normal movement when the user hasn't locked an outfit
    if (
      this.settings.autoBehavior &&
      !this.userOutfitLocked &&
      !this.autoOutfitActive &&
      !this.press &&
      this.simTime > this.userPlayUntil &&
      this.simTime >= this.nextAutoOutfitAt &&
      this.act !== 'sleep' &&
      this.roamPeek === 'none'
    ) {
      this.nextAutoOutfitAt = this.simTime + rand(13.0, 21.0);
      this.tryAutoOutfit(false);
    }

    // Action completion
    if (this.act !== 'idle' && this.simTime > this.actUntil) {
      if (this.act === 'eat') {
        this.need('hunger', -0.32);
        this.need('love', 0.06);
        this.startAction('giggle', 1.4);
        this.sound.playHappy();
        this.emitFx('♥', '#ff4f7b', 3);
        this.say('Yum yum! Delicious!', 2.0);
      } else {
        if (this.act === 'sleep') this.say('That nap was amazing!', 2.4);
        this.running = false;
        this.hasMoveTarget = false;
        this.startAction('idle', 0);
        this.nextThinkAt = this.simTime + rand(1.2, 2.4);
      }
    }

    // Autonomous AI thinking — stay put right with the user while actively playing (unless troubled!)
    if (
      this.settings.autoBehavior &&
      this.act === 'idle' &&
      !this.press &&
      this.simTime > this.userPlayUntil &&
      this.simTime > this.nextThinkAt &&
      this.pos.y < 0.06
    ) {
      this.nextThinkAt = this.simTime + rand(1.8, 3.4);
      const decision =
        Math.random() < 0.58
          ? this.ai.chooseTrained(this.needs, this.bond, this.cameraRig.walkLimitX)
          : this.ai.chooseNext(this.needs, this.traits, this.cameraRig.walkLimitX);
      if (decision.spawnBall) {
        this.api.play();
      } else {
        this.running = Boolean(decision.run);
        if (decision.targetX !== undefined && decision.targetZ !== undefined) {
          this.hasMoveTarget = true;
          this.moveTarget.set(decision.targetX, decision.targetZ);
        } else {
          this.hasMoveTarget = false;
        }
        this.startAction(decision.action, decision.duration);
        if (decision.action === 'yawn') this.sound.playYawn();
        if (decision.action === 'sing') this.sound.playSing();
        // Keep Mossy calm and not constantly wearing a text bubble — speak only ~32% of autonomous thoughts
        if (decision.line && Math.random() < 0.32) this.say(decision.line, 1.8);
      }
    }

    // Sneeze peak trigger (never kick Mossy off-center inside transparent roamer iframe!)
    if (this.act === 'sneeze' && this.simTime - this.actStart >= 0.68 && !this.sneezedThisAct) {
      this.sneezedThisAct = true;
      this.softBody.addSquashVelocity(-5.8);
      if (!this.isWidget) this.vel.z -= 1.2;
      this.emitFx('✦', '#9fdc6a', 5);
      this.say('Ah-CHOO!', 1.3);
    }

    // Sleeping Zzz particles + occasional gentle snore
    if (sleeping) {
      this.zzzTimer -= dt;
      if (this.zzzTimer < 0) {
        this.zzzTimer = 1.65;
        this.emitFx('z', '#60a5fa', 1);
        if (Math.random() < 0.4) this.sound.playSnore();
      }
    }

    // Movement & facing
    const carrying = this.press?.mode === 'carry';
    const camFace = Math.atan2(this.studio.camera.position.x - this.pos.x, this.studio.camera.position.z - this.pos.z);
    let wantFace = camFace;
    let isWalking = false;

    if (carrying && this.press) {
      if (this.roamDragging) {
        // Free-roam iframe drag: keep Mossy 100% centered in the box (ZERO clipping!) while host moves the iframe!
        this.pos.x *= Math.exp(-10 * dt);
        this.pos.y *= Math.exp(-10 * dt);
        this.pos.z *= Math.exp(-10 * dt);
        this.vel.set(0, 0, 0);
      } else {
        const nx = clamp(this.press.target.x, -this.cameraRig.walkLimitX - 0.5, this.cameraRig.walkLimitX + 0.5);
        const ny = clamp(this.press.target.y, 0, 2.2);
        const nz = clamp(this.press.target.z, -1.8, 1.8);
        this.vel.set(
          clamp(((nx - this.pos.x) / dt) * 0.6, -12, 12),
          clamp(((ny - this.pos.y) / dt) * 0.6, -10, 10),
          clamp(((nz - this.pos.z) / dt) * 0.6, -12, 12),
        );
        this.pos.set(nx, ny, nz);
      }
    } else {
      let tx: number | null = null;
      let tz: number | null = null;
      let speed = this.running ? 2.55 : 1.15;

      if ((this.act === 'walk' || this.act === 'run') && this.hasMoveTarget) {
        tx = this.moveTarget.x;
        tz = this.moveTarget.y;
      } else if (this.act === 'play' && this.toyPhysics.ball.active) {
        speed = 2.0;
        const bx = this.toyPhysics.ball.position.x - this.pos.x;
        const bz = this.toyPhysics.ball.position.z - this.pos.z;
        const d = Math.hypot(bx, bz);
        if (d > 1.16) {
          tx = this.toyPhysics.ball.position.x;
          tz = this.toyPhysics.ball.position.z;
        } else {
          wantFace = Math.atan2(bx, bz);
          if (
            this.simTime > this.toyPhysics.ball.cooldown &&
            this.toyPhysics.ball.position.y < MOSSY_METRICS.FLOOR_Y + 0.9 &&
            this.pos.y < 0.06
          ) {
            this.toyPhysics.ball.cooldown = this.simTime + 1.1;
            this.kickState = { t: this.simTime, footIdx: Math.sin(Math.atan2(bx, bz) - this.faceYaw) > 0 ? 1 : 0 };
            this.toyPhysics.ball.velocity.set(
              (bx / Math.max(d, 0.1)) * rand(2.4, 3.8) + rand(-0.8, 0.8),
              rand(3.0, 5.4),
              (bz / Math.max(d, 0.1)) * rand(1.1, 2.2),
            );
            this.sound.playBallBounce(6.5);
            if (Math.random() < 0.35) this.say(pick(['Goal!', 'Nice kick!', 'Catch!']), 1.3);
          }
        }
      } else if (this.act === 'curious') {
        tx = 0;
        tz = 1.0;
        speed = 0.85;
      } else if (this.act === 'beg') {
        tx = 0;
        tz = 0.65;
      }

      if (tx !== null && tz !== null && this.pos.y < 0.25) {
        const dx = clamp(tx, -this.cameraRig.walkLimitX, this.cameraRig.walkLimitX) - this.pos.x;
        const dz = tz - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.14) {
          this.pos.x += (dx / d) * speed * dt;
          this.pos.z += (dz / d) * speed * dt;
          wantFace = Math.atan2(dx, dz);
          isWalking = true;
        } else if (this.act === 'walk' || this.act === 'run') {
          this.running = false;
          this.hasMoveTarget = false;
          this.startAction('look', 1.8);
        }
      }

      const jRes = this.jumpPhysics.step({
        dt,
        posY: this.pos.y,
        velY: this.vel.y,
        carrying: false,
      });
      if (this.isWidget && !this.settings.autoBehavior) {
        // Keep roamer centered cleanly inside its transparent frame — host script controls world XY position!
        this.vel.x = 0;
        this.vel.z = 0;
        this.pos.x *= Math.exp(-10 * dt);
        this.pos.z *= Math.exp(-10 * dt);
      } else {
        this.pos.x = clamp(this.pos.x + this.vel.x * dt, -this.cameraRig.walkLimitX - 0.5, this.cameraRig.walkLimitX + 0.5);
        this.pos.z = clamp(this.pos.z + this.vel.z * dt, -1.8, 1.8);
      }
      this.pos.y = jRes.posY;
      this.vel.y = jRes.velY;

      if (jRes.launched) {
        this.softBody.addSquashVelocity(7.8);
        this.swayVel.y -= 10.5;
        this.sound.playTakeoff();
        if (this.jumpPhysics.flipActive) this.sound.playWhoosh();
      }
      if (jRes.landed) {
        const drag = Math.pow(0.015, dt);
        this.vel.x *= drag;
        this.vel.z *= drag;
        // Snap both feet cleanly flat onto the floor on touchdown so neither hovers during impact squash
        const landAnkleY = MOSSY_METRICS.FLOOR_Y + MOSSY_METRICS.ANKLE_HEIGHT;
        for (const f of this.feet) {
          f.step = null;
          f.pos.y = landAnkleY;
          f.vel.set(0, 0, 0);
        }
        if (jRes.impactSpeed > 1.2) {
          this.softBody.addSquashVelocity(-clamp(jRes.impactSpeed * 1.05, 2.2, 10.5));
          this.swayVel.y -= clamp(jRes.impactSpeed * 1.65, 3.0, 15.0);
          this.spawnLandingPuffs(this.pos, jRes.impactSpeed);
          this.sound.playLandThump(clamp(jRes.impactSpeed / 6.5, 0.4, 1.45));
          if (jRes.impactSpeed > 6.6 && this.act === 'idle' && !jRes.flipCompleted) {
            this.afterFallTimer = this.afterFallDuration;
            this.say(pick(['Oof! Safe!', 'Whoa, bumpy!', 'Hehe, I am okay!']), 1.6);
          }
        }
        if (jRes.flipCompleted) {
          this.confettiFx.emitBurst(this.pos, 34, 0.78);
          this.sound.playPartyPop();
        }
      }
    }

    if (carrying) {
      this.jumpPhysics.step({ dt, posY: this.pos.y, velY: this.vel.y, carrying: true });
    }

    if (this.act === 'angry') wantFace = camFace + Math.PI * 0.85;
    if (this.act === 'dizzy') wantFace = camFace + Math.sin((this.simTime - this.actStart) * 6.5) * 0.72;
    const isSideGrab =
      this.roamGrab === 'sideUpLeft' ||
      this.roamGrab === 'sideUpRight' ||
      this.roamGrab === 'sideDownLeft' ||
      this.roamGrab === 'sideDownRight';
    if (this.roamGrab === 'sideUpLeft' || this.roamGrab === 'sideDownLeft') wantFace = camFace - 1.38;
    else if (this.roamGrab === 'sideUpRight' || this.roamGrab === 'sideDownRight') wantFace = camFace + 1.38;
    else if (this.roamFacing === 2) wantFace = camFace + Math.PI;
    else if (this.roamFacing !== 0) wantFace = camFace + this.roamFacing * 0.72;
    if (this.roamTurnSnapTimer > 0) this.roamTurnSnapTimer = Math.max(0, this.roamTurnSnapTimer - dt);
    const turnErr = wrapAngle(wantFace - this.faceYaw);
    if (!this.cameraRig.spin) {
      const turnRate =
        this.roamGrab === 'hang' || this.roamGrab === 'climb' || isSideGrab
          ? 13.5
          : this.roamTurnSnapTimer > 0
            ? 11.5
            : this.act === 'idle' || sleeping
              ? Math.abs(turnErr) > 0.8 ? 8.5 : 1.8
              : 6.0;
      this.faceYaw += turnErr * Math.min(1, dt * turnRate);
    }

    // Grounded in-place walking driven by mossy-roamer.js
    if (this.roamWalking && !carrying && this.pos.y < 0.08) {
      isWalking = true;
    }

    // Advance post-fall recovery wince/headshake timer (shared by big 3D pet AND small roamer!)
    if (this.afterFallTimer > 0) {
      this.afterFallTimer = Math.max(0, this.afterFallTimer - dt);
      if (this.afterFallTimer === 0 && this.roamFallMood === 'afterFall') {
        this.roamFallMood = 'none';
      }
    }
    if (this.fearTimer > 0) {
      this.fearTimer = Math.max(0, this.fearTimer - dt);
      if (this.fearTimer === 0 && this.roamFallMood === 'fear') {
        this.roamFallMood = 'none';
      }
    }
    const autoFallMood: 'none' | 'fall' | 'afterFall' | 'fear' =
      this.afterFallTimer > 0
        ? 'afterFall'
        : this.fearTimer > 0
          ? 'fear'
          : this.roamFallMood !== 'none'
            ? this.roamFallMood
            : !carrying && this.vel.y < -3.6 && this.act !== 'jump'
              ? 'fall'
              : 'none';
    const afterFallProgress =
      this.afterFallTimer > 0 ? 1 - this.afterFallTimer / this.afterFallDuration : 0;

    // Evaluate blended animation pose
    const pose = this.anim.evaluate({
      action: this.act,
      time: this.simTime,
      elapsed: this.simTime - this.actStart,
      duration: Math.max(0.2, this.actUntil - this.actStart),
      walking: isWalking && !this.running,
      running: isWalking && this.running,
      airborne: carrying || this.pos.y > 0.08,
      holding: this.press?.mode === 'hold',
      carrying: Boolean(carrying),
      talking: this.simTime < this.talkUntil,
      windup: this.jumpPhysics.isAnticipating,
      jumpPhase: this.jumpPhysics.activePhase,
      jumpProgress: this.jumpPhysics.phaseProgress,
      verticalVel: this.vel.y,
      peekBehind: this.roamPeek,
      grabState: this.roamGrab,
      swingAngle: this.roamSwingAngle,
      fallMood: autoFallMood,
      afterFallProgress,
      needs: this.needs,
      dt,
    });

    // Breathing + soft-body spring simulation
    const breath = Math.sin(this.simTime * pose.breathRate) * pose.breathAmp;
    this.softBody.step(
      dt,
      this.settings.physics.softBody,
      breath,
      pose.leanZ - (this.vel.x - prevVx) * 0.08,
      pose.leanX,
    );

    // Fur dynamic inertia sway + gentle wind
    const windPower = this.settings.physics.windStrength;
    const windVec = this.tmpVecB.set(
      Math.sin(this.simTime * 0.9) * windPower,
      Math.cos(this.simTime * 0.6) * windPower * 0.12,
      Math.cos(this.simTime * 0.7) * windPower * 0.65,
    );
    if (this.settings.physics.furDynamics && !this.settings.reducedMotion) {
      const wantSway = this.tmpVecA
        .set(
          clamp(-this.vel.x * 0.16 - this.softBody.tiltZ.velocity * 0.09 - turnErr * 0.28, -1.15, 1.15),
          clamp(-this.vel.y * 0.14 - this.softBody.squash.velocity * 0.14, -1.0, 1.15),
          clamp(-this.vel.z * 0.16, -1.15, 1.15),
        )
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.faceYaw);
      this.swayVel.addScaledVector(wantSway.sub(this.sway), 115 * dt).multiplyScalar(Math.exp(-7.2 * dt));
      this.sway.addScaledVector(this.swayVel, dt);
      this.fur.uniforms.uSway.value.copy(this.sway);
      this.fur.uniforms.uWind.value.copy(windVec);
    } else {
      this.fur.uniforms.uSway.value.set(0, 0, 0);
      this.fur.uniforms.uWind.value.set(0, 0, 0);
    }
    this.fur.uniforms.uTime.value = this.simTime;

    // Smoothly spring interactive hover/drag cursor-brushed fur back to rest
    const furDecay = this.hoverSliding ? 2.1 : 3.2;
    if (!this.press || this.press.mode === 'orbit' || this.press.mode === 'carry') {
      this.touchFurStrength = Math.max(0, this.touchFurStrength - dt * furDecay);
      this.touchFurDir.multiplyScalar(Math.exp(-5.0 * dt));
    }
    this.fur.uniforms.uTouchPos.value.copy(this.touchFurPos);
    this.fur.uniforms.uTouchDir.value.copy(this.touchFurDir);
    this.fur.uniforms.uTouchStrength.value = this.touchFurStrength;

    // Seamless GPU color-morph lerp across 253k fur strands, face clay, lips, eyelids, hands, feet & undercoat
    if (this.colorMorphActive) {
      const k = 1 - Math.exp(-12.5 * dt);
      const fu = this.fur.uniforms;
      fu.uBaseCol.value.lerp(this.tgtBase, k);
      fu.uDeepCol.value.lerp(this.tgtDeep, k);
      fu.uMidCol.value.lerp(this.tgtMid, k);
      fu.uCreamCol.value.lerp(this.tgtCream, k);
      fu.uBellyCol.value.lerp(this.tgtBelly, k);

      this.curBase.lerp(this.tgtBase, k);
      this.curDeep.lerp(this.tgtDeep, k);
      this.curUnder.lerp(this.tgtUnder, k);
      this.curSkin.lerp(this.tgtSkin, k);

      this.face.skinMat.color.lerp(this.tgtSkin, k);
      this.face.skinMat.sheenColor.lerp(this.tgtCream, k);
      this.face.lipMat.color.copy(this.face.skinMat.color);
      this.face.lipMat.sheenColor.copy(this.face.skinMat.sheenColor);
      this.face.socketMat.color.copy(this.face.skinMat.color).multiplyScalar(0.94);
      this.face.socketMat.sheenColor.copy(this.face.skinMat.sheenColor);
      this.face.creaseMat.color.copy(this.face.skinMat.color).multiplyScalar(0.42);

      this.pawMat.color.lerp(this.tgtPaw, k);
      this.pawMat.sheenColor.lerp(this.tgtCream, k);
      this.handMat.color.copy(this.pawMat.color);
      this.handMat.sheenColor.copy(this.pawMat.sheenColor);
      this.bodyMat.sheenColor.lerp(this.tgtCream, k);
      this.curLimbUnder.copy(this.curUnder).multiplyScalar(0.76);
      this.limbUnderMat.color.copy(this.curLimbUnder);
      this.curCrease.copy(this.curSkin).multiplyScalar(0.32);
      this.limbCreaseMat.color.copy(this.curCrease);

      this.stepBodyUndercoatColors(this.curSkin, this.curBase, this.curDeep, this.curUnder);

      const err =
        Math.abs(fu.uBaseCol.value.r - this.tgtBase.r) +
        Math.abs(fu.uBaseCol.value.g - this.tgtBase.g) +
        Math.abs(fu.uBaseCol.value.b - this.tgtBase.b) +
        Math.abs(this.curSkin.r - this.tgtSkin.r) +
        Math.abs(this.curSkin.g - this.tgtSkin.g) +
        Math.abs(this.curSkin.b - this.tgtSkin.b);
      if (err < 0.004) {
        if (this.customColorActive) {
          this.colorMorphActive = false;
        } else {
          this.applyPaletteAndSkin();
        }
      }
    }

    // Self-adaptive website ambient lighting (matches bright white cards, warm gradients & dark sections)
    if (this.envLightActive && this.isWidget) {
      const kl = 1 - Math.exp(-3.5 * dt);
      const t = this.envLightTarget;
      this.envLightColor.setRGB(0.65 + t.r * 0.35, 0.65 + t.g * 0.35, 0.65 + t.b * 0.35);
      this.studio.hemiLight.color.lerp(this.envLightColor, kl);
      this.studio.hemiLight.intensity += ((0.42 + t.lum * 0.42) - this.studio.hemiLight.intensity) * kl;
      this.studio.sunLight.intensity += ((1.52 + t.lum * 0.42) - this.studio.sunLight.intensity) * kl;
      this.studio.rimLight.intensity += ((1.72 - t.lum * 0.52) - this.studio.rimLight.intensity) * kl;
      this.studio.scene.environmentIntensity += ((0.78 + t.lum * 0.32) - this.studio.scene.environmentIntensity) * kl;
    }

    // Eye tracking toward pointer, toy ball, or curious glance
    let gx = Math.sin(this.simTime * 0.55) * 0.22;
    let gy = Math.sin(this.simTime * 0.85) * 0.12;
    if (this.press) {
      const r = this.canvas.getBoundingClientRect();
      const sc = this.projectToScreen(this.pos);
      gx = clamp((this.press.x - r.left - sc.x) / 210, -1, 1);
      gy = clamp(-(this.press.y - r.top - sc.y) / 210, -1, 1);
    } else if (this.act === 'eat' && this.cookieMesh.visible) {
      gx = clamp((this.cookieMesh.position.x - this.pos.x) * 0.9, -1, 1);
      gy = clamp((this.cookieMesh.position.y - this.pos.y) * 0.85, -1, 1);
    } else if (this.act === 'bubbles' && this.bubbleFx.activeCount > 0) {
      const target = this.bubbleFx.getTrackTarget(this.pos);
      if (target) {
        gx = clamp((target.x - this.pos.x) * 0.75, -1, 1);
        gy = clamp((target.y - this.pos.y) * 0.75, -1, 1);
      }
    } else if (this.act === 'play' && this.toyPhysics.ball.active) {
      gx = clamp((this.toyPhysics.ball.position.x - this.pos.x) * 0.65, -1, 1);
      gy = clamp((this.toyPhysics.ball.position.y - this.pos.y) * 0.65, -1, 1);
    } else if (this.act === 'dizzy') {
      gx = Math.cos(this.simTime * 11);
      gy = Math.sin(this.simTime * 11);
    }
    this.gazeX += (gx - this.gazeX) * Math.min(1, dt * 4.5);
    this.gazeY += (gy - this.gazeY) * Math.min(1, dt * 4.5);

    this.face.update(pose, this.gazeX, this.gazeY, dt);

    // Transform root & body rig with squash/stretch & weight transfer
    this.crouch += (pose.crouch - this.crouch) * Math.min(1, dt * 10);
    let stepLift = 0;
    let shiftTarget = 0;
    for (const f of this.feet) {
      if (f.step) {
        const h = Math.sin(Math.PI * f.step.t);
        stepLift += h * 0.065;
        shiftTarget -= f.side * h * 0.085;
      }
    }
    this.weightShift += (shiftTarget - this.weightShift) * Math.min(1, dt * 12);
    this.leanPitch += (pose.leanX - this.leanPitch) * Math.min(1, dt * 6);

    const sq = clamp(this.softBody.squash.value, -0.17, 0.24);
    const isSwinging = this.roamGrab === 'swing';
    const SWING_GRIP_X = 0.72;
    const SWING_GRIP_Y = 1.30;
    const SWING_GRIP_Z = 0.22;
    if (isSwinging) {
      // Exact rigid-body pendulum pivot around the two fixed world grip points (±SWING_GRIP_X, SWING_GRIP_Y, SWING_GRIP_Z):
      // rotating pet by +theta swings the belly & feet while keeping the overhead grip bar stationary!
      const theta = this.roamSwingAngle;
      this.pet.position.set(
        this.pos.x + SWING_GRIP_Y * Math.sin(theta),
        this.pos.y + SWING_GRIP_Y * (1 - Math.cos(theta)),
        this.pos.z,
      );
      this.pet.rotation.set(-0.04, this.faceYaw, theta, 'YXZ');
    } else {
      this.pet.position.set(
        this.pos.x + Math.cos(this.faceYaw) * this.weightShift,
        this.pos.y + pose.bopY * 0.45 + stepLift - this.crouch,
        this.pos.z - Math.sin(this.faceYaw) * this.weightShift,
      );
      this.pet.rotation.set(
        this.leanPitch,
        this.faceYaw + pose.twistY,
        this.softBody.tiltZ.value + this.weightShift * 0.45 + (this.roamDragging ? this.roamDragTilt : 0),
        'YXZ',
      );
    }
    if (this.roamDragging) this.roamDragTilt *= Math.exp(-7.5 * dt);

    this.rig.scale.set(1 - sq * 0.42, 1 + sq, 1 - sq * 0.42);
    // Keep torso anchored cleanly above hips on landing compression (prevents legs collapsing inside belly!)
    this.rig.position.y = sq * 0.36;
    const flipping = !isSwinging && this.jumpPhysics.flipActive && (this.pos.y > 0.02 || this.jumpPhysics.activePhase === 'rise' || this.jumpPhysics.activePhase === 'apex' || this.jumpPhysics.activePhase === 'fall');
    const flipAngle = flipping ? this.jumpPhysics.flipAngle(this.flipDirection) : 0;
    this.lastFlipAngle = flipAngle;
    if (isSwinging) {
      this.rig.rotation.set(pose.headNod * 0.35 - this.gazeY * 0.06, this.gazeX * 0.14, 0);
    } else {
      this.rig.rotation.set(pose.headNod * 0.55 - this.gazeY * 0.08 + flipAngle, this.gazeX * 0.16, pose.headTiltZ);
    }

    // Subtle secondary wobble on crown hair tuft
    this.tuftGroup.rotation.set(this.sway.z * 0.36, 0, -this.sway.x * 0.45);

    this.pet.updateMatrixWorld(true);
    // Transform world gravity (0, -1, 0) into rig-local space so body fur physically droops downward during flips & swings!
    this.rig.getWorldQuaternion(this.tmpInvQuat).invert();
    this.fur.uniforms.uGravityDir.value.set(0, -1, 0).applyQuaternion(this.tmpInvQuat).normalize();

    // 3D cry tear spray, floor splash micro-droplets, expanding puddle ripples, and sob mist puffs
    if (pose.cryAmount > 0.08) {
      this.face.eyes[0].root.getWorldPosition(this.cryEyeL);
      this.face.eyes[1].root.getWorldPosition(this.cryEyeR);
    }
    this.cryFx.update(dt, pose.cryAmount, this.simTime, this.cryEyeL, this.cryEyeR, this.faceYaw);

    // Soap bubbles wave + eye-tracking pops + confetti celebration burst physics
    if (this.act === 'bubbles') {
      this.bubbleWaveTimer -= dt;
      if (this.bubbleWaveTimer <= 0) {
        this.bubbleWaveTimer = 2.0;
        this.bubbleFx.emitWave(this.pos, this.faceYaw, 10);
      }
    }
    const poppedBubbles = this.bubbleFx.update(dt, this.simTime);
    if (poppedBubbles > 0) {
      this.sound.playBubblePop();
    }
    this.confettiFx.update(dt, this.simTime);
    if (this.act === 'sing') {
      this.singNoteTimer -= dt;
      if (this.singNoteTimer <= 0) {
        this.singNoteTimer = 0.65;
        this.emitFx(pick(['♪', '♫']), pick(['#34d399', '#8be026', '#fbbf24']), 1);
      }
    }

    // Real physics eating: parabolic tossed cookie arc, held between hands, 3 progressive bites + floor-bouncing crumbs!
    const mouthFw = new THREE.Vector3(Math.sin(this.faceYaw), 0, Math.cos(this.faceYaw));
    const mouthRt = new THREE.Vector3(Math.cos(this.faceYaw), 0, -Math.sin(this.faceYaw));
    const mouthWorld = this.pos
      .clone()
      .add(new THREE.Vector3(0, -0.22 - this.crouch + pose.bopY * 0.4, 0))
      .addScaledVector(mouthFw, 1.08);
    if (this.act === 'eat') {
      const p = clamp((this.simTime - this.actStart) / Math.max(0.6, this.actUntil - this.actStart), 0, 1);
      if (p < 0.28) {
        // Real ballistic gravity toss solving exact launch velocity into Mossy's waiting hands/mouth
        const tossDur = 0.28;
        const u = p / tossDur;
        const gY = -14.5;
        const startPos = this.pos
          .clone()
          .addScaledVector(mouthRt, 1.15)
          .addScaledVector(mouthFw, 1.55)
          .add(new THREE.Vector3(0, 1.75, 0));
        const dx = mouthWorld.x - startPos.x;
        const dy = mouthWorld.y - startPos.y;
        const dz = mouthWorld.z - startPos.z;
        const vy0 = (dy - 0.5 * gY * tossDur * tossDur) / tossDur;
        const t = u * tossDur;
        this.cookieMesh.visible = true;
        this.cookieMesh.scale.setScalar(1.0);
        this.cookieMesh.position.set(
          startPos.x + dx * u,
          startPos.y + vy0 * t + 0.5 * gY * t * t,
          startPos.z + dz * u,
        );
        this.cookieMesh.rotation.set(u * 7.5, u * 4.2, u * 9.0);
      } else if (p < 0.76) {
        this.cookieMesh.visible = true;
        const handLW = this.arms[0].hand.getWorldPosition(this.tmpVecA);
        const handRW = this.arms[1].hand.getWorldPosition(this.tmpVecB);
        const gripMidX = (handLW.x + handRW.x) * 0.5;
        const gripMidY = (handLW.y + handRW.y) * 0.5;
        const gripMidZ = (handLW.z + handRW.z) * 0.5;
        const chewBob = Math.sin((p - 0.28) * Math.PI * 12) * 0.025;
        // Anchor cookie between both hands pulled smoothly up toward the mouth while chewing
        this.cookieMesh.position.set(
          gripMidX * 0.55 + mouthWorld.x * 0.45 + mouthFw.x * 0.06,
          gripMidY * 0.55 + mouthWorld.y * 0.45 + chewBob,
          gripMidZ * 0.55 + mouthWorld.z * 0.45 + mouthFw.z * 0.06,
        );
        this.cookieMesh.rotation.set(0.32, this.faceYaw + 0.22, Math.sin(p * 30) * 0.14);

        if (this.bitesTaken < 1 && p >= 0.28) {
          this.bitesTaken = 1;
          this.cookieMesh.scale.set(0.84, 0.72, 0.88);
          this.sound.playCrunch(0, 0.16);
          this.spawnCookieCrumbs(mouthWorld, 6);
          this.softBody.addSquashVelocity(-1.8);
        } else if (this.bitesTaken < 2 && p >= 0.48) {
          this.bitesTaken = 2;
          this.cookieMesh.scale.set(0.58, 0.46, 0.72);
          this.sound.playCrunch(0, 0.14);
          this.spawnCookieCrumbs(mouthWorld, 6);
          this.softBody.addSquashVelocity(-1.5);
        } else if (this.bitesTaken < 3 && p >= 0.68) {
          this.bitesTaken = 3;
          this.cookieMesh.scale.set(0.28, 0.22, 0.42);
          this.sound.playCrunch(0, 0.12);
          this.spawnCookieCrumbs(mouthWorld, 6);
          this.softBody.addSquashVelocity(-1.6);
        }
      } else {
        this.cookieMesh.visible = false;
        if (!this.swallowedThisEat) {
          this.swallowedThisEat = true;
          this.sound.playGulp();
          this.softBody.addSquashVelocity(-3.8);
          this.emitFx('✦', '#fbbf24', 3);
        }
      }
    }

    // Step reusable 3D physics cookie crumbs (gravity, restitution floor bounce, spin, fade)
    for (const c of this.crumbs) {
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= c.maxLife) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      c.vel.y -= 14.5 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      const floorY = MOSSY_METRICS.FLOOR_Y + 0.032;
      if (c.mesh.position.y < floorY) {
        c.mesh.position.y = floorY;
        if (Math.abs(c.vel.y) > 0.35) {
          c.vel.y = -c.vel.y * 0.42;
        } else {
          c.vel.y = 0;
        }
        c.vel.x *= Math.pow(0.08, dt);
        c.vel.z *= Math.pow(0.08, dt);
        c.spin.multiplyScalar(Math.pow(0.06, dt));
      }
      const fadeT = clamp((c.life - c.maxLife * 0.65) / (c.maxLife * 0.35), 0, 1);
      if (fadeT > 0) c.mesh.scale.multiplyScalar(Math.max(0.01, 1 - fadeT * 0.25));
    }

    // Step soft feathery floor dust puff sprites radiating outward on landing impact
    for (const p of this.landingPuffs) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const u = p.life / p.maxLife;
      const dampXZ = Math.pow(0.08, dt);
      p.vel.x *= dampXZ;
      p.vel.z *= dampXZ;
      p.vel.y = Math.max(-0.15, p.vel.y - 2.4 * dt);
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.position.y = Math.max(MOSSY_METRICS.FLOOR_Y + 0.1, p.sprite.position.y);
      const grow = 0.48 + u * 0.72;
      p.sprite.scale.set(grow * 1.4, grow * 0.75, 1);
      p.sprite.material.opacity = 0.34 * (1 - u) * (1 - u);
    }

    // Grounded legs + alternating IK stepping
    const fw = new THREE.Vector3(Math.sin(this.faceYaw), 0, Math.cos(this.faceYaw));
    const mvx = (this.pos.x - this.prevPos.x) / dt;
    const mvz = (this.pos.z - this.prevPos.z) / dt;
    this.prevPos.copy(this.pos);
    const ankleY = MOSSY_METRICS.FLOOR_Y + MOSSY_METRICS.ANKLE_HEIGHT;
    const airborne = carrying || this.pos.y > 0.08;
    const legCapsules: CapsuleProxy[] = [];

    this.feet.forEach((f, idx) => {
      const hipLocal = new THREE.Vector3(MOSSY_METRICS.HIP_X * f.side, MOSSY_METRICS.HIP_Y, MOSSY_METRICS.HIP_Z);
      const hipWorld = flipping
        ? this.rig.localToWorld(hipLocal.clone())
        : this.pet.localToWorld(hipLocal.clone());
      if (!flipping && !isSwinging) {
        hipWorld.y = Math.max(hipWorld.y, ankleY + 0.44);
      }
      const spread = 0.46 + pose.footSpreadExtra + Math.max(0, -sq) * 0.52;
      const reach = 0.14 + pose.footReachExtra;
      const ideal = new THREE.Vector3(
        this.pos.x + Math.cos(this.faceYaw) * spread * f.side + fw.x * reach + clamp(mvx, -2.5, 2.5) * 0.15,
        ankleY,
        this.pos.z - Math.sin(this.faceYaw) * spread * f.side + fw.z * reach + clamp(mvz, -2.5, 2.5) * 0.15,
      );

      if (flipping) {
        // Flip legs, knees, and toes together with the rotating rig (tight athletic ball-tuck at apex!)
        f.step = null;
        const flipT = this.jumpPhysics.phaseProgress;
        const tuck = Math.sin(Math.PI * flipT);
        const flipFootLocal = new THREE.Vector3(
          (MOSSY_METRICS.HIP_X + 0.06) * f.side,
          MOSSY_METRICS.HIP_Y - (0.64 - tuck * 0.14),
          MOSSY_METRICS.HIP_Z + 0.16 + tuck * 0.18,
        );
        const goal = this.rig.localToWorld(flipFootLocal);
        goal.y = Math.max(ankleY, goal.y);
        const off = goal.clone().sub(hipWorld);
        const maxLen = MOSSY_METRICS.LEG_UPPER_LEN + MOSSY_METRICS.LEG_LOWER_LEN - 0.02;
        if (off.length() > maxLen) goal.copy(hipWorld).add(off.setLength(maxLen));
        f.pos.copy(goal);
        f.vel.set(0, 0, 0);
        f.yaw = this.faceYaw;
      } else if (airborne) {
        // Phase-aware airborne leg kinematics: push-off extension -> joyful apex tuck -> pre-land reach
        f.step = null;
        const jp = this.jumpPhysics.activePhase;
        const asym = idx === 0 ? 1 : -1;
        let dropY = -0.76;
        let fwdZ = 0.06;
        let sideOut = 0.10;
        if (jp === 'rise') {
          dropY = -0.84;
          fwdZ = -0.10;
          sideOut = 0.06;
        } else if (jp === 'apex') {
          dropY = -0.56 + asym * 0.04;
          fwdZ = 0.24 + asym * 0.04;
          sideOut = 0.16;
        } else if (jp === 'fall') {
          dropY = -0.82;
          fwdZ = 0.14;
          sideOut = 0.12;
        }
        const goal = hipWorld.clone().add(
          new THREE.Vector3(
            Math.cos(this.faceYaw) * sideOut * f.side + fw.x * fwdZ + Math.sin(this.simTime * 9 + idx * 3) * (carrying ? 0.06 : 0.02),
            dropY,
            -Math.sin(this.faceYaw) * sideOut * f.side + fw.z * fwdZ + Math.cos(this.simTime * 8 + idx * 3) * (carrying ? 0.07 : 0.02),
          ),
        );
        f.vel.addScaledVector(goal.sub(f.pos), 210 * dt).multiplyScalar(Math.exp(-11 * dt));
        f.pos.addScaledVector(f.vel, dt);
        // HARD CLAMP airborne feet strictly BELOW hips and radially outside torso centerline (legs NEVER enter body!)
        f.pos.y = Math.min(f.pos.y, hipWorld.y - 0.50);
        f.pos.y = Math.max(ankleY, f.pos.y);
        const relX = f.pos.x - this.pos.x;
        const relZ = f.pos.z - this.pos.z;
        const sideDot = relX * Math.cos(this.faceYaw) - relZ * Math.sin(this.faceYaw);
        if (sideDot * f.side < 0.28) {
          const push = (0.28 - sideDot * f.side) * f.side;
          f.pos.x += Math.cos(this.faceYaw) * push;
          f.pos.z -= Math.sin(this.faceYaw) * push;
        }
        const off = f.pos.clone().sub(hipWorld);
        const maxLen = MOSSY_METRICS.LEG_UPPER_LEN + MOSSY_METRICS.LEG_LOWER_LEN - 0.02;
        if (off.length() > maxLen) f.pos.copy(hipWorld).add(off.setLength(maxLen));
        f.pos.y = Math.max(ankleY, f.pos.y);
        f.yaw = this.faceYaw;
      } else {
        f.vel.set(0, 0, 0);
        const other = this.feet[1 - idx]!;
        if (this.roamPeek === 'left' || this.roamPeek === 'right') {
          // Tuck BOTH legs deeply behind the card's vertical edge so zero legs peek out and no horizontal bottom cut is needed!
          f.step = null;
          const hideSide = this.roamPeek === 'left' ? 1 : -1;
          f.pos.set(
            this.pos.x + Math.cos(this.faceYaw) * (hideSide * 0.42 + f.side * 0.08),
            ankleY + 0.14,
            this.pos.z - Math.sin(this.faceYaw) * (hideSide * 0.42 + f.side * 0.08) - 0.22,
          );
          f.yaw = this.faceYaw;
        } else if (isSwinging) {
          // Real dangling pendulum feet rotating with the swinging torso (never glued to FLOOR_Y!)
          f.step = null;
          const kick = Math.sin(this.simTime * 7.8 + idx * Math.PI) * 0.16;
          const hangFootLocal = new THREE.Vector3(
            (MOSSY_METRICS.HIP_X + 0.05) * f.side,
            MOSSY_METRICS.HIP_Y - 0.68 + Math.max(0, kick) * 0.08,
            MOSSY_METRICS.HIP_Z + 0.08 + kick * 0.22,
          );
          f.pos.copy(this.pet.localToWorld(hangFootLocal));
          f.yaw = this.faceYaw;
        } else if (isSideGrab) {
          // Alternating rock-climbing foot steps pressing forward onto the vertical card wall!
          f.step = null;
          const dirSign =
            this.roamGrab === 'sideDownLeft' || this.roamGrab === 'sideDownRight' ? -1 : 1;
          const phase = this.simTime * 8.2 * dirSign + (idx === 0 ? 0 : Math.PI);
          const lift = Math.max(0, Math.sin(phase));
          const pushZ = Math.max(0, -Math.cos(phase)) * 0.24;
          f.pos.set(
            this.pos.x + Math.cos(this.faceYaw) * spread * f.side + fw.x * (reach + 0.14 + pushZ),
            ankleY + 0.08 + lift * 0.30,
            this.pos.z - Math.sin(this.faceYaw) * spread * f.side + fw.z * (reach + 0.14 + pushZ),
          );
          f.yaw = this.faceYaw;
          if (idx === 0) {
            this.roamStepTimer -= dt;
            if (this.roamStepTimer <= 0) {
              this.roamStepTimer = 0.38;
              this.softBody.addSquashVelocity(-0.28);
              this.sound.playFootstep(0.32);
            }
          }
        } else if (this.roamGrab === 'hang') {
          // Gentle kicking/dangling feet while hanging onto text edge!
          f.step = null;
          const kick = Math.sin(this.simTime * 7.5 + idx * Math.PI) * 0.12;
          f.pos.set(
            this.pos.x + Math.cos(this.faceYaw) * spread * f.side + fw.x * (reach + kick),
            ankleY + 0.04 + Math.max(0, kick) * 0.6,
            this.pos.z - Math.sin(this.faceYaw) * spread * f.side + fw.z * (reach + kick),
          );
          f.yaw = this.faceYaw;
        } else if (this.roamWalking || (this.isWidget && this.running && !this.settings.autoBehavior)) {
          // Real alternating FORWARD treadmill gait: foot lifts at back (-cos = -1), swings forward (+cos -> -cos = +1), plants & pushes back!
          const freq = this.running ? 11.2 : 6.0;
          const phase = this.simTime * freq + (idx === 0 ? 0 : Math.PI);
          const swing = Math.max(0, Math.sin(phase));
          const stride = -Math.cos(phase) * (this.running ? 0.22 : 0.14);
          f.pos.set(
            this.pos.x + Math.cos(this.faceYaw) * spread * f.side + fw.x * (reach + stride),
            ankleY + swing * (this.running ? 0.22 : 0.13),
            this.pos.z - Math.sin(this.faceYaw) * spread * f.side + fw.z * (reach + stride),
          );
          f.yaw = this.faceYaw;
          if (idx === 0) {
            this.roamStepTimer -= dt;
            if (this.roamStepTimer <= 0) {
              this.roamStepTimer = this.running ? 0.28 : 0.52;
              this.softBody.addSquashVelocity(-0.34);
              this.sound.playFootstep(this.running ? 0.8 : 0.42);
            }
          }
        } else {
          const err = Math.hypot(ideal.x - f.pos.x, ideal.z - f.pos.z);
          const turned = Math.abs(wrapAngle(this.faceYaw - f.yaw));
          if (!f.step && !other.step && (err > 0.24 || turned > 0.6 || f.pos.y > ankleY + 0.04)) {
            f.step = { t: 0, from: f.pos.clone(), yaw: f.yaw };
          }
          if (f.step) {
            const st = f.step;
            st.t = Math.min(1, st.t + dt / (this.running ? 0.15 : isWalking ? 0.2 : 0.26));
            const ease = st.t * st.t * (3 - 2 * st.t);
            f.pos.lerpVectors(st.from, ideal, ease);
            f.pos.y += Math.sin(Math.PI * st.t) * (this.running ? 0.30 : isWalking ? 0.22 : 0.12);
            f.yaw = st.yaw + wrapAngle(this.faceYaw - st.yaw) * ease;
            if (st.t >= 1) {
              f.step = null;
              f.pos.y = ankleY;
              this.softBody.addSquashVelocity(-0.45);
              this.sound.playFootstep(this.running ? 0.9 : 0.55);
            }
          } else {
            // Grounded safety clamp ensures feet stay cleanly planted right after rapid falls/drags
            f.pos.y = Math.min(f.pos.y, ankleY + 0.02);
          }
        }
      }

      const targetAt = f.pos.clone();
      if (!airborne && !flipping) {
        targetAt.y += idx === 0 ? pose.footLiftL : pose.footLiftR;
      }
      if (!flipping && this.kickState && this.kickState.footIdx === idx) {
        const q = (this.simTime - this.kickState.t) / 0.34;
        if (q < 1) {
          const h = Math.sin(Math.PI * q);
          targetAt.addScaledVector(fw, h * 0.55);
          targetAt.y += h * 0.34;
        } else {
          this.kickState = null;
        }
      }

      const pole = flipping
        ? new THREE.Vector3(0.26 * f.side, 0, 1.0)
            .applyQuaternion(this.rig.getWorldQuaternion(this.tmpQuatA))
            .normalize()
        : fw.clone().add(new THREE.Vector3(Math.cos(this.faceYaw) * 0.26 * f.side, 0, -Math.sin(this.faceYaw) * 0.26 * f.side));
      const ikRes = solveTwoBoneIK(
        hipWorld,
        targetAt,
        MOSSY_METRICS.LEG_UPPER_LEN,
        MOSSY_METRICS.LEG_LOWER_LEN,
        pole,
      );
      f.thigh.position.copy(hipWorld);
      f.thigh.quaternion.copy(ikRes.upperQuat);
      f.shin.position.copy(ikRes.joint);
      f.shin.quaternion.copy(ikRes.lowerQuat);
      f.foot.position.copy(ikRes.end);
      if (flipping) {
        this.rig.getWorldQuaternion(this.tmpQuatA);
        this.tmpQuatB.setFromEuler(this.tmpEuler.set(0.42, f.side * 0.12, 0, 'YXZ'));
        f.foot.quaternion.copy(this.tmpQuatA).multiply(this.tmpQuatB);
      } else {
        const jp = this.jumpPhysics.activePhase;
        const airPitch = jp === 'rise' ? 0.62 : jp === 'apex' ? 0.34 : jp === 'fall' ? -0.14 : 0.42;
        const gaitFreq = this.running ? 11.2 : 6.0;
        const gaitPhase = this.simTime * gaitFreq + (idx === 0 ? 0 : Math.PI);
        const gaitPitch =
          (this.roamWalking || (this.isWidget && this.running && !this.settings.autoBehavior)) && Math.sin(gaitPhase) > 0
            ? Math.sin(gaitPhase * 2) * 0.22
            : 0;
        f.foot.rotation.set(
          airborne ? airPitch : f.step ? Math.sin(f.step.t * Math.PI * 2) * 0.28 : gaitPitch,
          f.yaw + f.side * 0.12,
          0,
          'YXZ',
        );
      }
      f.shadow.position.set(ikRes.end.x, MOSSY_METRICS.FLOOR_Y + 0.005, ikRes.end.z);
      const liftH = Math.max(0, ikRes.end.y - ankleY);
      f.shadow.scale.setScalar(clamp(1.0 + liftH * 0.18, 0.9, 1.55) * clamp(1 - liftH * 0.28, 0.38, 1));

      legCapsules.push({
        name: `leg_${idx}`,
        a: { x: hipWorld.x, y: hipWorld.y, z: hipWorld.z },
        b: { x: ikRes.end.x, y: ikRes.end.y, z: ikRes.end.z },
        radius: 0.22,
      });
    });

    // Collision-aware arms: hands NEVER clip through Mossy's stomach or eyes!
    // During bottom-card swing, lock both fists to exact fixed world grip points (±SWING_GRIP_X, SWING_GRIP_Y, SWING_GRIP_Z)
    // and stretch each arm independently so the outer arm pulls taut while the inner elbow bends naturally!
    const isHanging = this.roamGrab === 'hang';
    const shoulderLift = isSwinging ? 0.28 : isHanging ? 0.22 : isSideGrab ? 0.16 : 0;
    const armCapsules: CapsuleProxy[] = [];
    this.arms.forEach((arm, idx) => {
      const shLocal = new THREE.Vector3(
        MOSSY_METRICS.SHOULDER_X * arm.side,
        MOSSY_METRICS.SHOULDER_Y + shoulderLift,
        MOSSY_METRICS.SHOULDER_Z,
      );
      let rawTarget: [number, number, number];
      let targetStretch = 1.0;
      if (isSwinging) {
        const gripWorld = new THREE.Vector3(
          this.pos.x + arm.side * SWING_GRIP_X,
          this.pos.y + SWING_GRIP_Y,
          this.pos.z + SWING_GRIP_Z,
        );
        const gripLocal = this.rig.worldToLocal(gripWorld);
        rawTarget = [gripLocal.x, gripLocal.y, gripLocal.z];
        const dist = shLocal.distanceTo(gripLocal);
        targetStretch = clamp(
          (dist + 0.02) / (MOSSY_METRICS.ARM_UPPER_LEN + MOSSY_METRICS.ARM_FORE_LEN),
          1.0,
          1.76,
        );
        if (idx === 0) this.swingArmStretchL = targetStretch;
        else this.swingArmStretchR = targetStretch;
      } else {
        rawTarget = idx === 0 ? pose.handTargetL : pose.handTargetR;
        const desiredStretch =
          isHanging || isSideGrab
            ? clamp(
                (shLocal.distanceTo(new THREE.Vector3(rawTarget[0], rawTarget[1], rawTarget[2])) + 0.02) /
                  (MOSSY_METRICS.ARM_UPPER_LEN + MOSSY_METRICS.ARM_FORE_LEN),
                1.0,
                isSideGrab ? 1.62 : 1.76,
              )
            : 1.0;
        if (idx === 0) {
          this.swingArmStretchL += (desiredStretch - this.swingArmStretchL) * Math.min(1, dt * 10);
          targetStretch = this.swingArmStretchL;
        } else {
          this.swingArmStretchR += (desiredStretch - this.swingArmStretchR) * Math.min(1, dt * 10);
          targetStretch = this.swingArmStretchR;
        }
      }
      const armStretch = targetStretch;
      const effUpperLen = MOSSY_METRICS.ARM_UPPER_LEN * armStretch;
      const effForeLen = MOSSY_METRICS.ARM_FORE_LEN * armStretch;
      const effMaxReach = effUpperLen + effForeLen - 0.01;
      const safeTarget = this.collision.resolveHandTargetLocal(
        { x: rawTarget[0], y: rawTarget[1], z: rawTarget[2] },
        { x: shLocal.x, y: shLocal.y, z: shLocal.z },
        0.16,
        effMaxReach,
      );

      if (isSwinging) {
        // Lock fists rigidly onto the real card lip with zero spring lag!
        arm.vel.set(0, 0, 0);
        arm.pos.set(safeTarget.x, safeTarget.y, safeTarget.z);
      } else {
        const tVec = new THREE.Vector3(safeTarget.x, safeTarget.y, safeTarget.z);
        arm.vel.addScaledVector(tVec.sub(arm.pos), 195 * dt).multiplyScalar(Math.exp(-12 * dt));
        arm.pos.addScaledVector(arm.vel, dt);
      }

      // Re-clamp spring-overshot hand strictly outside stomach/chest
      const clampedPos = this.collision.resolveHandTargetLocal(
        { x: arm.pos.x, y: arm.pos.y, z: arm.pos.z },
        { x: shLocal.x, y: shLocal.y, z: shLocal.z },
        0.15,
        effMaxReach,
      );
      arm.pos.set(clampedPos.x, clampedPos.y, clampedPos.z);

      const pole = isSwinging
        ? new THREE.Vector3(arm.side * 0.92, 0.28, -0.35)
        : new THREE.Vector3(arm.side * 0.85, -0.25, -0.65);
      const ikRes = solveTwoBoneIK(
        shLocal,
        arm.pos,
        effUpperLen,
        effForeLen,
        pole,
      );
      arm.upper.position.copy(shLocal);
      arm.upper.quaternion.copy(ikRes.upperQuat);
      arm.upper.scale.set(1, armStretch, 1);
      arm.fore.position.copy(ikRes.joint);
      arm.fore.quaternion.copy(ikRes.lowerQuat);
      arm.fore.scale.set(1, armStretch, 1);
      arm.hand.position.copy(ikRes.end);
      arm.hand.scale.setScalar(pose.handScalePeek);
      const wantForeQuat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, -1, 0),
        ikRes.end.clone().sub(ikRes.joint).normalize(),
      );
      // Bias hand orientation upright & forward-facing so curled fingers wrap neatly behind the card edge
      arm.hand.quaternion.identity().slerp(wantForeQuat, isSwinging ? 0.14 : 0.28);

      const curlTarget = idx === 0 ? pose.handCurlL : pose.handCurlR;
      arm.curl += (curlTarget - arm.curl) * Math.min(1, dt * 10);
      // Subtle cohesive squeeze/relax flex on the single sculpted clay fist (zero disjointed finger wobble)
      const fistPivot = arm.fingers[0]?.a;
      if (fistPivot) {
        const flex = (arm.curl - 0.85) * 0.18;
        fistPivot.rotation.set(0.06 - flex * 0.25, -arm.side * (0.22 - flex * 0.30), -arm.side * 0.16);
        fistPivot.scale.set(1 - flex * 0.08, 1 + flex * 0.05, 1 + flex * 0.12);
      }

      const shW = this.rig.localToWorld(shLocal.clone());
      const endW = this.rig.localToWorld(ikRes.end.clone());
      armCapsules.push({
        name: `arm_${idx}`,
        a: { x: shW.x, y: shW.y, z: shW.z },
        b: { x: endW.x, y: endW.y, z: endW.z },
        radius: 0.19,
      });
    });

    // Sync world collision capsules and step XPBD cloth simulation
    this.collision.setLimbCapsules(armCapsules, legCapsules);
    this.rig.updateMatrixWorld(true);
    this.tmpInvRig.copy(this.rig.matrixWorld).invert();
    this.wardrobe.stepCloth(dt, this.rig.matrixWorld, this.tmpInvRig, this.collision, {
      substeps: QUALITY_PRESETS[this.settings.quality].clothSubsteps,
      wind: { x: windVec.x * 8.5, y: windVec.y * 2.5, z: windVec.z * 8.5 },
      time: this.simTime,
      enabled: this.settings.physics.clothSim && !this.settings.reducedMotion,
    });

    // Toy ball physics
    if (this.toyPhysics.ball.active) {
      const res = this.toyPhysics.step(
        dt,
        MOSSY_METRICS.FLOOR_Y,
        this.cameraRig.walkLimitX,
        new THREE.Vector3(this.pos.x, this.pos.y - this.crouch, this.pos.z),
        1.12,
        (sp) => this.sound.playBallBounce(sp),
        (n, sp) => {
          if (sp > 2.0) {
            this.softBody.addSquashVelocity(-1.8);
            this.softBody.addLocalImpulse(
              { x: n.x * 0.9, y: n.y * 0.8, z: n.z * 0.8 },
              { x: -n.x, y: -n.y, z: -n.z },
              0.16,
              0.45,
            );
          }
        },
      );
      void res;
      this.toyMesh.position.copy(this.toyPhysics.ball.position);
      this.toyMesh.rotation.z -= (this.toyPhysics.ball.velocity.x * dt) / this.toyPhysics.ball.radius;
      this.toyMesh.rotation.x += (this.toyPhysics.ball.velocity.z * dt) / this.toyPhysics.ball.radius;
      this.toyShadow.visible = true;
      this.toyShadow.position.set(
        this.toyPhysics.ball.position.x,
        MOSSY_METRICS.FLOOR_Y + 0.006,
        this.toyPhysics.ball.position.z,
      );
      this.toyShadow.scale.setScalar(
        clamp(1 - (this.toyPhysics.ball.position.y - (MOSSY_METRICS.FLOOR_Y + this.toyPhysics.ball.radius)) * 0.25, 0.25, 1),
      );
      if (
        this.act !== 'play' &&
        Math.hypot(this.toyPhysics.ball.velocity.x, this.toyPhysics.ball.velocity.z) < 0.25 &&
        this.simTime > this.toyPhysics.ball.cooldown + 6
      ) {
        this.toyPhysics.ball.active = false;
        this.toyMesh.visible = false;
        this.toyShadow.visible = false;
      }
    }

    // Contact shadow follows Mossy smoothly — hide floating floor disc when suspended on side peeks, corners, hang or swing!
    const suspendedOffFloor =
      this.roamPeek === 'left' ||
      this.roamPeek === 'right' ||
      this.roamGrab === 'hang' ||
      this.roamGrab === 'swing' ||
      isSideGrab;
    this.studio.contactShadow.visible = !suspendedOffFloor;
    this.feet[0].shadow.visible = !suspendedOffFloor;
    this.feet[1].shadow.visible = !suspendedOffFloor;
    this.studio.contactShadow.position.set(this.pos.x, MOSSY_METRICS.FLOOR_Y + 0.004, this.pos.z);
    this.studio.contactShadow.scale.setScalar(clamp(1 - this.pos.y * 0.22, 0.35, 1.0));

    // Update camera, run adaptive planar reflection pass (hiding floor shadow overlays), and render main pass
    this.cameraRig.update(dt, this.studio.camera, this.settings.reducedMotion, this.press?.mode === 'orbit');
    if (!this.isWidget) {
      const hiddenFloorOverlays: THREE.Object3D[] = [
        this.studio.floorShadowPlane,
        this.studio.shadowReceiver,
        this.studio.contactShadow,
        this.toyShadow,
        this.feet[0].shadow,
        this.feet[1].shadow,
      ];
      this.studio.reflector.renderReflection(
        this.renderer,
        this.studio.scene,
        this.studio.camera,
        hiddenFloorOverlays,
        this.currentFrameMs,
        this.settings.quality === 'balanced',
      );
    }
    this.renderer.render(this.studio.scene, this.studio.camera);

    // Push throttled HUD snapshot to React (~15 Hz keeps React zero-overhead!)
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.066;
      const speechText = this.simTime < this.speechUntil ? this.speech : null;
      const flipSin = Math.sin(this.lastFlipAngle);
      const flipCos = Math.cos(this.lastFlipAngle);
      const isFlippingNow = Math.abs(this.lastFlipAngle) > 0.02;
      const jp = this.jumpPhysics.activePhase;
      const jumpLiftY = this.hostBubble
        ? isFlippingNow
          ? -Math.abs(Math.sin(this.lastFlipAngle * 0.5)) * 42
          : jp === 'rise'
            ? -24
            : jp === 'apex'
              ? -36
              : jp === 'fall'
                ? -16
                : jp === 'recover'
                  ? 8
                  : 0
        : isFlippingNow
          ? -14
          : jp === 'rise'
            ? -12
            : jp === 'apex'
              ? -18
              : jp === 'recover'
                ? 8
                : 0;
      const flipSwingX = isFlippingNow ? flipSin * (this.hostBubble ? 42 : 96) : 0;
      const bubbleScale = isFlippingNow ? 1.04 + Math.abs(Math.sin(this.lastFlipAngle * 0.5)) * 0.1 : jp === 'apex' ? 1.08 : jp === 'recover' ? 0.94 : 1.0;
      // Rotate upside-down with Mossy on backflips; tilt playfully on corner peeks, side-climbs & leans
      const bubbleTiltDeg = isFlippingNow
        ? (this.lastFlipAngle * 180) / Math.PI
        : this.roamGrab === 'swing'
          ? clamp((this.roamSwingAngle * 180) / Math.PI * 0.48, -14, 14)
          : this.roamGrab === 'sideUpLeft' || this.roamGrab === 'sideDownLeft'
            ? -8
            : this.roamGrab === 'sideUpRight' || this.roamGrab === 'sideDownRight'
              ? 8
              : this.roamPeek === 'left'
                ? -10
                : this.roamPeek === 'right'
                  ? 10
                  : clamp(this.softBody.tiltZ.value * 24, -8, 8);
      const hasTallHat =
        this.outfit === 'santahat' ||
        this.outfit === 'partyhat' ||
        this.outfit === 'beanie' ||
        this.outfit === 'winter';
      const bubbleAnchor = this.projectToScreen(
        new THREE.Vector3(this.pos.x, this.pos.y + (hasTallHat ? 2.42 : 2.02), this.pos.z),
      );
      const bubbleYOffset = this.hostBubble && isFlippingNow ? (1 - flipCos) * -8 + jumpLiftY : jumpLiftY + (isFlippingNow ? Math.abs(1 - flipCos) * 24 : 0);

      if (this.hostBubble && window.parent !== window) {
        const key = speechText ? `${speechText}|${Math.round(flipSwingX)}|${Math.round(bubbleYOffset)}|${Math.round(bubbleTiltDeg)}` : '';
        if (key !== this.lastHostSpeech) {
          this.lastHostSpeech = key;
          window.parent.postMessage(
            {
              mossyEvent: 'speech',
              text: speechText,
              offsetX: flipSwingX,
              offsetY: bubbleYOffset,
              tiltDeg: bubbleTiltDeg,
              scale: bubbleScale,
              flipAngle: this.lastFlipAngle,
            },
            '*',
          );
        }
      }

      this.callbacks.onHud({
        mood: computeMoodLabel(this.act, this.needs),
        action: this.act,
        needs: { ...this.needs },
        speech: speechText,
        speechScreenX: bubbleAnchor.x + flipSwingX,
        speechScreenY: bubbleAnchor.y + bubbleYOffset,
        speechTiltDeg: bubbleTiltDeg,
        speechScale: bubbleScale,
        isHostBubble: this.hostBubble,
        furColor: this.furColor,
        skinTone: this.skinTone,
        outfit: this.outfit,
        spin: this.cameraRig.spin,
        isSleeping: sleeping,
        isWidget: this.isWidget,
        lastZone: this.lastZone,
        diagnostics: {
          fps: this.currentFps,
          frameTimeMs: this.currentFrameMs,
          strandCount: this.fur.totalStrands,
          clothParticles: this.wardrobe.getActiveClothParticleCount(),
          activeAction: this.act,
          quality: this.settings.quality,
          modelSource: this.modelSource,
          gpuRenderer: this.gpuRenderer,
          reflectionStatus:
            this.studio.reflector.effectiveRate === 'off'
              ? 'off'
              : `${this.studio.reflector.activeWidth}×${this.studio.reflector.activeHeight} (${this.studio.reflector.effectiveRate})`,
        },
      });
    }

    // Periodic save
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) {
      this.saveTimer = 5;
      saveNeeds(this.needs);
      saveBondStats(this.bond);
    }
  };

  public dispose(): void {
    this.disposed = true;
    if (this.isWidget && !parseEmbedConfig(window.location.search, window.location.hash).isWidget) {
      delete document.documentElement.dataset['widget'];
    }
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('lostpointercapture', this.resetPointerState);
    window.removeEventListener('blur', this.resetPointerState);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('message', this.handleMessage);
    this.fur.dispose();
    this.face.dispose();
    this.cryFx.dispose();
    this.bubbleFx.dispose();
    this.confettiFx.dispose();
    for (const p of this.landingPuffs) {
      p.sprite.material.dispose();
    }
    this.landingPuffTex?.dispose();
    this.wardrobe.dispose();
    this.studio.dispose();
    this.skinPbr.dispose();
    this.bodyMat.dispose();
    this.limbUnderMat.dispose();
    this.pawMat.dispose();
    this.handMat.dispose();
    this.limbCreaseMat.dispose();
    this.nailMat.dispose();
    this.sound.dispose();
    this.renderer.dispose();
  }
}
