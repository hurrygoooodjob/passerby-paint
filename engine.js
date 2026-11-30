/*
 * PasserbyEngine v1.3.0 — deterministic, mask-local flat colour illustration.
 * No remote requests, generative-model inference or source-detail texture.
 * UNLICENSED: publication licence has not been selected.
 * Input photographs retain their own rights.
 */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  const makeImage = (data, width, height) => typeof ImageData !== 'undefined'
    ? new ImageData(data, width, height) : { data, width, height };
  const srgb = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; srgb[i] = c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }
  function lab(r, g, b) {
    r = srgb[clamp(Math.round(r), 0, 255)]; g = srgb[clamp(Math.round(g), 0, 255)]; b = srgb[clamp(Math.round(b), 0, 255)];
    const f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((.4124564 * r + .3575761 * g + .1804375 * b) / .95047);
    const y = f(.2126729 * r + .7151522 * g + .072175 * b);
    const z = f((.0193339 * r + .119192 * g + .9503041 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  function hash(x, y, seed) {
    let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16;
    return (n >>> 0) / 4294967295;
  }
  function noise(x, y, cell, seed) {
    const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed), c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  function components(mask, w, h) {
    const ids = new Int32Array(mask.length); ids.fill(-1);
    const queue = new Int32Array(mask.length), groups = [];
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p] || ids[p] >= 0) continue;
      const id = groups.length, points = [], box = [w, h, 0, 0];
      let a = 0, b = 1; queue[0] = p; ids[p] = id;
      while (a < b) {
        const v = queue[a++], x = v % w, y = Math.floor(v / w); points.push(v);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
        if (x && mask[v - 1] && ids[v - 1] < 0) { ids[v - 1] = id; queue[b++] = v - 1; }
        if (x + 1 < w && mask[v + 1] && ids[v + 1] < 0) { ids[v + 1] = id; queue[b++] = v + 1; }
        if (y && mask[v - w] && ids[v - w] < 0) { ids[v - w] = id; queue[b++] = v - w; }
        if (y + 1 < h && mask[v + w] && ids[v + w] < 0) { ids[v + w] = id; queue[b++] = v + w; }
      }
      groups.push({ id, points, box });
    }
    return { ids, groups };
  }
  function maskedBlur(group, ids, rgb, w, radius, sigma) {
    // A mask-normalised bilateral kernel smooths texture without manufacturing
    // a broad transition colour between hair, skin, clothes and nearby regions.
    const blurred = new Float32Array(group.points.length * 3);
    const [x0, y0, x1, y1] = group.box, offsets = [];
    const spatialSigma = Math.max(1, radius * .62);
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= radius * radius) offsets.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * spatialSigma * spatialSigma))]);
    }
    const rangeWeights = new Float32Array(195076);
    for (let i = 0; i < rangeWeights.length; i++) rangeWeights[i] = Math.exp(-i / (2 * sigma * sigma));
    group.points.forEach((p, i) => {
      const x = p % w, y = Math.floor(p / w), r0 = rgb[p * 3], g0 = rgb[p * 3 + 1], b0 = rgb[p * 3 + 2];
      let rr = 0, gg = 0, bb = 0, den = 0;
      for (const [dx, dy, sw] of offsets) {
        const xx = x + dx, yy = y + dy;
        if (xx < x0 || xx > x1 || yy < y0 || yy > y1) continue;
        const q = yy * w + xx; if (ids[q] !== group.id) continue;
        const r = rgb[q * 3], g = rgb[q * 3 + 1], b = rgb[q * 3 + 2];
        const d = Math.round((r - r0) ** 2 + (g - g0) ** 2 + (b - b0) ** 2);
        const weight = sw * rangeWeights[Math.min(d, 195075)];
        den += weight; rr += r * weight; gg += g * weight; bb += b * weight;
      }
      blurred[i * 3] = rr / den; blurred[i * 3 + 1] = gg / den; blurred[i * 3 + 2] = bb / den;
    });
    return blurred;
  }
  function cluster(samples, k, iterations) {
    // Start with frequent colour bins; isolated specular/skin highlights cannot
    // steal every palette slot, while distinct small colour areas still qualify.
    const bins = new Map();
    samples.forEach(s => {
      const key = `${Math.round(s[0] / 7)},${Math.round(s[1] / 9)},${Math.round(s[2] / 9)}`;
      let b = bins.get(key); if (!b) { b = { n: 0, s: [0, 0, 0] }; bins.set(key, b); }
      b.n++; for (let c = 0; c < 3; c++) b.s[c] += s[c];
    });
    const candidates = [...bins.values()].map(b => ({ n: b.n, s: b.s.map(v => v / b.n) })).sort((a, b) => b.n - a.n);
    const centers = [candidates[0].s.slice()];
    while (centers.length < Math.min(k, candidates.length)) {
      let best = null, score = 0;
      candidates.forEach(b => { const v = Math.min(...centers.map(c => dist(b.s, c))) * Math.pow(b.n, .42); if (v > score) { score = v; best = b; } });
      if (!best || score < .1) break; centers.push(best.s.slice());
    }
    for (let it = 0; it < iterations; it++) {
      const sums = centers.map(() => [0, 0, 0, 0]);
      for (const s of samples) {
        let best = 0, ds = Infinity; centers.forEach((c, i) => { const d = dist(s, c); if (d < ds) { ds = d; best = i; } });
        for (let c = 0; c < 3; c++) sums[best][c] += s[c]; sums[best][3]++;
      }
      let movement = 0;
      centers.forEach((c, i) => { if (sums[i][3]) { const next = sums[i].slice(0, 3).map(v => v / sums[i][3]); movement += dist(c, next); centers[i] = next; } });
      if (movement < .03) break;
    }
    return centers;
  }
  function removeFragments(group, labels, ids, w, h, threshold, centers) {
    const visited = new Uint8Array(labels.length), queue = new Int32Array(group.points.length);
    let removed = 0;
    for (const start of group.points) {
      if (visited[start]) continue;
      const color = labels[start], boundary = new Map(); let a = 0, b = 1; queue[0] = start; visited[start] = 1;
      while (a < b) {
        const p = queue[a++], x = p % w, y = Math.floor(p / w);
        const nb = []; if (x) nb.push(p - 1); if (x + 1 < w) nb.push(p + 1); if (y) nb.push(p - w); if (y + 1 < h) nb.push(p + w);
        for (const q of nb) {
          if (ids[q] !== group.id) continue;
          if (labels[q] === color) { if (!visited[q]) { visited[q] = 1; queue[b++] = q; } }
          else boundary.set(labels[q], (boundary.get(labels[q]) || 0) + 1);
        }
      }
      if (b < threshold && boundary.size) {
        let target = color, score = -Infinity;
        for (const [c, n] of boundary) { const s = n / (8 + Math.sqrt(dist(centers[color], centers[c]))); if (s > score) { score = s; target = c; } }
        for (let i = 0; i < b; i++) labels[queue[i]] = target;
        removed++;
      }
    }
    return removed;
  }
  // Select a sampled RGB triplet closest to the channel medians. This keeps
  // each region on one observed colour, including when its neighbours differ.
  function representative(points, rgb) {
    if (points.length === 1) return [0, 1, 2].map(c => Math.round(rgb[3 * points[0] + c]));
    const hist = new Uint32Array(768);
    for (const p of points) {
      for (let c = 0; c < 3; c++) hist[c * 256 + Math.round(rgb[3 * p + c])]++;
    }
    const median = [0, 0, 0], target = Math.ceil(points.length / 2);
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let v = 0; v < 256; v++) {
        sum += hist[c * 256 + v];
        if (sum >= target) { median[c] = v; break; }
      }
    }
    let nearest = points[0], best = Infinity;
    for (const p of points) {
      const i = p * 3;
      const d = (rgb[i] - median[0]) ** 2 + (rgb[i+1] - median[1]) ** 2 + (rgb[i+2] - median[2]) ** 2;
      if (d < best) { nearest = p; best = d; }
    }
    return [0, 1, 2].map(c => Math.round(rgb[3 * nearest + c]));
  }

  function linearFromLab(l, a, b) {
    const fy = (l + 16) / 116;
    const invert = t => t > 6 / 29 ? t ** 3 : (t - 16 / 116) / 7.787;
    const x = .95047 * invert(fy + a / 500), y = invert(fy), z = 1.08883 * invert(fy - b / 200);
    return [
      3.2404542*x - 1.5371385*y - .4985314*z,
      -.969266*x + 1.8760108*y + .041556*z,
      .0556434*x - .2040259*y + 1.0572252*z
    ];
  }

  // Increase Lab chroma at fixed L* and hue. Stop on the sRGB boundary,
  // and taper the adjustment near the neutral axis to avoid colouring greys.
  function boostChroma(rgb, percent) {
    const [l, a, b] = lab(...rgb);
    const strength = clamp((Math.hypot(a, b) - 4) / 10, 0, 1) * percent / 100;
    if (!strength) return rgb;
    let lo = 1, hi = 1 + strength;
    const convert = scale => linearFromLab(l, a * scale, b * scale);
    const inGamut = color => color.every(v => v >= -1e-6 && v <= 1.000001);
    let color = convert(hi);
    if (!inGamut(color)) {
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(convert(mid))) lo = mid; else hi = mid;
      }
      color = convert(lo);
    }
    return color.map(v => clamp(Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1/2.4) - .055)), 0, 255));
  }

  // A single label can occur on unrelated pieces of a crowd. Enumerate
  // connected islands, then recover only spatially coherent chroma departures.
  // Recovery does not use brightness edges (e.g. eyebrows, wrinkles or folds).
  function paintIslands(group, labels, ids, rgb, locals, filled, w, h, minArea, saturation) {
    const {visited, residual, aAxis, bAxis} = locals;
    const colors = new Map();
    let recovered = 0;
    function fill(points, source) {
      const color = boostChroma(source, saturation);
      for (const p of points) filled.set(color, 3 * p);
      return color;
    }
    function flood(start, accept, mark) {
      const points = [start];
      mark(start);
      for (let i = 0; i < points.length; i++) {
        const p = points[i], x = p % w;
        const visit = q => {
          if (ids[q] === group.id && accept(q, p)) { mark(q); points.push(q); }
        };
        if (x) visit(p-1);
        if (x+1 < w) visit(p+1);
        if (p >= w) visit(p-w);
        if (p+w < w*h) visit(p+w);
      }
      return points;
    }
    for (const start of group.points) {
      if (visited[start]) continue;
      const island = flood(start, q => !visited[q] && labels[q] === labels[start], q => { visited[q] = 1; });
      const main = representative(island, rgb);
      fill(island, main);
      if (island.length < 2 * minArea) continue;
      const [, a, b] = lab(...main);
      for (const p of island) {
        // Broad and noticeably different colour evidence is needed before
        // introducing a new patch in a deliberately simplified drawing.
        residual[p] = (aAxis[p]-a)**2 + (bAxis[p]-b)**2 >= 9 ** 2 ? 1 : 0;
      }
      for (const p of island) {
        if (!residual[p]) continue;
        const patch = flood(p,
          (q, last) => residual[q] && labels[q] === labels[start] &&
            (aAxis[q]-aAxis[last])**2 + (bAxis[q]-bAxis[last])**2 < 9 ** 2,
          q => { residual[q] = 0; });
        if (patch.length < minArea) continue;
        let left = w, right = 0, top = h, bottom = 0;
        for (const v of patch) {
          const x = v % w, y = Math.floor(v / w);
          left = Math.min(left,x); right = Math.max(right,x);
          top = Math.min(top,y); bottom = Math.max(bottom,y);
        }
        if (right-left < 3 || bottom-top < 3 || patch.length < .18*(right-left+1)*(bottom-top+1)) continue;
        const source = representative(patch, rgb);
        const [, aa, bb] = lab(...source);
        if ((aa-a)**2 + (bb-b)**2 < 10 ** 2) continue;
        fill(patch, source);
        recovered++;
      }
    }
    // Report colours actually used, largest painted areas first.
    for (const p of group.points) {
      const i = 3*p, key = (filled[i]<<16) | (filled[i+1]<<8) | filled[i+2];
      colors.set(key, (colors.get(key) || 0) + 1);
    }
    const palette = [...colors].sort((a,b) => b[1]-a[1]).map(([k]) => [k>>16,(k>>8)&255,k&255]);
    return { colors: palette, recovered };
  }

  function render(input, maskInput, options = {}) {
    const start = now(), width = input && input.width, height = input && input.height;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !input.data || input.data.length !== width * height * 4) throw new Error('原图数据无效。');
    if (!maskInput || maskInput.width !== width || maskInput.height !== height || !maskInput.data || maskInput.data.length !== input.data.length) throw new Error('原图与 mask 的像素尺寸必须一致。');
    const opts = {
      colors: Math.round(clamp(Number(options.colors ?? 5), 3, 12)),
      simplify: clamp(Number(options.simplify ?? 75), 0, 100),
      texture: clamp(Number(options.texture ?? 22), 0, 100),
      saturation: clamp(Number(options.saturation ?? 22), 0, 100),
      edge: clamp(Number(options.edge ?? 20), 0, 100),
      seed: Number.isFinite(Number(options.seed)) ? Number(options.seed) | 0 : 19
    };
    if (Object.values(opts).some(v => !Number.isFinite(v))) throw new Error('效果参数必须为有效数字。');
    const n = width * height, original = input.data, fullMask = new Uint8Array(n); let maskPixels = 0;
    for (let p = 0; p < n; p++) {
      const q = p * 4; fullMask[p] = maskInput.data[q + 3] > 127 && (.2126 * maskInput.data[q] + .7152 * maskInput.data[q + 1] + .0722 * maskInput.data[q + 2]) >= 127.5 ? 1 : 0; maskPixels += fullMask[p];
    }
    if (!maskPixels) throw new Error('mask 没有白色处理区域，请检查黑白方向。');
    const maxSide = 720, scale = Math.min(1, maxSide / Math.max(width, height)), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const wm = new Uint8Array(w * h), rgb = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.ceil(x * width / w), sy = Math.ceil(y * height / h), ex = Math.max(sx + 1, Math.ceil((x + 1) * width / w)), ey = Math.max(sy + 1, Math.ceil((y + 1) * height / h));
      let count = 0, r = 0, g = 0, b = 0;
      for (let yy = sy; yy < ey; yy++) for (let xx = sx; xx < ex; xx++) { const p = yy * width + xx; if (fullMask[p]) { const q = p * 4; count++; r += original[q]; g += original[q + 1]; b += original[q + 2]; } }
      const i = y * w + x;
      if (count) { wm[i] = 1; rgb[i * 3] = r / count; rgb[i * 3 + 1] = g / count; rgb[i * 3 + 2] = b / count; }
    }
    const { ids, groups } = components(wm, w, h), labels = new Int16Array(w * h); labels.fill(-1);
    if (groups.length > 2048) throw new Error('mask 含有超过 2048 个零散区域，请先清理噪点后重试。');
    const filled = new Uint8Array(w*h*3);
    const locals = {
      visited: new Uint8Array(w*h), residual: new Uint8Array(w*h),
      aAxis: new Float32Array(w*h), bAxis: new Float32Array(w*h)
    };
    const componentStats = []; let removedRegions = 0;
    for (const group of groups) {
      const count = group.points.length;
      const radius = Math.round(clamp(Math.sqrt(count) * (.012 + opts.simplify * .00032), 1, 8));
      const blurred = maskedBlur(group, ids, rgb, w, radius, 24 + opts.simplify * .38), labs = new Array(count);
      for (let i = 0; i < count; i++) {
        const p = group.points[i];
        const [l, a, b] = lab(blurred[i*3], blurred[i*3+1], blurred[i*3+2]);
        locals.aAxis[p] = a; locals.bAxis[p] = b;
        labs[i] = [l, a, b];
      }
      const samples = [], stride = Math.max(1, Math.floor(count / 5000));
      for (let i = 0; i < count; i += stride) samples.push(labs[i]);
      const effectiveK = Math.min(opts.colors, Math.max(1, Math.round(Math.sqrt(count) / 3)));
      let centers = cluster(samples, effectiveK, 12);
      // Suppress nearby shades so folds/shadows become one broad flat region.
      const mergeDist = 4 + opts.simplify * .07;
      for (let i = 0; i < centers.length; i++) for (let j = centers.length - 1; j > i; j--) if (dist(centers[i], centers[j]) < mergeDist * mergeDist) centers.splice(j, 1);
      group.points.forEach((p, i) => { let best = 0, d = Infinity; centers.forEach((c, k) => { const dd = dist(labs[i], c); if (dd < d) { d = dd; best = k; } }); labels[p] = best; });
      const passes = opts.simplify >= 65 ? 2 : opts.simplify >= 20 ? 1 : 0;
      for (let it = 0; it < passes; it++) {
        const changes = [];
        for (const p of group.points) {
          const x = p % w, y = Math.floor(p / w), votes = new Uint8Array(centers.length); let total = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy, q = yy * w + xx; if (xx >= 0 && xx < w && yy >= 0 && yy < h && ids[q] === group.id) { votes[labels[q]]++; total++; } }
          let best = labels[p]; for (let k = 0; k < votes.length; k++) if (votes[k] > votes[best]) best = k;
          if (best !== labels[p] && votes[best] > total / 2) changes.push([p, best]);
        }
        changes.forEach(([p, c]) => labels[p] = c);
      }
      const threshold = Math.round(clamp(count * (.0004 + opts.simplify * .000018), 2, 64));
      removedRegions += removeFragments(group, labels, ids, w, h, threshold, centers);
      const minArea = Math.round(clamp(threshold * .55, 12, 32));
      const info = paintIslands(group, labels, ids, rgb, locals, filled, w, h, minArea, opts.saturation);
      componentStats.push({ area: count, radius, colors: info.colors, recovered: info.recovered, minimumRegion: threshold });
    }
    const flat = new Uint8ClampedArray(original), result = new Uint8ClampedArray(original);
    const edgeAmp = opts.edge / 100 * .65, textureAmp = opts.texture / 100 * 15;
    // Internal label borders are gently displaced. No pixel outside the supplied
    // mask can change, and no source-photo hole is introduced at a rough edge.
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const p = y * width + x; if (!fullMask[p]) continue;
      const bx = clamp(Math.floor(x * w / width), 0, w - 1), by = clamp(Math.floor(y * h / height), 0, h - 1), base = by * w + bx, id = ids[base];
      let q = base;
      if (edgeAmp) {
        const jx = (noise(x, y, 6, opts.seed + 4) - .5) * edgeAmp, jy = (noise(x, y, 6, opts.seed + 5) - .5) * edgeAmp;
        const nx = clamp(Math.round((x + .5) * w / width - .5 + jx), 0, w - 1), ny = clamp(Math.round((y + .5) * h / height - .5 + jy), 0, h - 1), cand = ny * w + nx;
        if (ids[cand] === id) q = cand;
      }
      const offset = q * 3, out = p * 4;
      let delta = 0;
      if (textureAmp) {
        const paper = (hash(x, y, opts.seed) - .5) * .78;
        const wash = (noise(x, y, 24, opts.seed + 1) - .5) * .48;
        const fibre = (hash(Math.floor((x + y * .19) / 11), Math.floor(y / 2), opts.seed + 2) - .5) * .42;
        delta = textureAmp * (paper + wash + fibre);
      }
      for (let c = 0; c < 3; c++) { flat[out + c] = filled[offset + c]; result[out + c] = clamp(Math.round(filled[offset + c] + delta), 0, 255); }
      flat[out + 3] = result[out + 3] = 255;
    }
    const stats = {
      durationMs: Math.round(now() - start), width, height, workingWidth: w, workingHeight: h,
      maskPixels, maskCoverage: maskPixels / n, components: groups.length, removedRegions,
      palette: componentStats.flatMap(c => c.colors), componentDetails: componentStats,
      options: opts, version: '1.3.0', backgroundPreserved: true,
      capabilities: 'provided-mask,mask-aware-bilateral,Lab-kmeans,region-simplification,local-source-colour,chroma-recovery,gamut-safe-chroma,opaque-fill,procedural-texture'
    };
    return { imageData: makeImage(result, width, height), flatImageData: makeImage(flat, width, height), stats, maskData: fullMask };
  }
  const api = { render, version: '1.3.0' };
  root.PasserbyEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
