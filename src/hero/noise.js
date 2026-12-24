/**
 * Deterministic 3D gradient noise (Perlin) + curl helper.
 *
 * The sperm flow field is integrated on the CPU (a few dozen agents), so this
 * stays small and allocation-free on the hot path.
 */

const PERM_SRC = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225,
  140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148,
  247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32,
  57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175,
  74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122,
  60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54,
  65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169,
  200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64,
  52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212,
  207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213,
  119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9,
  129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104,
  218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241,
  81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157,
  184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93,
  222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
];

function buildPerm(seed) {
  // Fisher-Yates shuffle of the reference table with a small LCG so the field
  // is stable between reloads but still cheap to derive.
  const p = PERM_SRC.slice();
  let s = seed >>> 0;
  for (let i = p.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return perm;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(t, a, b) {
  return a + t * (b - a);
}

function grad(hash, x, y, z) {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

export function createNoise3(seed = 1337) {
  const perm = buildPerm(seed);

  return function noise3(x, y, z) {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const Z = Math.floor(z) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    z -= Math.floor(z);

    const u = fade(x);
    const v = fade(y);
    const w = fade(z);

    const A = perm[X] + Y;
    const AA = perm[A] + Z;
    const AB = perm[A + 1] + Z;
    const B = perm[X + 1] + Y;
    const BA = perm[B] + Z;
    const BB = perm[B + 1] + Z;

    return lerp(
      w,
      lerp(
        v,
        lerp(u, grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z)),
        lerp(u, grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z)),
      ),
      lerp(
        v,
        lerp(u, grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1)),
        lerp(u, grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1)),
      ),
    );
  };
}

/**
 * Curl of a vector potential built from three offset noise fields.
 * Writes a divergence-free direction into `out` and returns it.
 */
export function createCurl(noise3) {
  const o1 = [31.416, 11.71, 7.31];
  const o2 = [57.13, 43.27, 19.53];
  const eps = 0.32;

  return function curl(x, y, z, out) {
    // Psi1 = n(x,y,z), Psi2 = n(x+o1), Psi3 = n(x+o2)
    const p1yz = noise3(x, y + eps, z);
    const p1yz2 = noise3(x, y - eps, z);
    const p1zz = noise3(x, y, z + eps);
    const p1zz2 = noise3(x, y, z - eps);

    const p2xz = noise3(x + o1[0], y, z + eps);
    const p2xz2 = noise3(x + o1[0], y, z - eps);
    const p2xx = noise3(x + eps + o1[0], y, z);
    const p2xx2 = noise3(x - eps + o1[0], y, z);

    const p3xy = noise3(x + eps + o2[0], y + o2[1], z + o2[2]);
    const p3xy2 = noise3(x - eps + o2[0], y + o2[1], z + o2[2]);
    const p3yy = noise3(x + o2[0], y + eps + o2[1], z + o2[2]);
    const p3yy2 = noise3(x + o2[0], y - eps + o2[1], z + o2[2]);

    const inv = 1 / (2 * eps);
    out.x = (p3yy - p3yy2) * inv - (p2xz - p2xz2) * inv;
    out.y = (p1zz - p1zz2) * inv - (p3xy - p3xy2) * inv;
    out.z = (p2xx - p2xx2) * inv - (p1yz - p1yz2) * inv;
    return out;
  };
}

export function createRng(seed = 1) {
  let s = seed >>> 0;
  return function rng() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
