// Carte satellite dessinée sur un canvas. On la fait pivoter pour garder le green en haut.
import { toWorld, fromWorld } from './geo.js';

const TILE = 256;
const MAX_Z = 18;
const TILE_CACHE = 'tiles';

const ign = (z, x, y) =>
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS' +
  `&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`;
const esri = (z, x, y) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

export class HoleMap {
  constructor(canvas, { onTap, onDraw }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTap = onTap;
    this.onDraw = onDraw;
    this.tiles = new Map();
    this.pointers = new Map();
    this.center = [0.5, 0.5];
    this.scale = TILE * 2 ** 16;
    this.rot = 0;
    this.usesEsri = false;
    this.bindGestures();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
  }

  destroy() {
    this.observer.disconnect();
    this.dead = true;
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = width;
    this.h = height;
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.dpr = dpr;
    if (this.fitArgs) this.fit(...this.fitArgs);
    this.draw();
  }

  project(p) {
    return this.worldToScreen(toWorld(p));
  }
  worldToScreen([x, y]) {
    const dx = (x - this.center[0]) * this.scale;
    const dy = (y - this.center[1]) * this.scale;
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [dx * c - dy * s + this.w / 2, dx * s + dy * c + this.h / 2];
  }
  screenToWorld([sx, sy]) {
    const dx = sx - this.w / 2, dy = sy - this.h / 2;
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [this.center[0] + (dx * c + dy * s) / this.scale, this.center[1] + (-dx * s + dy * c) / this.scale];
  }

  // Cadre les points donnés, en orientant l'axe from -> to vers le haut.
  fit(from, to, points, pad) {
    this.fitArgs = [from, to, points, pad];
    if (!this.w) return;
    const a = toWorld(from), b = toWorld(to);
    this.rot = from === to ? 0 : -Math.PI / 2 - Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    const turned = points.map(toWorld).map(([x, y]) => [x * c - y * s, x * s + y * c]);
    const xs = turned.map((p) => p[0]), ys = turned.map((p) => p[1]);
    const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const vw = this.w - pad.left - pad.right, vh = this.h - pad.top - pad.bottom;
    const minSpan = 1e-6; // ~40 m : évite un zoom infini sur un seul point
    this.scale = Math.min(vw / Math.max(box[1] - box[0], minSpan), vh / Math.max(box[3] - box[2], minSpan));
    const cx = (box[0] + box[1]) / 2 - (pad.left - pad.right) / 2 / this.scale;
    const cy = (box[2] + box[3]) / 2 - (pad.top - pad.bottom) / 2 / this.scale;
    this.center = [cx * c + cy * s, -cx * s + cy * c];
    this.draw();
  }

