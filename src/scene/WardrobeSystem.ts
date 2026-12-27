import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { OutfitId, Vec3Like } from '../core/types';
import { ClothPatch, resolveCrossClothCollisions } from '../physics/ClothSim';
import { SantaCapCloth } from '../physics/SantaCapCloth';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { MOSSY_METRICS } from '../physics/CollisionWorld';
import { createFabricKnitPbrMaps, type PbrMapSet } from './PbrTextures';

/**
 * Wardrobe system combining Blender-fitted rigid/contour garments (from wardrobe.glb)
 * with live XPBD cloth simulations for scarf tails, hoodie drawstrings, beanie pom,
 * and party-hat tassel. Keeps feet sneakers attached directly to animated foot groups.
 */
export class WardrobeSystem {
  public readonly rigGroup = new THREE.Group();
  private readonly clothWorldGroup = new THREE.Group();

  private readonly scarfGroup = new THREE.Group();
  private readonly tshirtGroup = new THREE.Group();
  private readonly hoodieGroup = new THREE.Group();
  private readonly beanieGroup = new THREE.Group();
  private readonly santaGroup = new THREE.Group();
  private readonly partyHatGroup = new THREE.Group();
  private readonly glassesGroup = new THREE.Group();
  private readonly sneakerLeft = new THREE.Group();
  private readonly sneakerRight = new THREE.Group();

  public readonly clothPatches: ClothPatch[] = [];
  private readonly scarfTails: ClothPatch[] = [];
  private readonly hoodieStrings: ClothPatch[] = [];
  private readonly partyTassel: ClothPatch;
  private readonly beaniePom: ClothPatch;
  private readonly santaCap: SantaCapCloth;

  private activeOutfit: OutfitId = 'none';
  private visualOutfit: OutfitId = 'none';
  private wearPhase: 'none' | 'putOn' | 'takeOff' = 'none';
  private wearT = 1;
  private wearDur = 0.68;
  private wearLiftY = 0;
  private readonly tmpWearMat = new THREE.Matrix4();
  private readonly tmpWearInv = new THREE.Matrix4();
  private readonly tmpWearTrans = new THREE.Matrix4();
  private onTakeOffComplete: (() => void) | null = null;
  private loader = new GLTFLoader();
  private glbLoaded = false;
  private readonly fabricPbr: PbrMapSet;

