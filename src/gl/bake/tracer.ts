/**
 * The light simulator behind the bake. Development only: none of this ships.
 *
 * For every texel of the lightmap it follows many paths of light round the room
 * and records how much arrives there from each group of lights, direct and
 * bounced. Lights are rectangles; surfaces are matte for the purpose of the bounce.
 * Plain typed arrays throughout, so it can run in a worker and stay fast.
 */
export interface Job {
  /** Nine numbers a triangle, wound to face outward. */
  tris: Float32Array;
  /** The surface each triangle belongs to: an index into `albedo`. */
  triSurface: Uint16Array;
  /** The light each triangle is part of, or -1. */
  triLight: Int16Array;
  /** Three numbers a surface: the share of light it gives back. */
  albedo: Float32Array;
  /** LIGHT numbers a light. */
  lights: Float32Array;
  /** Colours for lights that show a picture, such as a screen: three numbers a cell. */
  grids: Float32Array;
  groups: number;
  /** TEXEL numbers a texel. */
  texels: Float32Array;
  samples: number;
  bounces: number;
  seed: number;
}

/** A light: corner 0-2, edges 3-5 and 6-8, facing 9-11, area 12, group 13, level 14, grid width 15, height 16, offset 17. */
export const LIGHT = 18;
/** A texel: place 0-2, facing 3-5, a step along the sheet 6-8 and up it 9-11, how far a sample may stray 12-15. */
export const TEXEL = 16;

const EPS = 1e-3;

