/* Moteur de scan : détection de la feuille, redressement, nettoyage, PDF.
   Tout se passe dans le téléphone, aucune image n'est envoyée. */
const Scan = (() => {
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const ctx2 = c => c.getContext('2d', { willReadFrequently: true });
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function resize(src, long) {
    const k = Math.min(1, long / Math.max(src.width, src.height));
    const c = mk(src.width * k, src.height * k), x = ctx2(c);
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  /* ---------- Détection des quatre coins ---------- */
  function blur(a, w, h) { // noyau 1-4-6-4-1
    const t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w, p = k => a[i + clamp(x + k, 0, w - 1)];
      t[i + x] = (p(-2) + p(2) + 4 * (p(-1) + p(1)) + 6 * p(0)) / 16;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = k => t[clamp(y + k, 0, h - 1) * w + x];
      o[y * w + x] = (p(-2) + p(2) + 4 * (p(-1) + p(1)) + 6 * p(0)) / 16;
    }
    return o;
  }
  function gradient(cv) { // pour chaque pixel, le canal le plus contrasté
    const w = cv.width, h = cv.height, d = ctx2(cv).getImageData(0, 0, w, h).data;
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
    for (let k = 0; k < 3; k++) {
      let a = new Float32Array(w * h);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + k];
      a = blur(a, w, h);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const dx = (a[i + 1] - a[i - 1]) * 2 + a[i - w + 1] - a[i - w - 1] + a[i + w + 1] - a[i + w - 1];
        const dy = (a[i + w] - a[i - w]) * 2 + a[i + w - 1] - a[i - w - 1] + a[i + w + 1] - a[i - w + 1];
        const m = Math.hypot(dx, dy) / 4;
        if (m > mag[i]) { mag[i] = m; gx[i] = dx / 4; gy[i] = dy / 4; }
      }
    }
    return { w, h, gx, gy, mag };
  }
  function meet(a, b) {
    const D = a.c * b.s - b.c * a.s;
    return Math.abs(D) < 1e-6 ? null : [(a.r * b.s - b.r * a.s) / D, (a.c * b.r - b.c * a.r) / D];
  }

  function detect(src) {
    const cv = resize(src, 400), g = gradient(cv), { w, h, gx, gy, mag } = g;
    const sorted = Float32Array.from(mag).sort();
    const thr = clamp(sorted[Math.floor(sorted.length * .85)], 4, 14);
    const T = 180, R = Math.ceil(Math.hypot(w, h)), acc = new Float32Array(T * (2 * R + 1));
    const C = [], S = [];
    for (let t = 0; t < T; t++) { C[t] = Math.cos(t * Math.PI / T); S[t] = Math.sin(t * Math.PI / T); }
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, m = mag[i];
      if (m < thr) continue;
      const ox = Math.round(gx[i] / m), oy = Math.round(gy[i] / m);
      if (mag[i + ox + oy * w] > m || mag[i - ox - oy * w] > m) continue;
      const t0 = Math.round(Math.atan2(gy[i], gx[i]) * T / Math.PI), v = .4 + Math.min(m, 40) / 66;
      for (let k = -4; k <= 4; k++) {
        const t = ((t0 + k) % T + T) % T;
        acc[t * (2 * R + 1) + Math.round(x * C[t] + y * S[t]) + R] += v;
      }
    }
    const peaks = [], minV = Math.min(w, h) * .12;
    for (let t = 0; t < T; t++) for (let r = 0; r <= 2 * R; r++) {
      const v = acc[t * (2 * R + 1) + r];
      if (v > minV) peaks.push({ t, r: r - R, v });
    }
    peaks.sort((a, b) => b.v - a.v);
    const V = [], H = [];
    for (const p of peaks) {
      const list = p.t < 45 || p.t > 135 ? V : H;
      if (list.length >= 15) { if (V.length >= 15 && H.length >= 15) break; continue; }
      const near = list.some(q => {
        let dt = Math.abs(q.t - p.t), dr = Math.abs(q.r - p.r);
        if (dt > 90) { dt = 180 - dt; dr = Math.abs(q.r + p.r); }
        return dt < 7 && dr < 7;
      });
      if (!near) list.push({ ...p, c: C[p.t], s: S[p.t] });
    }
    // Les bords de la photo comptent aussi, au cas où la feuille dépasse
    V.push({ c: 1, s: 0, r: 1, b: 1 }, { c: 1, s: 0, r: w - 2, b: 1 });
    H.push({ c: 0, s: 1, r: 1, b: 1 }, { c: 0, s: 1, r: h - 2, b: 1 });

    const side = (p, q, line) => { // part du côté réellement bordée par un contraste
      if (line.b) return [.6, .3];
      const L = dist(p, q), nx = -(q[1] - p[1]) / L, ny = (q[0] - p[0]) / L; // normale vers l'intérieur
      let hit = 0, sg = 0; const N = 40;
      for (let k = 0; k < N; k++) {
        const f = (k + .5) / N, x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f;
        let best = 0;
        for (let o = -2; o <= 2; o++) {
          const X = Math.round(x + nx * o), Y = Math.round(y + ny * o);
          if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue;
          const j = Y * w + X, d = gx[j] * nx + gy[j] * ny;
          if (Math.abs(d) > Math.abs(best)) best = d;
        }
        if (Math.abs(best) > thr * .8) { hit++; sg += Math.sign(best); }
      }
      return [(hit * .3 + Math.abs(sg) * .7) / N, sg / N];
    };
    let best = null;
    const mid = (l, vert) => vert ? (l.r - h / 2 * l.s) / l.c : (l.r - w / 2 * l.c) / l.s;
    V.sort((a, b) => mid(a, 1) - mid(b, 1)); H.sort((a, b) => mid(a, 0) - mid(b, 0));
    const ok = p => p && p[0] > -w * .02 && p[1] > -h * .02 && p[0] < w * 1.02 && p[1] < h * 1.02;
    for (let a = 0; a < V.length; a++) for (let b = a + 1; b < V.length; b++) {
      if (mid(V[b], 1) - mid(V[a], 1) < w * .15) continue;
      for (let c = 0; c < H.length; c++) {
        const tl = meet(V[a], H[c]), tr = meet(V[b], H[c]);
        if (!ok(tl) || !ok(tr)) continue;
        for (let d = c + 1; d < H.length; d++) {
          if ((V[a].b ? 1 : 0) + (V[b].b ? 1 : 0) + (H[c].b ? 1 : 0) + (H[d].b ? 1 : 0) > 2) continue;
          const bl = meet(V[a], H[d]), br = meet(V[b], H[d]);
          if (!ok(bl) || !ok(br)) continue;
          const q = [tl, tr, br, bl], A = area(q) / (w * h);
          if (A < .1 || !convex(q)) continue;
          const s = [side(tl, tr, H[c]), side(tr, br, V[b]), side(br, bl, H[d]), side(bl, tl, V[a])];
          const sup = s.map(v => v[0]), mn = Math.min(...sup), avg = (sup[0] + sup[1] + sup[2] + sup[3]) / 4;
          if (mn < .3) continue;
          const sign = (s[0][1] + s[1][1] + s[2][1] + s[3][1]) / 4;
          const score = (mn + avg) / 2 * (.8 + .2 * sign) * Math.pow(A, .3);
          if (!best || score > best.score) best = { q, score, avg };
        }
      }
    }
    if (!best || best.avg < .55) return { quad: full(), found: false };
    let q = best.q.map(p => [p[0] / w, p[1] / h]);
    q = refine(src, q);
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    q = q.map(p => [clamp(p[0] + (cx - p[0]) * .006, 0, 1), clamp(p[1] + (cy - p[1]) * .006, 0, 1)]);
    return { quad: q, found: true };
  }

  function refine(src, quad) { // ajuste chaque côté sur une image trois fois plus fine
    const cv = resize(src, 1200), { w, h, gx, gy } = gradient(cv), P = quad.map(p => [p[0] * w, p[1] * h]);
    const lines = P.map((p, i) => {
      const q = P[(i + 1) % 4], L = dist(p, q), nx = -(q[1] - p[1]) / L, ny = (q[0] - p[0]) / L;
      const base = { c: nx, s: ny, r: nx * p[0] + ny * p[1] };
      let pts = [];
      for (let k = 0; k < 60; k++) {
        const f = .05 + .9 * k / 59, x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f;
        let b = 0, bo = 0;
        for (let o = -8; o <= 8; o++) {
          const X = Math.round(x + nx * o), Y = Math.round(y + ny * o);
          if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue;
          const j = Y * w + X, d = Math.abs(gx[j] * nx + gy[j] * ny);
          if (d > b) { b = d; bo = o; }
        }
        if (b > 4) pts.push([f * L, bo]);
      }
      let m = 0, n = 0;
      for (let it = 0; it < 4; it++) {
        if (pts.length < 20) return base;
        let sx = 0, sy = 0, sxx = 0, sxy = 0; const N = pts.length;
        for (const [a, o] of pts) { sx += a; sy += o; sxx += a * a; sxy += a * o; }
        m = (N * sxy - sx * sy) / (N * sxx - sx * sx || 1); n = (sy - m * sx) / N;
        const lim = [4, 2.5, 1.6, 1.6][it];
        pts = pts.filter(([a, o]) => Math.abs(o - m * a - n) < lim);
      }
      const A = [p[0] + nx * n, p[1] + ny * n], B = [q[0] + nx * (n + m * L), q[1] + ny * (n + m * L)];
      const l = dist(A, B), c = -(B[1] - A[1]) / l, s = (B[0] - A[0]) / l;
      return { c, s, r: c * A[0] + s * A[1] };
    });
    const out = [meet(lines[3], lines[0]), meet(lines[0], lines[1]), meet(lines[1], lines[2]), meet(lines[2], lines[3])];
    if (out.some((p, i) => !p || dist(p, P[i]) > 24)) return quad;
    return out.map(p => [p[0] / w, p[1] / h]);
  }

  const full = () => [[0, 0], [1, 0], [1, 1], [0, 1]];
  const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  function convex(q) {
    let sg = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(z) < 1e-9 || (sg && Math.sign(z) !== sg)) return false;
      sg = Math.sign(z);
    }
    return true;
  }

  // Cadre exploitable : convexe, non retourné et pas minuscule
  const usable = q => convex(q) && q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0) / 2 > .004;

  /* ---------- Redressement ---------- */
  function homography(q) { // carré unité -> quadrilatère
    const [p0, p1, p2, p3] = q;
    const sx = p0[0] - p1[0] + p2[0] - p3[0], sy = p0[1] - p1[1] + p2[1] - p3[1];
    const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1];
    const D = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / D, h = (dx1 * sy - sx * dy1) / D;
    return [p1[0] - p0[0] + g * p1[0], p3[0] - p0[0] + h * p3[0], p0[0], p1[1] - p0[1] + g * p1[1], p3[1] - p0[1] + h * p3[1], p0[1], g, h, 1];
  }
  const apply = (H, x, y) => { const d = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d]; };
  const invert = m => [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];

  function ratioOf(P, w, h) { // largeur / hauteur réelle de la feuille, perspective comprise
    const sides = (dist(P[0], P[1]) + dist(P[3], P[2])) / (dist(P[1], P[2]) + dist(P[0], P[3]));
    let r = sides;
    const H = homography(P.map(p => [p[0] - w / 2, p[1] - h / 2]));
    const [a, b, , d, e, , g, i] = H;
    if (Math.abs(g * i) > 1e-4) {
      const f2 = -(a * b + d * e) / (g * i), m = Math.max(w, h);
      if (f2 > (.5 * m) ** 2 && f2 < (3 * m) ** 2) {
        const z = Math.sqrt(((a * a + d * d) / f2 + g * g) / ((b * b + e * e) / f2 + i * i));
        if (z / sides > .7 && z / sides < 1.43) r = z;
      }
    }
    for (const t of [1 / Math.SQRT2, Math.SQRT2]) if (Math.abs(r / t - 1) < .07) r = t; // format A
    return r;
  }

  function warp(src, quad, long) {
    const w = src.width, h = src.height, P = quad.map(p => [p[0] * w, p[1] * h]);
    const isFull = quad.every((p, i) => dist(p, full()[i]) < .002);
    if (isFull) return resize(src, long);
    const r = ratioOf(P, w, h);
    const need = Math.max(dist(P[0], P[1]), dist(P[3], P[2]), dist(P[1], P[2]), dist(P[0], P[3])) * 1.1;
    const L = Math.min(long, need), W = Math.max(8, Math.round(r >= 1 ? L : L * r)), Hh = Math.max(8, Math.round(r >= 1 ? L / r : L));
    const H = homography(P), s = ctx2(src).getImageData(0, 0, w, h).data;
    const out = mk(W, Hh), x = ctx2(out), im = x.createImageData(W, Hh), o = im.data;
    let k = 0;
    for (let y = 0; y < Hh; y++) {
      const v = (y + .5) / Hh;
      for (let X = 0; X < W; X++, k += 4) {
        const u = (X + .5) / W, d = H[6] * u + H[7] * v + 1;
        const sx = clamp((H[0] * u + H[1] * v + H[2]) / d - .5, 0, w - 1.001), sy = clamp((H[3] * u + H[4] * v + H[5]) / d - .5, 0, h - 1.001);
        const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i = (iy * w + ix) * 4, j = i + w * 4;
        const A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy;
        o[k] = s[i] * A + s[i + 4] * B + s[j] * C + s[j + 4] * D;
        o[k + 1] = s[i + 1] * A + s[i + 5] * B + s[j + 1] * C + s[j + 5] * D;
        o[k + 2] = s[i + 2] * A + s[i + 6] * B + s[j + 2] * C + s[j + 6] * D;
        o[k + 3] = 255;
      }
    }
    x.putImageData(im, 0, 0);
    return out;
  }

  function rotate(cv, rot) {
    rot = ((rot % 4) + 4) % 4;
    if (!rot) return cv;
    const c = mk(rot % 2 ? cv.height : cv.width, rot % 2 ? cv.width : cv.height), x = ctx2(c);
    x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 2);
    x.drawImage(cv, -cv.width / 2, -cv.height / 2);
    return c;
  }

  /* ---------- Nettoyage : papier blanc, ombres effacées ---------- */
  function paperLight(cv) { // carte grossière de la couleur du papier sous l'éclairage
    const sm = resize(cv, 480), w = sm.width, h = sm.height, d = ctx2(sm).getImageData(0, 0, w, h).data;
    const S = 8, gw = Math.ceil(w / S), gh = Math.ceil(h / S), maps = [];
    for (let k = 0; k < 3; k++) {
      let m = new Float32Array(gw * gh);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y / S | 0) * gw + (x / S | 0), v = d[(y * w + x) * 4 + k];
        if (v > m[i]) m[i] = v;
      }
      const morph = (a, r, f) => {
        const pass = (a, dx, dy) => { const o = new Float32Array(a.length);
          for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let b = a[y * gw + x];
            for (let q = -r; q <= r; q++) { const X = x + q * dx, Y = y + q * dy; if (X >= 0 && Y >= 0 && X < gw && Y < gh) b = f(b, a[Y * gw + X]); }
            o[y * gw + x] = b; } return o; };
        return pass(pass(a, 1, 0), 0, 1);
      };
      m = morph(morph(m, 2, Math.max), 2, Math.min);
      const hi = Float32Array.from(m).sort()[Math.floor(m.length * .9)] || 1;
      for (let i = 0; i < m.length; i++) m[i] = Math.max(m[i], hi * .4, 8); // une photo sombre reste sombre
      maps.push(blur(m, gw, gh));
    }
    return { maps, gw, gh, sx: w / cv.width / S, sy: h / cv.height / S };
  }

  function filter(cv, mode, light = 0, contrast = 0) {
    const w = cv.width, h = cv.height, out = mk(w, h), x = ctx2(out);
    const im = ctx2(cv).getImageData(0, 0, w, h), d = im.data;
    const lut = new Uint8ClampedArray(256), k = Math.pow(2, contrast / 40);
    for (let i = 0; i < 256; i++) lut[i] = (i - 128) * k + 128 + light * 1.6;
    if (mode === 'original') {
      for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
    } else {
      const { maps: [A, B, C], gw, gh, sx, sy } = paperLight(cv);
      const lo = mode === 'nb' ? .5 : .1, hi = mode === 'nb' ? .8 : .9, sc = 255 / (hi - lo);
      let i = 0;
      for (let y = 0; y < h; y++) {
        const gy = clamp(y * sy - .5, 0, gh - 1), y0 = gy | 0, y1 = Math.min(y0 + 1, gh - 1), fy = gy - y0;
        for (let X = 0; X < w; X++, i += 4) {
          const gx = clamp(X * sx - .5, 0, gw - 1), x0 = gx | 0, x1 = Math.min(x0 + 1, gw - 1), fx = gx - x0;
          const a = y0 * gw + x0, b = y0 * gw + x1, c = y1 * gw + x0, e = y1 * gw + x1;
          const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, we = fx * fy;
          let r = d[i] / (A[a] * wa + A[b] * wb + A[c] * wc + A[e] * we);
          let g = d[i + 1] / (B[a] * wa + B[b] * wb + B[c] * wc + B[e] * we);
          let u = d[i + 2] / (C[a] * wa + C[b] * wb + C[c] * wc + C[e] * we);
          if (mode !== 'net') r = g = u = r * .3 + g * .59 + u * .11;
          else { const l = r * .3 + g * .59 + u * .11; r = l + (r - l) * 1.2; g = l + (g - l) * 1.2; u = l + (u - l) * 1.2; }
          d[i] = lut[clamp((r - lo) * sc, 0, 255) | 0];
          d[i + 1] = lut[clamp((g - lo) * sc, 0, 255) | 0];
          d[i + 2] = lut[clamp((u - lo) * sc, 0, 255) | 0];
        }
      }
    }
    x.putImageData(im, 0, 0);
    return out;
  }

  /* ---------- Vidéo : une image nette par page montrée ---------- */
  async function videoFrames(file, onProgress) {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    v.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none'; document.body.append(v);
    const wait = (ev, ms) => new Promise((res, rej) => { const t = setTimeout(() => { off(); rej(Error('délai')); }, ms);
      const y = () => { off(); res(); }, n = () => { off(); rej(Error('vidéo illisible')); };
      const off = () => { clearTimeout(t); v.removeEventListener(ev, y); v.removeEventListener('error', n); };
      v.addEventListener(ev, y); v.addEventListener('error', n); });
    try {
      // En mode économie d'énergie, iOS ne charge que la durée et refuse la lecture : se déplacer dans la vidéo suffit alors
      if (v.readyState < 1) { const p = wait('loadedmetadata', 20000); v.load(); await p; }
      try { await Promise.race([v.play(), new Promise(r => setTimeout(r, 1500))]); } catch {}
      v.pause();
      let dur = v.duration;
      if (!isFinite(dur)) { const p = wait('seeked', 8000); v.currentTime = 1e6; await p.catch(() => {}); dur = v.currentTime || 1; }
      const seek = async t => { if (Math.abs(v.currentTime - t) < .001) return; const p = wait('seeked', 8000); v.currentTime = t; await p; };
      let missed = 0;
      const n = clamp(Math.round(dur / .3), 3, 150), sm = [], c = mk(200, 200 * v.videoHeight / v.videoWidth), x = ctx2(c);
      for (let i = 0; i < n; i++) {
        const t = dur * (i + .5) / n;
        try { await seek(t); } catch (e) { if (++missed > 3) throw e; continue; }
        x.drawImage(v, 0, 0, c.width, c.height);
        const d = x.getImageData(0, 0, c.width, c.height).data, w = c.width, h = c.height, g = new Float32Array(w * h);
        for (let k = 0; k < g.length; k++) g[k] = d[k * 4] * .3 + d[k * 4 + 1] * .59 + d[k * 4 + 2] * .11;
        let sharp = 0;
        for (let y = 1; y < h - 1; y++) for (let X = 1; X < w - 1; X++) { const k = y * w + X, l = 4 * g[k] - g[k - 1] - g[k + 1] - g[k - w] - g[k + w]; sharp += l * l; }
        sm.push({ t, g, sharp });
        onProgress?.((i + 1) / n);
      }
      if (!sm.length) throw Error('vidéo vide');
      const diff = (a, b) => { let s = 0; for (let k = 0; k < a.g.length; k += 2) s += Math.abs(a.g[k] - b.g[k]); return s / (a.g.length / 2); };
      const mv = sm.map((s, i) => i ? diff(s, sm[i - 1]) : 0), calm = [...mv.slice(1)].sort((a, b) => a - b)[Math.floor((sm.length - 1) * .4)] || 0;
      const lim = Math.max(5, calm * 2.2), runs = [[sm[0]]];
      for (let i = 1; i < sm.length; i++) mv[i] > lim ? runs.push([sm[i]]) : runs[runs.length - 1].push(sm[i]);
      let picks = runs.filter(r => r.length > 1).map(r => r.reduce((a, b) => b.sharp > a.sharp ? b : a));
      if (!picks.length) picks = [sm.reduce((a, b) => b.sharp > a.sharp ? b : a)];
      const uniq = [];
      for (const p of picks) { const k = uniq.findIndex(q => diff(p, q) < lim); if (k < 0) uniq.push(p); else if (p.sharp > uniq[k].sharp) uniq[k] = p; }
      const res = [];
      for (const p of uniq.sort((a, b) => a.t - b.t).slice(0, 30)) {
        await seek(p.t);
        const f = mk(v.videoWidth, v.videoHeight); ctx2(f).drawImage(v, 0, 0);
        const blob = await new Promise((y, no) => f.toBlob(b => b ? y(b) : no(Error('jpeg')), 'image/jpeg', .93));
        res.push({ blob, thumb: resize(f, 320) }); f.width = f.height = 0; // une image pleine taille à la fois
      }
      return res;
    } finally { v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url); }
  }

  /* ---------- PDF ---------- */
  // pages : [{jpeg:Uint8Array, w, h}], size : 'a4' ou 'image'
  function pdf(pages, title, size = 'a4') {
    const enc = new TextEncoder(), parts = [], off = []; let len = 0;
    const put = p => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); len += b.length; };
    const obj = (id, body, data) => { off[id] = len; put(`${id} 0 obj\n${body}\n`); if (data) { put('stream\n'); put(data); put('\nendstream\n'); } put('endobj\n'); };
    const hex = '<FEFF' + [...Array(title.length).keys()].map(i => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
    const z = n => String(n).padStart(2, '0'), n = new Date();
    put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, '<</Type/Catalog/Pages 2 0 R>>');
    obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}]>>`);
    obj(3, `<</Title ${hex}/Producer(Scan papier)/CreationDate(D:${n.getFullYear()}${z(n.getMonth() + 1)}${z(n.getDate())}${z(n.getHours())}${z(n.getMinutes())}${z(n.getSeconds())})>>`);
    pages.forEach((p, i) => {
      const id = 4 + i * 3, land = p.w > p.h, r = p.w / p.h;
      let W = land ? 841.89 : 595.28, H = land ? 595.28 : 841.89, w = W, h = H, x = 0, y = 0;
      if (Math.abs(r / (W / H) - 1) > .025) {
        if (size === 'image') { r > W / H ? H = W / r : W = H * r; w = W; h = H; }
        else { r > W / H ? h = W / r : w = H * r; x = (W - w) / 2; y = (H - h) / 2; }
      }
      const f = v => v.toFixed(2), s = enc.encode(`q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /I Do Q`);
      obj(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(W)} ${f(H)}]/Resources<</XObject<</I ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>`);
      obj(id + 1, `<</Length ${s.length}>>`, s);
      obj(id + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpeg.length}>>`, p.jpeg);
    });
    const start = len, N = 4 + pages.length * 3;
    put(`xref\n0 ${N}\n0000000000 65535 f \n`);
    for (let i = 1; i < N; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n');
    put(`trailer\n<</Size ${N}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  return { mk, ctx2, clamp, resize, detect, full, convex, usable, homography, apply, invert, warp, rotate, filter, videoFrames, pdf };
})();