  constructor(
    rigParent: THREE.Object3D,
    scene: THREE.Scene,
    footLeft: THREE.Object3D,
    footRight: THREE.Object3D,
  ) {
    this.rigGroup.name = 'WardrobeRig';
    rigParent.add(this.rigGroup);
    this.clothWorldGroup.name = 'WardrobeClothWorld';
    scene.add(this.clothWorldGroup);

    this.rigGroup.add(
      this.scarfGroup,
      this.tshirtGroup,
      this.hoodieGroup,
      this.beanieGroup,
      this.santaGroup,
      this.partyHatGroup,
      this.glassesGroup,
    );
    footLeft.add(this.sneakerLeft);
    footRight.add(this.sneakerRight);

    // Procedural woven knit/fleece PBR normal + roughness maps for realistic fabric grazing light
    this.fabricPbr = createFabricKnitPbrMaps();

    // Textured knit/fleece materials for cloth ribbons
    const scarfClothMat = new THREE.MeshPhysicalMaterial({
      color: 0xd92f46,
      normalMap: this.fabricPbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: this.fabricPbr.roughnessMap,
      roughness: 0.96,
      metalness: 0,
      sheen: 0.35,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color(0xff9aa8),
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    const stringMat = new THREE.MeshStandardMaterial({
      color: 0xf4f4f0,
      normalMap: this.fabricPbr.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.78,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const tasselMat = new THREE.MeshStandardMaterial({
      color: 0xffd23f,
      roughness: 0.35,
      metalness: 0.45,
      side: THREE.DoubleSide,
    });
    const pomMat = new THREE.MeshStandardMaterial({
      color: 0xfaf7f2,
      roughness: 0.94,
      metalness: 0,
      side: THREE.DoubleSide,
    });

    // Live XPBD simulated scarf tails draping cleanly outside front-right belly fur (layered clearances!)
    const tailA = new ClothPatch({
      name: 'ScarfTail_A',
      cols: 4,
      rows: 7,
      width: 0.26,
      height: 0.78,
      material: scarfClothMat,
      stretchCompliance: 0.0004,
      bendCompliance: 0.030,
      thickness: 0.095,
      bodyClearance: 0.195,
      solverIterations: 3,
      localOrigin: new THREE.Vector3(0.46, -0.60, 1.08),
      localRight: new THREE.Vector3(0.86, 0, -0.5),
      localDown: new THREE.Vector3(0.08, -1, 0.14),
    });
    const tailB = new ClothPatch({
      name: 'ScarfTail_B',
      cols: 3,
      rows: 6,
      width: 0.22,
      height: 0.60,
      material: scarfClothMat,
      stretchCompliance: 0.0004,
      bendCompliance: 0.032,
      thickness: 0.09,
      bodyClearance: 0.165,
      solverIterations: 3,
      localOrigin: new THREE.Vector3(0.30, -0.60, 1.15),
      localRight: new THREE.Vector3(0.95, 0, -0.3),
      localDown: new THREE.Vector3(-0.08, -1, 0.16),
    });
    this.scarfTails.push(tailA, tailB);

    // Live XPBD hoodie drawstrings resting neatly on the hoodie front chest (clear of bottom hem)
    const dsL = new ClothPatch({
      name: 'HoodieString_L',
      cols: 2,
      rows: 5,
      width: 0.048,
      height: 0.27,
      material: stringMat,
      stretchCompliance: 0.00015,
      bendCompliance: 0.05,
      thickness: 0.14,
      selfCollision: false,
      localOrigin: new THREE.Vector3(-0.20, -0.50, 1.24),
      localDown: new THREE.Vector3(-0.04, -1, 0.14),
    });
    const dsR = new ClothPatch({
      name: 'HoodieString_R',
      cols: 2,
      rows: 5,
      width: 0.048,
      height: 0.27,
      material: stringMat,
      stretchCompliance: 0.00015,
      bendCompliance: 0.05,
      thickness: 0.14,
      selfCollision: false,
      localOrigin: new THREE.Vector3(0.20, -0.50, 1.24),
      localDown: new THREE.Vector3(0.04, -1, 0.14),
    });
    this.hoodieStrings.push(dsL, dsR);

    // Party hat dangling gold tassel
    this.partyTassel = new ClothPatch({
      name: 'PartyHatTassel',
      cols: 2,
      rows: 5,
      width: 0.08,
      height: 0.34,
      material: tasselMat,
      stretchCompliance: 0.0005,
      bendCompliance: 0.045,
      thickness: 0.02,
      selfCollision: false,
      localOrigin: new THREE.Vector3(0.55, 1.54, 0.02),
      localDown: new THREE.Vector3(0.42, -1, 0.05),
    });

    // Beanie swaying pom-pom cord
    this.beaniePom = new ClothPatch({
      name: 'BeaniePom',
      cols: 2,
      rows: 4,
      width: 0.14,
      height: 0.24,
      material: pomMat,
      stretchCompliance: 0.0006,
      bendCompliance: 0.05,
      thickness: 0.035,
      selfCollision: false,
      localOrigin: new THREE.Vector3(0.0, 1.38, -0.14),
      localDown: new THREE.Vector3(0.0, -0.5, -0.86),
    });

    this.clothPatches.push(...this.scarfTails, ...this.hoodieStrings, this.partyTassel, this.beaniePom);
    for (const p of this.clothPatches) {
      this.clothWorldGroup.add(p.mesh);
    }

    // Live full-volume 3D velvet Santa cap with XPBD cloth cone, woolly cuff, and swinging pom-pom
    this.santaCap = new SantaCapCloth(this.fabricPbr.normalMap, this.fabricPbr.roughnessMap);
    this.santaGroup.add(this.santaCap.cuffGroup);
    this.clothWorldGroup.add(this.santaCap.clothMesh, this.santaCap.pomMesh);

    // Build crisp procedural fallbacks immediately so wardrobe works before GLB finishes loading
    this.buildProceduralFallbacks();
    this.setOutfit('none');
  }

  public async loadBlenderWardrobe(url = '/models/wardrobe.glb'): Promise<boolean> {
    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.glbLoaded) return true;
      this.clearRigidGroups();

      const rawChildren = [...gltf.scene.children];
      for (const obj of rawChildren) {
        const n = obj.name;
        // Tame Blender KHR_materials_sheen white velvet washout & assign rich saturated studio fabric tones
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            const mat = child.material;
            if (mat instanceof THREE.MeshStandardMaterial) {
              if (mat instanceof THREE.MeshPhysicalMaterial) {
                // Disable milky-white glTF sheen that washes out dark fleece/knit colors
                mat.sheen = 0.08;
                mat.sheenRoughness = 0.9;
              }
              mat.envMapIntensity = n.includes('Glasses') ? 1.15 : n.startsWith('Sneaker_Upper') ? 0.55 : 0.32;
              if (n.startsWith('Hoodie') || n.startsWith('TShirt') || n.startsWith('Beanie') || n.startsWith('Scarf')) {
                mat.normalMap = this.fabricPbr.normalMap;
                mat.normalScale.set(0.52, 0.52);
                mat.roughnessMap = this.fabricPbr.roughnessMap;
                mat.roughness = 0.96;
              }
              if (n.startsWith('Hoodie')) {
                mat.color.set(n.includes('Pocket') ? 0x3b35a3 : 0x4b42c8);
              } else if (n.startsWith('TShirt')) {
                mat.color.set(0x2563eb);
              } else if (n.startsWith('Beanie_Dome')) {
                mat.color.set(0xc91e30);
                if (mat instanceof THREE.MeshPhysicalMaterial) {
                  mat.sheen = 0.0;
                }
                mat.envMapIntensity = 0.14;
              } else if (n.startsWith('Scarf')) {
                mat.color.set(0xd92f46);
              } else if (n.startsWith('Sneaker_Upper')) {
                mat.color.set(0xf05d19);
                mat.roughness = 0.42;
              } else if (n.startsWith('Glasses')) {
                mat.color.set(0x1b2230);
                mat.roughness = 0.20;
              }
            }
          }
        });

        if (n.startsWith('Scarf')) {
          this.scarfGroup.add(obj);
        } else if (n.startsWith('TShirt')) {
          this.tshirtGroup.add(obj);
        } else if (n.startsWith('Hoodie')) {
          this.hoodieGroup.add(obj);
        } else if (n.startsWith('Beanie')) {
          this.beanieGroup.add(obj);
        } else if (n.startsWith('PartyHat')) {
          this.partyHatGroup.add(obj);
        } else if (n.startsWith('Glasses')) {
          this.glassesGroup.add(obj);
        } else if (n.startsWith('Sneaker') && n.endsWith('_L')) {
          // Convert world-authored foot position into foot-local space
          obj.position.sub(new THREE.Vector3(-0.46, MOSSY_METRICS.FLOOR_Y + MOSSY_METRICS.ANKLE_HEIGHT, 0.14));
          this.sneakerLeft.add(obj);
        } else if (n.startsWith('Sneaker') && n.endsWith('_R')) {
          obj.position.sub(new THREE.Vector3(0.46, MOSSY_METRICS.FLOOR_Y + MOSSY_METRICS.ANKLE_HEIGHT, 0.14));
          this.sneakerRight.add(obj);
        }
      }

      // Add clear optical glass lenses to Blender acetate frames
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: 0xe6f7ff,
        roughness: 0.03,
        metalness: 0,
        transparent: true,
        opacity: 0.22,
        clearcoat: 1.0,
        ior: 1.5,
        envMapIntensity: 1.4,
        depthWrite: false,
      });
      for (const side of [-1, 1]) {
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.32, 36), lensMat);
        lens.position.set(MOSSY_METRICS.EYE_X * side, MOSSY_METRICS.EYE_Y, MOSSY_METRICS.EYE_Z + 0.44);
        this.glassesGroup.add(lens);
      }

      // Add puffy pom ball atop beanie dome
      const pomBall = new THREE.Mesh(
        new THREE.SphereGeometry(0.145, 22, 16),
        new THREE.MeshStandardMaterial({ color: 0xfaf7f2, roughness: 0.94 }),
      );
      pomBall.position.set(0, 1.38, -0.14);
      pomBall.castShadow = true;
      this.beanieGroup.add(pomBall);

      this.glbLoaded = true;
      this.setOutfit(this.activeOutfit);
      return true;
    } catch {
      return false;
    }
  }

  private clearRigidGroups(): void {
    [
      this.scarfGroup,
      this.tshirtGroup,
      this.hoodieGroup,
      this.beanieGroup,
      this.partyHatGroup,
      this.glassesGroup,
      this.sneakerLeft,
      this.sneakerRight,
    ].forEach((g) => g.clear());
  }

  private buildProceduralFallbacks(): void {
    const red = new THREE.MeshStandardMaterial({ color: 0xd92f46, roughness: 0.88 });
    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.135, 18, 64), red);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.58;
    collar.scale.set(1.06, 0.96, 1);
    collar.castShadow = true;
    this.scarfGroup.add(collar);

    const teeMat = new THREE.MeshStandardMaterial({ color: 0x2f75e6, roughness: 0.84, side: THREE.DoubleSide });
    const tee = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.10, 0.48, 48, 1, false), teeMat);
    tee.position.y = -0.78;
    tee.scale.set(1.04, 1, 0.96);
    tee.castShadow = true;
    this.tshirtGroup.add(tee);

    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x564be8, roughness: 0.88, side: THREE.DoubleSide });
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(1.10, 1.14, 0.56, 48, 1, false), hoodMat);
    hood.position.y = -0.78;
    hood.scale.set(1.05, 1, 0.96);
    hood.castShadow = true;
    const hoodCollar = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.11, 16, 48), hoodMat);
    hoodCollar.rotation.x = Math.PI / 2;
    hoodCollar.position.y = -0.50;
    hoodCollar.scale.set(1.06, 0.94, 1);
    hoodCollar.castShadow = true;
    this.hoodieGroup.add(hood, hoodCollar);

    const beanieMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.92 });
    const cuffMat = new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: 0.94 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.90, 40, 22, 0, Math.PI * 2, 0, Math.PI / 2), beanieMat);
    dome.position.set(0, 0.68, -0.02);
    dome.scale.set(1.06, 0.78, 1.04);
    dome.rotation.x = -0.08;
    dome.castShadow = true;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.115, 16, 48), cuffMat);
    cuff.rotation.x = Math.PI / 2 - 0.08;
    cuff.position.set(0, 0.70, -0.02);
    cuff.scale.set(1.04, 1.0, 1);
    cuff.castShadow = true;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.155, 20, 14), cuffMat);
    pom.position.set(0, 1.40, -0.10);
    pom.castShadow = true;
    this.beanieGroup.add(dome, cuff, pom);

    const hatMat = new THREE.MeshStandardMaterial({ color: 0x6b4de0, roughness: 0.55 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.58, 36), hatMat);
    cone.position.set(0.42, 1.24, 0);
    cone.rotation.z = -0.34;
    this.partyHatGroup.add(cone);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x161b26, roughness: 0.2, metalness: 0.1 });
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 12, 48), frameMat);
      r.position.set(MOSSY_METRICS.EYE_X * s, MOSSY_METRICS.EYE_Y, MOSSY_METRICS.EYE_Z + 0.44);
      this.glassesGroup.add(r);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.036, 0.036), frameMat);
    bridge.position.set(0, MOSSY_METRICS.EYE_Y + 0.05, MOSSY_METRICS.EYE_Z + 0.44);
    this.glassesGroup.add(bridge);

    const skMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.44 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0xfafaf8, roughness: 0.62 });
    for (const holder of [this.sneakerLeft, this.sneakerRight]) {
      const up = new THREE.Mesh(new THREE.SphereGeometry(0.30, 26, 18), skMat);
      up.scale.set(1.16, 0.70, 1.66);
      up.position.set(0, 0.00, 0.14);
      up.castShadow = true;
      const so = new THREE.Mesh(new THREE.SphereGeometry(0.315, 26, 12), soleMat);
      so.scale.set(1.18, 0.26, 1.72);
      so.position.set(0, -0.11, 0.14);
      so.castShadow = true;
      holder.add(up, so);
    }
  }

  private applyGroupVisibility(id: OutfitId): void {
    this.visualOutfit = id;
    const isWinter = id === 'winter';
    const hasScarf = id === 'scarf' || isWinter;
    const hasTee = id === 'tshirt';
    const hasHoodie = id === 'hoodie';
    const hasBeanie = id === 'beanie' || isWinter;
    const hasSanta = id === 'santahat';
    const hasParty = id === 'partyhat';
    const hasGlasses = id === 'glasses';
    const hasSneakers = id === 'sneakers' || isWinter;

    this.scarfGroup.visible = hasScarf;
    this.tshirtGroup.visible = hasTee;
    this.hoodieGroup.visible = hasHoodie;
    this.beanieGroup.visible = hasBeanie;
    this.santaGroup.visible = hasSanta;
    this.partyHatGroup.visible = hasParty;
    this.glassesGroup.visible = hasGlasses;
    this.sneakerLeft.visible = hasSneakers;
    this.sneakerRight.visible = hasSneakers;

    this.scarfTails.forEach((p) => p.setVisible(hasScarf));
    this.hoodieStrings.forEach((p) => p.setVisible(hasHoodie));
    this.partyTassel.setVisible(hasParty);
    this.beaniePom.setVisible(hasBeanie);
    this.santaCap.setVisible(hasSanta);
  }

  private resetGarmentTransforms(): void {
    this.wearLiftY = 0;
    for (const g of [
      this.scarfGroup,
      this.tshirtGroup,
      this.hoodieGroup,
      this.beanieGroup,
      this.santaGroup,
      this.partyHatGroup,
      this.glassesGroup,
      this.sneakerLeft,
      this.sneakerRight,
    ]) {
      g.position.set(0, 0, 0);
      g.rotation.set(0, 0, 0);
      g.scale.setScalar(1);
    }
  }

  public setOutfit(id: OutfitId, animate = false, onTakeOffDone?: () => void): void {
    const prev = this.activeOutfit;
    this.activeOutfit = id;
    this.onTakeOffComplete = onTakeOffDone ?? null;

    if (!animate || prev === id) {
      this.wearPhase = 'none';
      this.wearT = 1;
      this.resetGarmentTransforms();
      this.applyGroupVisibility(id);
      if (id === 'none' && this.onTakeOffComplete) {
        const cb = this.onTakeOffComplete;
        this.onTakeOffComplete = null;
        cb();
      }
      return;
    }

    if (id === 'none' && this.visualOutfit !== 'none') {
      // Animate existing outfit lifting/shrinking off before hiding!
      this.wearPhase = 'takeOff';
      this.wearT = 0;
      this.wearDur = 0.48;
      return;
    }

    // Drop/pop the new outfit smoothly onto Mossy!
    this.resetGarmentTransforms();
    this.applyGroupVisibility(id);
    this.wearPhase = 'putOn';
    this.wearT = 0;
    this.wearDur = 0.68;
  }

  public getWearState(): { phase: 'none' | 'putOn' | 'takeOff'; active: OutfitId; visual: OutfitId; progress: number } {
    return { phase: this.wearPhase, active: this.activeOutfit, visual: this.visualOutfit, progress: this.wearT };
  }

  public updateWearAnimation(dt: number): void {
    if (this.wearPhase === 'none') return;
    this.wearT = Math.min(1, this.wearT + Math.min(dt, 0.05) / this.wearDur);
    const t = this.wearT;
    const isHat =
      this.visualOutfit === 'santahat' ||
      this.visualOutfit === 'beanie' ||
      this.visualOutfit === 'partyhat' ||
      this.visualOutfit === 'winter';

    if (this.wearPhase === 'putOn') {
      // Smooth ease-out-back overshoot (playful pop + soft settle!)
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const easeBack = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const sc = Math.max(0.18, 0.25 + 0.75 * easeBack);
      const dropY = (1 - easeOut) * (isHat ? 0.56 : 0.24) + Math.sin(t * Math.PI) * (isHat ? 0.05 : 0.02);
      const wobbleZ = (1 - t) * Math.sin(t * Math.PI * 3.0) * 0.16;
      this.wearLiftY = isHat ? dropY : dropY * 0.4;

      for (const g of [this.santaGroup, this.beanieGroup, this.partyHatGroup]) {
        if (!g.visible) continue;
        g.position.set(0, dropY, 0);
        g.rotation.set(0, 0, wobbleZ);
        g.scale.setScalar(Math.max(0.25, 0.55 + 0.45 * easeBack));
      }
      for (const g of [this.scarfGroup, this.tshirtGroup, this.hoodieGroup, this.glassesGroup]) {
        if (!g.visible) continue;
        g.position.set(0, (1 - easeOut) * 0.18, 0);
        g.rotation.set(0, 0, wobbleZ * 0.45);
        g.scale.setScalar(sc);
      }
      for (const g of [this.sneakerLeft, this.sneakerRight]) {
        if (!g.visible) continue;
        g.position.set(0, (1 - easeOut) * 0.12, 0);
        g.scale.setScalar(sc);
      }

      if (t >= 1) {
        this.wearPhase = 'none';
        this.resetGarmentTransforms();
      }
      return;
    }

    // Take-off: lift & shrink smoothly upward off Mossy!
    const easeIn = t * t * (2.2 - 1.2 * t);
    const liftY = easeIn * (isHat ? 0.52 : 0.22);
    const sc = Math.max(0.08, 1 - easeIn * 0.88);
    const tiltZ = -easeIn * 0.24;
    this.wearLiftY = isHat ? liftY : liftY * 0.35;

    for (const g of [
      this.santaGroup,
      this.beanieGroup,
      this.partyHatGroup,
      this.scarfGroup,
      this.tshirtGroup,
      this.hoodieGroup,
      this.glassesGroup,
    ]) {
      if (!g.visible) continue;
      g.position.set(0, liftY, 0);
      g.rotation.set(0, 0, tiltZ);
      g.scale.setScalar(sc);
    }
    for (const g of [this.sneakerLeft, this.sneakerRight]) {
      if (!g.visible) continue;
      g.position.set(0, liftY * 0.4, 0);
      g.scale.setScalar(sc);
    }

    if (t >= 1) {
      this.wearPhase = 'none';
      this.resetGarmentTransforms();
      this.applyGroupVisibility('none');
      if (this.onTakeOffComplete) {
        const cb = this.onTakeOffComplete;
        this.onTakeOffComplete = null;
        cb();
      }
    }
  }

  public getActiveClothParticleCount(): number {
    let total = 0;
    for (const p of this.clothPatches) {
      if (p.mesh.visible) total += p.count;
    }
    if (this.santaCap.clothMesh.visible) total += this.santaCap.count;
    return total;
  }

  public stepCloth(
    dt: number,
    rigWorldMatrix: THREE.Matrix4,
    invRigMatrix: THREE.Matrix4,
    collision: CollisionWorld,
    options: { substeps: number; wind: Vec3Like; time: number; enabled: boolean },
  ): void {
    this.updateWearAnimation(dt);
    let capRig = rigWorldMatrix;
    let capInv = invRigMatrix;
    if (this.wearPhase !== 'none' && Math.abs(this.wearLiftY) > 1e-4) {
      this.tmpWearTrans.makeTranslation(0, this.wearLiftY, 0);
      this.tmpWearMat.multiplyMatrices(rigWorldMatrix, this.tmpWearTrans);
      this.tmpWearInv.copy(this.tmpWearMat).invert();
      capRig = this.tmpWearMat;
      capInv = this.tmpWearInv;
    }
    for (const p of this.clothPatches) {
      p.step(dt, rigWorldMatrix, invRigMatrix, collision, {
        substeps: options.substeps,
        gravity: 9.8,
        wind: options.wind,
        time: options.time,
        damping: 0.035,
        enabled: options.enabled,
      });
    }
    if (options.enabled) {
      // Inter-garment cloth-vs-cloth separation with immediate body/eye/floor re-projection
      resolveCrossClothCollisions(this.clothPatches, 0.055, collision, rigWorldMatrix, invRigMatrix);
    }
    this.santaCap.step(dt, capRig, capInv, collision, options);
  }

  public dispose(): void {
    this.clothPatches.forEach((p) => p.dispose());
    this.santaCap.dispose();
    this.fabricPbr.dispose();
  }
}
