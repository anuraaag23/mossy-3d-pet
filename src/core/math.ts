import type { Vec3Like } from './types';

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function pick<T>(items: readonly T[]): T {
  const idx = Math.floor(Math.random() * items.length);
  return items[idx] as T;
}

/** Deterministic fast PRNG (mulberry32) for reproducible fur grooming and tests. */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function wrapAngle(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * Math.max(0, dt)));
}

/** Critically/under-damped spring stepper parameterized by angular frequency & damping ratio. */
export interface Spring1D {
  value: number;
  velocity: number;
}

export function stepSpring1D(
  s: Spring1D,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
  min = -Infinity,
  max = Infinity,
): number {
  const safeDt = Math.min(dt, 0.05);
  const steps = Math.max(1, Math.ceil(safeDt / (1 / 120)));
  const h = safeDt / steps;
  for (let i = 0; i < steps; i++) {
    const accel = stiffness * (target - s.value) - damping * s.velocity;
    s.velocity += accel * h;
    s.value += s.velocity * h;
    if (s.value < min) {
      s.value = min;
      if (s.velocity < 0) s.velocity *= -0.25;
    } else if (s.value > max) {
      s.value = max;
      if (s.velocity > 0) s.velocity *= -0.25;
    }
  }
  return s.value;
}

export interface Spring3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export function stepSpring3D(
  s: Spring3D,
  target: Vec3Like,
  stiffness: number,
  damping: number,
  dt: number,
): void {
  const safeDt = Math.min(dt, 0.05);
  const steps = Math.max(1, Math.ceil(safeDt / (1 / 120)));
  const h = safeDt / steps;
  for (let i = 0; i < steps; i++) {
    s.vx += (stiffness * (target.x - s.x) - damping * s.vx) * h;
    s.vy += (stiffness * (target.y - s.y) - damping * s.vy) * h;
    s.vz += (stiffness * (target.z - s.z) - damping * s.vz) * h;
    s.x += s.vx * h;
    s.y += s.vy * h;
    s.z += s.vz * h;
  }
}

export function vec3Len(v: Vec3Like): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function vec3Dist(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function vec3Dot(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vec3Normalize(v: Vec3Like): Vec3Like {
  const l = vec3Len(v);
  if (l < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** Distance from point p to segment a->b and closest point on segment. */
export function closestPointOnSegment(
  p: Vec3Like,
  a: Vec3Like,
  b: Vec3Like,
): { closest: Vec3Like; t: number; dist: number } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  const t = abLenSq > 1e-10 ? clamp((apx * abx + apy * aby + apz * abz) / abLenSq, 0, 1) : 0;
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  const cz = a.z + abz * t;
  return {
    closest: { x: cx, y: cy, z: cz },
    t,
    dist: Math.hypot(p.x - cx, p.y - cy, p.z - cz),
  };
}
