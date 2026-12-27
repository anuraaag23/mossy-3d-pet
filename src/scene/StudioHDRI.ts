import * as THREE from 'three';

interface SoftboxSpec {
  dir: [number, number, number];
  halfWidth: number;
  halfHeight: number;
  edgeSoftness: number;
  color: [number, number, number];
  intensity: number;
}

function norm3(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function smooth(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1e-6)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a genuine floating-point equirectangular HDRI studio environment map
 * (`FloatType`, linear HDR radiance values up to ~10.0+ inside studio softboxes),
 * then pre-filters it via `PMREMGenerator.fromEquirectangular()` for physically accurate
 * image-based lighting (IBL) and sharp corneal eye catchlights.
 */
export function buildProceduralStudioHDRI(
  renderer: THREE.WebGLRenderer,
  isDark: boolean,
  width = 512,
  height = 256,
): THREE.Texture {
  const data = new Float32Array(width * height * 4);

  const skyTop: [number, number, number] = isDark ? [0.16, 0.22, 0.16] : [1.35, 1.42, 1.32];
  const horizon: [number, number, number] = isDark ? [0.09, 0.13, 0.09] : [0.95, 1.02, 0.88];
  const ground: [number, number, number] = isDark ? [0.04, 0.06, 0.04] : [0.34, 0.42, 0.26];

  const softboxes: SoftboxSpec[] = isDark
    ? [
        // Warm key window softbox (front-right high)
        { dir: norm3([0.58, 0.62, 0.56]), halfWidth: 0.44, halfHeight: 0.34, edgeSoftness: 0.14, color: [1.0, 0.94, 0.84], intensity: 9.8 },
        // Cool studio fill bank (front-left)
        { dir: norm3([-0.74, 0.34, 0.58]), halfWidth: 0.42, halfHeight: 0.26, edgeSoftness: 0.16, color: [0.76, 0.89, 1.0], intensity: 4.1 },
        // Overhead silk butterfly diffuser
        { dir: norm3([0.0, 0.98, 0.16]), halfWidth: 0.55, halfHeight: 0.42, edgeSoftness: 0.22, color: [0.95, 1.0, 0.92], intensity: 3.4 },
        // Crisp rim strip left-rear (separates fluffy green fur silhouette)
        { dir: norm3([-0.52, 0.48, -0.71]), halfWidth: 0.30, halfHeight: 0.48, edgeSoftness: 0.12, color: [0.80, 1.0, 0.62], intensity: 7.4 },
        // Subtle warm kicker right-rear
        { dir: norm3([0.62, 0.32, -0.72]), halfWidth: 0.28, halfHeight: 0.38, edgeSoftness: 0.14, color: [1.0, 0.92, 0.78], intensity: 4.5 },
      ]
    : [
        // Warm daylight key softbox
        { dir: norm3([0.58, 0.64, 0.54]), halfWidth: 0.46, halfHeight: 0.36, edgeSoftness: 0.16, color: [1.0, 0.96, 0.88], intensity: 8.8 },
        // Cool skylight fill panel
        { dir: norm3([-0.72, 0.38, 0.58]), halfWidth: 0.46, halfHeight: 0.30, edgeSoftness: 0.18, color: [0.84, 0.93, 1.0], intensity: 3.9 },
        // Large overhead butterfly diffuser
        { dir: norm3([0.0, 0.99, 0.12]), halfWidth: 0.62, halfHeight: 0.48, edgeSoftness: 0.24, color: [1.0, 1.0, 0.97], intensity: 3.2 },
        // Soft lime-white rear rim softbox
        { dir: norm3([-0.48, 0.52, -0.71]), halfWidth: 0.34, halfHeight: 0.46, edgeSoftness: 0.15, color: [0.86, 1.0, 0.74], intensity: 6.2 },
        // Right rear bounce strip
        { dir: norm3([0.66, 0.36, -0.66]), halfWidth: 0.28, halfHeight: 0.34, edgeSoftness: 0.18, color: [1.0, 0.97, 0.90], intensity: 3.4 },
      ];

  // Precompute tangent frame per softbox for crisp rectangular studio panel shapes
  const frames = softboxes.map((sb) => {
    const f = sb.dir;
    const upRef: [number, number, number] = Math.abs(f[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
    const rx = upRef[1] * f[2] - upRef[2] * f[1];
    const ry = upRef[2] * f[0] - upRef[0] * f[2];
    const rz = upRef[0] * f[1] - upRef[1] * f[0];
    const right = norm3([rx, ry, rz]);
    const up = norm3([
      f[1] * right[2] - f[2] * right[1],
      f[2] * right[0] - f[0] * right[2],
      f[0] * right[1] - f[1] * right[0],
    ]);
    return { sb, right, up };
  });

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const theta = (1 - v) * Math.PI; // 0 = zenith (+Y), PI = nadir (-Y)
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const phi = (u - 0.5) * Math.PI * 2;
      const dx = sinT * Math.sin(phi);
      const dy = cosT;
      const dz = sinT * Math.cos(phi);

      // Base studio cyclorama hemisphere gradient
      let r: number;
      let g: number;
      let b: number;
      if (dy >= 0) {
        const t = Math.pow(dy, 0.65);
        r = horizon[0] + (skyTop[0] - horizon[0]) * t;
        g = horizon[1] + (skyTop[1] - horizon[1]) * t;
        b = horizon[2] + (skyTop[2] - horizon[2]) * t;
      } else {
        const t = Math.pow(-dy, 0.55);
        r = horizon[0] + (ground[0] - horizon[0]) * t;
        g = horizon[1] + (ground[1] - horizon[1]) * t;
        b = horizon[2] + (ground[2] - horizon[2]) * t;
      }

      // Add HDR studio softbox radiance contributions
      for (const fr of frames) {
        const dotF = dx * fr.sb.dir[0] + dy * fr.sb.dir[1] + dz * fr.sb.dir[2];
        if (dotF <= 0.1) continue;
        const px = Math.abs(dx * fr.right[0] + dy * fr.right[1] + dz * fr.right[2]);
        const py = Math.abs(dx * fr.up[0] + dy * fr.up[1] + dz * fr.up[2]);
        const mx = 1 - smooth(fr.sb.halfWidth - fr.sb.edgeSoftness, fr.sb.halfWidth, px);
        const my = 1 - smooth(fr.sb.halfHeight - fr.sb.edgeSoftness, fr.sb.halfHeight, py);
        const mask = mx * my;
        if (mask > 0.001) {
          // Slight cosine hot-center falloff like a real diffused softbox
          const falloff = mask * (0.65 + 0.35 * dotF);
          r += fr.sb.color[0] * fr.sb.intensity * falloff;
          g += fr.sb.color[1] * fr.sb.intensity * falloff;
          b += fr.sb.color[2] * fr.sb.intensity * falloff;
        }
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const hdrTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(hdrTex);
  hdrTex.dispose();
  pmrem.dispose();

  return envRT.texture;
}
