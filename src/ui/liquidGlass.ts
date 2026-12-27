/**
 * Authentic Apple iOS 27 Clear Liquid Glass optical refraction helper
 * & sub-stepped semi-implicit Euler spring primitives.
 */

let filterMounted = false;

/**
 * Generates and mounts a real Snell's law convex squircle displacement map
 * SVG filter (`url(#lg-lens-refract)`) once in the document for optical glass refraction.
 */
export function ensureLiquidGlassFilters(): void {
  if (filterMounted || typeof document === 'undefined') return;
  filterMounted = true;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const ior = 1.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      // Squircle radius (p=4)
      const r = Math.min(1, Math.pow(Math.abs(nx) ** 4 + Math.abs(ny) ** 4, 0.25));
      const h = Math.sqrt(Math.max(0, 1 - r * r));
      // Surface normal gradient -> Snell refraction bend
      const slope = r > 0.001 ? Math.pow(r, 3) / Math.max(0.18, h) : 0;
      const thetaI = Math.atan(slope);
      const thetaT = Math.asin(Math.min(1, Math.sin(thetaI) / ior));
      const refract = Math.tan(thetaI - thetaT) * 0.65;
      const dx = r > 0.001 ? (nx / r) * refract : 0;
      const dy = r > 0.001 ? (ny / r) * refract : 0;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.max(0, Math.min(255, 128 + dx * 127)));
      data[idx + 1] = Math.round(Math.max(0, Math.min(255, 128 + dy * 127)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  svg.innerHTML = `
    <defs>
      <filter id="lg-lens-refract" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
        <feImage href="${dataUrl}" x="0" y="0" width="100%" height="100%" result="dispMap" preserveAspectRatio="none"/>
        <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="12" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>
  `;
  document.body.appendChild(svg);
}