  bindGestures() {
    const el = this.canvas;
    const at = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, at(e));
      if (this.pointers.size === 1) this.tap = { start: at(e), time: e.timeStamp };
      else this.tap = null;
    });
    el.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const now = at(e);
      if (this.tap && Math.hypot(now[0] - this.tap.start[0], now[1] - this.tap.start[1]) < 8) return;
      this.tap = null;
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
        const after = Math.hypot(now[0] - other[0], now[1] - other[1]);
        if (before > 0) this.zoomAt(other, after / before);
      } else {
        const a = this.screenToWorld(prev), b = this.screenToWorld(now);
        this.center = [this.center[0] + a[0] - b[0], this.center[1] + a[1] - b[1]];
      }
      this.fitArgs = null;
      this.pointers.set(e.pointerId, now);
      this.draw();
    });
    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (e.type === 'pointerup' && this.tap && e.timeStamp - this.tap.time < 500) {
        this.onTap(fromWorld(this.screenToWorld(at(e))), at(e));
      }
      this.tap = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.fitArgs = null;
      this.zoomAt(at(e), Math.exp(-e.deltaY / 400));
      this.draw();
    }, { passive: false });
  }

  zoomAt(point, factor) {
    const before = this.screenToWorld(point);
    this.scale = Math.max(TILE * 2 ** 12, Math.min(TILE * 2 ** 21, this.scale * factor));
    const after = this.screenToWorld(point);
    this.center = [this.center[0] + before[0] - after[0], this.center[1] + before[1] - after[1]];
  }

  tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) {
      t = { img: new Image(), ready: false, failed: false };
      this.tiles.set(key, t);
      t.img.crossOrigin = 'anonymous';
      t.img.onload = () => {
        t.ready = true;
        if (!t.second) this.ignWorks = true;
        this.draw();
      };
      // Une tuile IGN isolée peut manquer : on agrandit alors l'image IGN du niveau au-dessus.
      // Si l'IGN ne donne rien du tout (hors de France), on se rabat sur Esri.
      t.img.onerror = () => setTimeout(() => {
        if (t.second || this.ignWorks) { t.failed = true; this.draw(); return; }
        t.second = true;
        this.usesEsri = true;
        t.img.src = esri(z, x, y);
      }, t.second ? 0 : 800);
      t.img.src = ign(z, x, y);
    }
    return t;
  }

  retryFailed() {
    for (const [key, t] of this.tiles) if (t.failed) this.tiles.delete(key);
    this.draw();
  }

  draw() {
    if (this.queued || this.dead || !this.w) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      if (!this.dead) this.paint();
    });
  }

  paint() {
    const { ctx, dpr, w, h } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#24382b';
    ctx.fillRect(0, 0, w, h);

    const z = Math.max(12, Math.min(MAX_Z, Math.ceil(Math.log2(this.scale / TILE))));
    const n = 2 ** z;
    const corners = [[0, 0], [w, 0], [w, h], [0, h]].map((p) => this.screenToWorld(p));
    const range = (i) => {
      const v = corners.map((c) => c[i] * n);
      return [Math.floor(Math.min(...v)), Math.floor(Math.max(...v))];
    };
    const [x0, x1] = range(0), [y0, y1] = range(1);
    const size = this.scale / n;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(this.rot);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const px = (x / n - this.center[0]) * this.scale;
        const py = (y / n - this.center[1]) * this.scale;
        this.paintTile(z, x, y, px, py, size + 0.6);
      }
    }
    ctx.restore();
    this.onDraw(ctx, this);
  }

  // Si une tuile manque, on affiche en attendant un morceau agrandi de la tuile parente.
  paintTile(z, x, y, px, py, size) {
    for (let up = 0; up <= 3; up++) {
      const f = 2 ** up;
      const tx = Math.floor(x / f), ty = Math.floor(y / f);
      const t = this.tile(z - up, tx, ty);
      if (t.ready) {
        const s = TILE / f;
        this.ctx.drawImage(t.img, (x - tx * f) * s, (y - ty * f) * s, s, s, px, py, size, size);
        return;
      }
      if (!t.failed) {
        // en cours de chargement : on ne montre un parent que s'il est déjà là
        const parent = this.tiles.get(`${z - up - 1}/${Math.floor(tx / 2)}/${Math.floor(ty / 2)}`);
        if (!parent?.ready) return;
      }
    }
  }
}

// Télécharge les images autour des trous pour jouer sans réseau.
export async function saveTiles(lines, onProgress) {
  const urls = new Set();
  for (const z of [16, 17, 18]) {
    const n = 2 ** z;
    for (const line of lines) {
      for (let i = 0; i < line.length; i++) {
        const a = toWorld(line[Math.max(0, i - 1)]), b = toWorld(line[i]);
        for (let k = 0; k <= 10; k++) {
          const x = Math.floor((a[0] + ((b[0] - a[0]) * k) / 10) * n);
          const y = Math.floor((a[1] + ((b[1] - a[1]) * k) / 10) * n);
          for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) urls.add(ign(z, x + dx, y + dy));
        }
      }
    }
  }
  const cache = await caches.open(TILE_CACHE);
  const todo = [...urls];
  const total = todo.length;
  let done = 0, failed = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (todo.length) {
      const url = todo.pop();
      try {
        if (!(await cache.match(url))) await cache.add(url);
      } catch { failed++; }
      onProgress(++done, total);
    }
  }));
  return { total, failed };
}
