import * as THREE from 'three';

export interface PbrMapSet {
  map?: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

/** Converts a scalar grayscale heightfield canvas into a seamless tangent-space normal map. */
function heightfieldToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx]!;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invL = 1 / (Math.hypot(nx, ny, nz) || 1);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * invL * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/** Satin studio floor PBR set: micro-grained cyclorama plaster + normal + roughness maps. */
export function createStudioFloorPbrMaps(): PbrMapSet {
  const size = 512;
  const heights = new Float32Array(size * size);
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d')!;
  const cImg = cctx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(size, size);

  let seed = 4219;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Soft macro satin clouding + fine mineral micro-grain (seamless periodic waves)
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const wave =
        Math.sin(u * 2 + v) * 0.18 +
        Math.cos(u - v * 3) * 0.14 +
        Math.sin(u * 5 + v * 4) * 0.08;
      const grain = (rnd() - 0.5) * 0.22;
      const h = 0.5 + wave * 0.35 + grain;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const base = Math.round(238 + (h - 0.5) * 18);
      cImg.data[idx] = Math.min(255, Math.max(0, base));
      cImg.data[idx + 1] = Math.min(255, Math.max(0, base + 2));
      cImg.data[idx + 2] = Math.min(255, Math.max(0, base - 2));
      cImg.data[idx + 3] = 255;

      // Satin floor roughness (0.28..0.52) so HDRI sheen & planar reflections look luxurious
      const rv = Math.round(102 + wave * 28 + grain * 36);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.min(255, Math.max(55, rv));
      rImg.data[idx + 3] = 255;
    }
  }
  cctx.putImageData(cImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(7, 7);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(7, 7);
  roughnessMap.anisotropy = 4;

  const normalMap = heightfieldToNormalTexture(heights, size, 0.55, 7, 7);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Organic creature skin PBR maps (subtle velvety pores for face, orbital rings, eyelids, nose, hands, feet). */
export function createSkinPbrMaps(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  heights.fill(0.5);

  let seed = 8831;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 2200; i++) {
    const cx = Math.floor(rnd() * size);
    const cy = Math.floor(rnd() * size);
    const rad = 1 + Math.floor(rnd() * 3);
    const amp = (rnd() < 0.6 ? -1 : 1) * (0.14 + rnd() * 0.22);
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > rad * rad) continue;
        const w = 1 - Math.sqrt(d2) / (rad + 0.01);
        const px = ((cx + dx) % size + size) % size;
        const py = ((cy + dy) % size + size) % size;
        heights[py * size + px] = Math.max(0, Math.min(1, heights[py * size + px]! + amp * w * 0.35));
      }
    }
  }

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    // Velvet matte skin roughness (0.50..0.68)
    const rv = Math.round(148 + (heights[i]! - 0.5) * 46);
    const idx = i * 4;
    rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.min(255, Math.max(100, rv));
    rImg.data[idx + 3] = 255;
  }
  rctx.putImageData(rImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  roughnessMap.anisotropy = 4;

  const normalMap = heightfieldToNormalTexture(heights, size, 1.45, 3, 3);

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Seamless woven knit/fleece PBR texture set for Scarf, Hoodie, Beanie, Tee & XPBD cloth ribbons. */
export function createFabricKnitPbrMaps(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2 * 16;
      const v = (y / size) * Math.PI * 2 * 16;
      // Interlocking knit ribbing + subtle diagonal loop pattern
      const warp = Math.sin(u + Math.sin(v * 0.5) * 0.65) * 0.5 + 0.5;
      const weft = Math.sin(v) * 0.5 + 0.5;
      const h = 0.25 + warp * 0.45 + weft * 0.30;
      heights[y * size + x] = h;

      const rv = Math.round(196 + (1 - h) * 44);
      const idx = (y * size + x) * 4;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.min(255, Math.max(150, rv));
      rImg.data[idx + 3] = 255;
    }
  }
  rctx.putImageData(rImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  roughnessMap.anisotropy = 4;

  const normalMap = heightfieldToNormalTexture(heights, size, 2.2, 3, 3);

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