export function trace(job: Job, progress?: (done: number) => void): { light: Float32Array; valid: Float32Array } {
  const { tris, triSurface, triLight, albedo, lights, grids, groups } = job;
  const count = tris.length / 9;

  // ---------- A tree of boxes over the triangles ----------
  const order = new Uint32Array(count);
  const centre = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    order[i] = i;
    for (let k = 0; k < 3; k++) centre[i * 3 + k] = (tris[i * 9 + k] + tris[i * 9 + 3 + k] + tris[i * 9 + 6 + k]) / 3;
  }
  const boundsList: number[] = [];
  const nodeAList: number[] = [];
  const nodeBList: number[] = [];
  const grow = (start: number, end: number): number => {
    const node = nodeAList.length;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const clo = [Infinity, Infinity, Infinity];
    const chi = [-Infinity, -Infinity, -Infinity];
    for (let j = start; j < end; j++) {
      const t = order[j];
      for (let v = 0; v < 3; v++) {
        for (let k = 0; k < 3; k++) {
          const x = tris[t * 9 + v * 3 + k];
          if (x < lo[k]) lo[k] = x;
          if (x > hi[k]) hi[k] = x;
        }
      }
      for (let k = 0; k < 3; k++) {
        const x = centre[t * 3 + k];
        if (x < clo[k]) clo[k] = x;
        if (x > chi[k]) chi[k] = x;
      }
    }
    boundsList.push(lo[0] - 1e-5, lo[1] - 1e-5, lo[2] - 1e-5, hi[0] + 1e-5, hi[1] + 1e-5, hi[2] + 1e-5);
    nodeAList.push(0);
    nodeBList.push(0);
    if (end - start <= 4) {
      nodeAList[node] = start;
      nodeBList[node] = end - start;
      return node;
    }
    const ext = [chi[0] - clo[0], chi[1] - clo[1], chi[2] - clo[2]];
    const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    const part = Array.from(order.subarray(start, end)).sort((a, b) => centre[a * 3 + axis] - centre[b * 3 + axis]);
    order.set(part, start);
    const mid = (start + end) >> 1;
    grow(start, mid);
    nodeAList[node] = grow(mid, end);
    return node;
  };
  grow(0, count);
  const nodeBounds = new Float32Array(boundsList);
  const nodeA = new Int32Array(nodeAList);
  const nodeB = new Int32Array(nodeBList);

  // Triangles in the tree's order: a corner, two edges, and the facing.
  const corner = new Float32Array(count * 3);
  const edge1 = new Float32Array(count * 3);
  const edge2 = new Float32Array(count * 3);
  const facing = new Float32Array(count * 3);
  for (let j = 0; j < count; j++) {
    const t = order[j] * 9;
    for (let k = 0; k < 3; k++) {
      corner[j * 3 + k] = tris[t + k];
      edge1[j * 3 + k] = tris[t + 3 + k] - tris[t + k];
      edge2[j * 3 + k] = tris[t + 6 + k] - tris[t + k];
    }
    const nx = edge1[j * 3 + 1] * edge2[j * 3 + 2] - edge1[j * 3 + 2] * edge2[j * 3 + 1];
    const ny = edge1[j * 3 + 2] * edge2[j * 3] - edge1[j * 3] * edge2[j * 3 + 2];
    const nz = edge1[j * 3] * edge2[j * 3 + 1] - edge1[j * 3 + 1] * edge2[j * 3];
    const l = Math.hypot(nx, ny, nz) || 1;
    facing[j * 3] = nx / l;
    facing[j * 3 + 1] = ny / l;
    facing[j * 3 + 2] = nz / l;
  }

  const stack = new Int32Array(96);
  let hitT = 0;
  let hitTri = -1;
  let hitBack = false;

  /** The nearest thing along a ray. With `any`, whether anything at all is nearer than `tMax`. */
  const cast = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number, any: boolean): boolean => {
    const ix = 1 / dx;
    const iy = 1 / dy;
    const iz = 1 / dz;
    let best = tMax;
    let found = -1;
    let back = false;
    let sp = 0;
    stack[sp++] = 0;
    while (sp > 0) {
      const node = stack[--sp];
      const b = node * 6;
      let t0 = (nodeBounds[b] - ox) * ix;
      let t1 = (nodeBounds[b + 3] - ox) * ix;
      let near = t0 < t1 ? t0 : t1;
      let far = t0 < t1 ? t1 : t0;
      t0 = (nodeBounds[b + 1] - oy) * iy;
      t1 = (nodeBounds[b + 4] - oy) * iy;
      let n = t0 < t1 ? t0 : t1;
      let f = t0 < t1 ? t1 : t0;
      if (n > near) near = n;
      if (f < far) far = f;
      t0 = (nodeBounds[b + 2] - oz) * iz;
      t1 = (nodeBounds[b + 5] - oz) * iz;
      n = t0 < t1 ? t0 : t1;
      f = t0 < t1 ? t1 : t0;
      if (n > near) near = n;
      if (f < far) far = f;
      if (far < 0 || near > far || near > best) continue;
      const leaf = nodeB[node];
      if (leaf === 0) {
        stack[sp++] = nodeA[node];
        stack[sp++] = node + 1;
        continue;
      }
      const start = nodeA[node];
      for (let j = start; j < start + leaf; j++) {
        const j3 = j * 3;
        const ax = edge1[j3];
        const ay = edge1[j3 + 1];
        const az = edge1[j3 + 2];
        const bx = edge2[j3];
        const by = edge2[j3 + 1];
        const bz = edge2[j3 + 2];
        const px = dy * bz - dz * by;
        const py = dz * bx - dx * bz;
        const pz = dx * by - dy * bx;
        const det = ax * px + ay * py + az * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const tx = ox - corner[j3];
        const ty = oy - corner[j3 + 1];
        const tz = oz - corner[j3 + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * az - tz * ay;
        const qy = tz * ax - tx * az;
        const qz = tx * ay - ty * ax;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (bx * qx + by * qy + bz * qz) * inv;
        if (t > 1e-5 && t < best) {
          if (any) return true;
          best = t;
          found = j;
          back = det < 0;
        }
      }
    }
    if (found < 0) return false;
    hitT = best;
    hitTri = found;
    hitBack = back;
    return true;
  };

  // ---------- The lights ----------
  const lightCount = lights.length / LIGHT;
  const power = new Float32Array(lightCount);
  const groupPower = new Float32Array(groups);
  for (let k = 0; k < lightCount; k++) {
    const L = k * LIGHT;
    let luma = 1;
    const cells = lights[L + 15] * lights[L + 16];
    if (cells > 0) {
      luma = 0;
      const at = lights[L + 17];
      for (let c = 0; c < cells; c++) luma += 0.2126 * grids[at + c * 3] + 0.7152 * grids[at + c * 3 + 1] + 0.0722 * grids[at + c * 3 + 2];
      luma = Math.max(luma / cells, 1e-4);
    }
    power[k] = lights[L + 12] * lights[L + 14] * luma;
    groupPower[lights[L + 13]] += power[k];
  }
  const active: number[] = [];
  for (let g = 0; g < groups; g++) if (groupPower[g] > 0) active.push(g);
  /** The chance that the light sampler picks light k. */
  const chance = (k: number): number => power[k] / groupPower[lights[k * LIGHT + 13]] / active.length;

  let Lr = 0;
  let Lg = 0;
  let Lb = 0;
  /** What a light gives off at a place on it, (su, sv) from 0 to 1 along its edges. */
  const radiance = (k: number, su: number, sv: number): void => {
    const L = k * LIGHT;
    const level = lights[L + 14];
    const gw = lights[L + 15];
    if (gw === 0) {
      Lr = Lg = Lb = level;
      return;
    }
    const gh = lights[L + 16];
    const cx = Math.min(gw - 1, Math.max(0, Math.floor(su * gw)));
    const cy = Math.min(gh - 1, Math.max(0, Math.floor(sv * gh)));
    const at = lights[L + 17] + (cy * gw + cx) * 3;
    Lr = grids[at] * level;
    Lg = grids[at + 1] * level;
    Lb = grids[at + 2] * level;
  };

  // ---------- The texels ----------
  const texels = job.texels;
  const texelCount = texels.length / TEXEL;
  const light = new Float32Array(texelCount * groups * 3);
  const valid = new Float32Array(texelCount);
  const sample = new Float32Array(groups * 3);
  const total = new Float64Array(groups * 3);
  const R2A = 0.7548776662466927;
  const R2B = 0.5698402909980532;

  let rs = 1;
  const rnd = (): number => {
    rs ^= rs << 13;
    rs ^= rs >>> 17;
    rs ^= rs << 5;
    return (rs >>> 0) / 4294967296;
  };

  for (let i = 0; i < texelCount; i++) {
    const X = i * TEXEL;
    rs = (Math.imul(i + 1, 2654435761) ^ Math.imul(job.seed + 1, 1597334677)) | 1;
    for (let w = 0; w < 4; w++) rnd();
    const h0 = rnd();
    const h1 = rnd();
    total.fill(0);
    let kept = 0;

    for (let s = 0; s < job.samples; s++) {
      const ju = texels[X + 12] + (texels[X + 13] - texels[X + 12]) * rnd();
      const jv = texels[X + 14] + (texels[X + 15] - texels[X + 14]) * rnd();
      let nx = texels[X + 3];
      let ny = texels[X + 4];
      let nz = texels[X + 5];
      let ox = texels[X] + texels[X + 6] * ju + texels[X + 9] * jv + nx * EPS;
      let oy = texels[X + 1] + texels[X + 7] * ju + texels[X + 10] * jv + ny * EPS;
      let oz = texels[X + 2] + texels[X + 8] * ju + texels[X + 11] * jv + nz * EPS;
      let Tr = 1;
      let Tg = 1;
      let Tb = 1;
      let inside = false;
      sample.fill(0);

      for (let depth = 0; depth <= job.bounces; depth++) {
        // Straight to a light: pick one, and a place on it.
        if (active.length > 0) {
          const g = active[Math.min(active.length - 1, Math.floor(rnd() * active.length))];
          let pick = rnd() * groupPower[g];
          let k = -1;
          for (let c = 0; c < lightCount; c++) {
            if (lights[c * LIGHT + 13] !== g) continue;
            k = c;
            pick -= power[c];
            if (pick <= 0) break;
          }
          const L = k * LIGHT;
          const su = rnd();
          const sv = rnd();
          let wx = lights[L] + lights[L + 3] * su + lights[L + 6] * sv - ox;
          let wy = lights[L + 1] + lights[L + 4] * su + lights[L + 7] * sv - oy;
          let wz = lights[L + 2] + lights[L + 5] * su + lights[L + 8] * sv - oz;
          const d2 = wx * wx + wy * wy + wz * wz;
          const dist = Math.sqrt(d2);
          wx /= dist;
          wy /= dist;
          wz /= dist;
          const cosHere = nx * wx + ny * wy + nz * wz;
          const cosThere = -(lights[L + 9] * wx + lights[L + 10] * wy + lights[L + 11] * wz);
          if (cosHere > 1e-4 && cosThere > 1e-4 && !cast(ox, oy, oz, wx, wy, wz, dist - 2e-3, true)) {
            const pdfLight = (chance(k) * d2) / (lights[L + 12] * cosThere);
            const pdfBounce = cosHere / Math.PI;
            const weight = (pdfLight * pdfLight) / (pdfLight * pdfLight + pdfBounce * pdfBounce);
            const f = (cosHere / pdfLight) * weight;
            radiance(k, su, sv);
            sample[g * 3] += Tr * Lr * f;
            sample[g * 3 + 1] += Tg * Lg * f;
            sample[g * 3 + 2] += Tb * Lb * f;
          }
        }

        // Onward, in a direction a matte surface would send it.
        const u1 = depth === 0 ? (h0 + (s + 0.5) * R2A) % 1 : rnd();
        const u2 = depth === 0 ? (h1 + (s + 0.5) * R2B) % 1 : rnd();
        const sign = nz >= 0 ? 1 : -1;
        const a = -1 / (sign + nz);
        const b = nx * ny * a;
        const r = Math.sqrt(u1);
        const phi = Math.PI * 2 * u2;
        const lx = r * Math.cos(phi);
        const ly = r * Math.sin(phi);
        const lz = Math.sqrt(Math.max(0, 1 - u1));
        const dx = (1 + sign * nx * nx * a) * lx + b * ly + nx * lz;
        const dy = sign * b * lx + (sign + ny * ny * a) * ly + ny * lz;
        const dz = -sign * nx * lx - ny * ly + nz * lz;
        if (!cast(ox, oy, oz, dx, dy, dz, 1e9, false)) break;
        if (hitBack) {
          // The back of a surface: on the first step, the sample began inside something solid.
          inside = depth === 0;
          break;
        }
        const j = hitTri;
        const t = hitT;
        const tri = order[j];
        const hx = ox + dx * t;
        const hy = oy + dy * t;
        const hz = oz + dz * t;
        const k = triLight[tri];
        if (k >= 0) {
          const L = k * LIGHT;
          const cosThere = -(lights[L + 9] * dx + lights[L + 10] * dy + lights[L + 11] * dz);
          if (cosThere > 1e-4) {
            const pdfLight = (chance(k) * t * t) / (lights[L + 12] * cosThere);
            const pdfBounce = lz / Math.PI;
            const weight = (pdfBounce * pdfBounce) / (pdfLight * pdfLight + pdfBounce * pdfBounce);
            const rx = hx - lights[L];
            const ry = hy - lights[L + 1];
            const rz = hz - lights[L + 2];
            const uu = lights[L + 3] * lights[L + 3] + lights[L + 4] * lights[L + 4] + lights[L + 5] * lights[L + 5];
            const vv = lights[L + 6] * lights[L + 6] + lights[L + 7] * lights[L + 7] + lights[L + 8] * lights[L + 8];
            radiance(k, (rx * lights[L + 3] + ry * lights[L + 4] + rz * lights[L + 5]) / uu, (rx * lights[L + 6] + ry * lights[L + 7] + rz * lights[L + 8]) / vv);
            const g = lights[L + 13];
            const f = Math.PI * weight;
            sample[g * 3] += Tr * Lr * f;
            sample[g * 3 + 1] += Tg * Lg * f;
            sample[g * 3 + 2] += Tb * Lb * f;
          }
        }
        const surface = triSurface[tri] * 3;
        Tr *= albedo[surface];
        Tg *= albedo[surface + 1];
        Tb *= albedo[surface + 2];
        const strongest = Math.max(Tr, Tg, Tb);
        if (strongest < 1e-4) break;
        if (depth >= 2) {
          const keep = Math.min(0.95, strongest);
          if (rnd() > keep) break;
          Tr /= keep;
          Tg /= keep;
          Tb /= keep;
        }
        nx = facing[j * 3];
        ny = facing[j * 3 + 1];
        nz = facing[j * 3 + 2];
        ox = hx + nx * EPS;
        oy = hy + ny * EPS;
        oz = hz + nz * EPS;
      }

      if (inside) continue;
      kept++;
      for (let c = 0; c < groups * 3; c++) total[c] += sample[c];
    }

    valid[i] = kept / job.samples;
    if (kept > 0) for (let c = 0; c < groups * 3; c++) light[i * groups * 3 + c] = total[c] / kept;
    if (progress && (i & 1023) === 1023) progress(i + 1);
  }
  return { light, valid };
}
