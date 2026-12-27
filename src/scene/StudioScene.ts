import * as THREE from 'three';
import { MOSSY_METRICS } from '../physics/CollisionWorld';
import { buildProceduralStudioHDRI } from './StudioHDRI';
import { createStudioFloorPbrMaps } from './PbrTextures';
import { AdaptivePlanarReflector } from './PlanarReflector';

export interface StudioRig {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sunLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  envTexture: THREE.Texture;
  cyclorama: THREE.Mesh;
  floorShadowPlane: THREE.Mesh;
  shadowReceiver: THREE.Mesh;
  reflector: AdaptivePlanarReflector;
  contactShadow: THREE.Mesh;
  setTheme: (renderer: THREE.WebGLRenderer, isDark: boolean) => void;
  setShadowQuality: (size: number, softEnabled: boolean) => void;
  setHdriIntensity: (intensity: number) => void;
  dispose: () => void;
}

/** Dual-lobe ultra-soft ambient-occlusion contact disc grounding Mossy on the floor. */
function createRadialContactTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
  g.addColorStop(0.0, 'rgba(14, 28, 10, 0.36)');
  g.addColorStop(0.28, 'rgba(14, 28, 10, 0.22)');
  g.addColorStop(0.58, 'rgba(14, 28, 10, 0.08)');
  g.addColorStop(0.84, 'rgba(14, 28, 10, 0.02)');
  g.addColorStop(1.0, 'rgba(14, 28, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Studio showcase environment featuring:
 *   - Floating-point equirectangular HDRI IBL lighting (Light & Dark studios)
 *   - PBR satin micro-terrazzo cyclorama floor (albedo + normal + roughness + clearcoat)
 *   - Adaptive Fresnel planar reflection pass (9-tap roughness blur + frame-time governor)
 *   - Ultra-soft PCFSoft shadow map + dedicated shadow receiver + dual-lobe contact AO
 */
export function createStudioScene(renderer: THREE.WebGLRenderer, shadowSize = 2048): StudioRig {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef5e6);
  scene.fog = new THREE.Fog(0xeef5e6, 13, 30);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80);
  camera.position.set(0, 0.45, 9.5);

  let currentDark = false;
  let hdriIntensity = 1.0;
  let envTexture = buildProceduralStudioHDRI(renderer, currentDark);
  scene.environment = envTexture;
  scene.environmentIntensity = hdriIntensity;

  const hemiLight = new THREE.HemisphereLight(0xfcfffa, 0x768e5e, 0.68);
  scene.add(hemiLight);

  // Warm key softbox casting creamy ultra-soft shadows tightly fitted around Mossy
  const sunLight = new THREE.DirectionalLight(0xfff6e8, 1.85);
  sunLight.position.set(3.4, 6.2, 4.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.near = 1.5;
  sunLight.shadow.camera.far = 18;
  sunLight.shadow.camera.left = -3.4;
  sunLight.shadow.camera.right = 3.4;
  sunLight.shadow.camera.top = 3.4;
  sunLight.shadow.camera.bottom = -3.4;
  sunLight.shadow.bias = -0.00032;
  sunLight.shadow.normalBias = 0.022;
  sunLight.shadow.radius = 9.0;
  scene.add(sunLight);

  // Cool sky fill light preserving soft plush shadow detail
  const fillLight = new THREE.DirectionalLight(0xdceeff, 0.58);
  fillLight.position.set(-4.6, 2.8, 3.2);
  scene.add(fillLight);

  // Crisp chartreuse-white rim light separating fluffy hair halo from studio backdrop
  const rimLight = new THREE.DirectionalLight(0xdfffb8, 1.25);
  rimLight.position.set(-2.8, 4.0, -5.2);
  scene.add(rimLight);

  // PBR satin cyclorama floor (albedo + tangent normal + roughness + subtle clearcoat sheen)
  const floorPbr = createStudioFloorPbrMaps();
  const cycMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf2e0,
    map: floorPbr.map ?? null,
    normalMap: floorPbr.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: floorPbr.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
    clearcoat: 0.26,
    clearcoatRoughness: 0.38,
    envMapIntensity: 0.56,
  });

  const floorGeo = new THREE.CircleGeometry(18, 72);
  const floorShadowPlane = new THREE.Mesh(floorGeo, cycMat);
  floorShadowPlane.rotation.x = -Math.PI / 2;
  floorShadowPlane.position.y = MOSSY_METRICS.FLOOR_Y;
  floorShadowPlane.receiveShadow = false; // shadowReceiver renders cleanly OVER planar reflection
  floorShadowPlane.renderOrder = 0;
  scene.add(floorShadowPlane);

  // Adaptive Fresnel planar reflection overlay (renderOrder 1)
  const reflector = new AdaptivePlanarReflector({
    radius: 10.5,
    floorY: MOSSY_METRICS.FLOOR_Y,
    clipBias: 0.003,
    resolutionScale: 0.75,
    strength: 0.42,
    blurRadius: 2.6,
  });
  scene.add(reflector.mesh);

  // Dedicated soft real-time ShadowMaterial receiver composited cleanly ABOVE the reflection (renderOrder 2)
  const shadowMat = new THREE.ShadowMaterial({
    color: 0x16290e,
    opacity: 0.22,
    transparent: true,
    depthWrite: false,
  });
  const shadowReceiver = new THREE.Mesh(new THREE.CircleGeometry(10, 64), shadowMat);
  shadowReceiver.rotation.x = -Math.PI / 2;
  shadowReceiver.position.y = MOSSY_METRICS.FLOOR_Y + 0.002;
  shadowReceiver.receiveShadow = true;
  shadowReceiver.renderOrder = 2;
  scene.add(shadowReceiver);

  // Seamless 360-degree infinity-wall studio sweep backdrop (no vertical edges when orbiting)
  const wallGeo = new THREE.CylinderGeometry(16.0, 16.0, 14.0, 64, 1, true);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xe6f0da,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.26,
    envMapIntensity: 0.18,
  });
  const cyclorama = new THREE.Mesh(wallGeo, wallMat);
  cyclorama.position.y = MOSSY_METRICS.FLOOR_Y + 5.8;
  scene.add(cyclorama);

  // Dual-lobe soft ambient-occlusion contact shadow disc grounding Mossy (renderOrder 3)
  const contactTex = createRadialContactTexture();
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), contactMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = MOSSY_METRICS.FLOOR_Y + 0.004;
  contactShadow.renderOrder = 3;
  scene.add(contactShadow);

  const setTheme = (r: THREE.WebGLRenderer, isDark: boolean): void => {
    const changed = isDark !== currentDark;
    currentDark = isDark;
    if (changed) {
      envTexture.dispose();
      envTexture = buildProceduralStudioHDRI(r, isDark);
      scene.environment = envTexture;
    }
    scene.environmentIntensity = hdriIntensity;
    reflector.setTheme(isDark);

    if (isDark) {
      scene.background = new THREE.Color(0x0f160d);
      (scene.fog as THREE.Fog).color.set(0x0f160d);
      cycMat.color.set(0x1b2618);
      cycMat.envMapIntensity = 0.55;
      wallMat.color.set(0x21301c);
      shadowMat.color.set(0x030802);
      shadowMat.opacity = 0.42;
      hemiLight.color.set(0xd7e8ff);
      hemiLight.groundColor.set(0x1e3017);
      hemiLight.intensity = 0.52;
      sunLight.intensity = 1.95;
      rimLight.intensity = 1.55;
      contactMat.opacity = 0.95;
    } else {
      scene.background = new THREE.Color(0xeef5e6);
      (scene.fog as THREE.Fog).color.set(0xeef5e6);
      cycMat.color.set(0xebf2e2);
      cycMat.envMapIntensity = 0.65;
      wallMat.color.set(0xe6f0da);
      shadowMat.color.set(0x243b18);
      shadowMat.opacity = 0.22;
      hemiLight.color.set(0xfcfffa);
      hemiLight.groundColor.set(0x768e5e);
      hemiLight.intensity = 0.68;
      sunLight.intensity = 1.85;
      rimLight.intensity = 1.25;
      contactMat.opacity = 0.80;
    }
  };

  const setShadowQuality = (size: number, softEnabled: boolean): void => {
    sunLight.castShadow = softEnabled;
    sunLight.shadow.mapSize.set(size, size);
    sunLight.shadow.radius = softEnabled ? 9.0 : 1.0;
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
      sunLight.shadow.map = null;
    }
    shadowReceiver.visible = softEnabled;
  };

  const setHdriIntensity = (intensity: number): void => {
    hdriIntensity = intensity;
    scene.environmentIntensity = intensity;
  };

  const dispose = (): void => {
    envTexture.dispose();
    floorPbr.dispose();
    reflector.dispose();
    contactTex.dispose();
    floorGeo.dispose();
    shadowReceiver.geometry.dispose();
    wallGeo.dispose();
    cycMat.dispose();
    shadowMat.dispose();
    wallMat.dispose();
    contactMat.dispose();
  };

  return {
    scene,
    camera,
    sunLight,
    rimLight,
    fillLight,
    hemiLight,
    envTexture,
    cyclorama,
    floorShadowPlane,
    shadowReceiver,
    reflector,
    contactShadow,
    setTheme,
    setShadowQuality,
    setHdriIntensity,
    dispose,
  };
}
