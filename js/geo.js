// Géométrie : toutes les positions sont des tableaux [lat, lon], les distances sont en mètres.
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function dist(a, b) {
  const h =
    Math.sin(rad(b[0] - a[0]) / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function lineLength(line) {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += dist(line[i - 1], line[i]);
  return sum;
}

// À l'échelle d'un trou, la Terre est plate : on travaille en mètres autour d'un point d'origine.
const toXY = (o, p) => [rad(p[1] - o[1]) * R * Math.cos(rad(o[0])), rad(p[0] - o[0]) * R];

// Projection Web Mercator (celle des tuiles de carte), ramenée entre 0 et 1.
export function toWorld([lat, lon]) {
  const s = Math.sin(rad(lat));
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}
export function fromWorld([x, y]) {
  return [(Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI, x * 360 - 180];
}

export function centroid(poly) {
  const o = poly[0];
  const pts = poly.map((p) => toXY(o, p));
  let area = 0, x = 0, y = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    x += (x1 + x2) * cross;
    y += (y1 + y2) * cross;
  }
  if (Math.abs(area) < 1e-6) return o;
  const mLat = (y / (3 * area) / R) * (180 / Math.PI);
  const mLon = (x / (3 * area) / (R * Math.cos(rad(o[0])))) * (180 / Math.PI);
  return [o[0] + mLat, o[1] + mLon];
}

export function inside(p, poly) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    if (yi > p[0] !== yj > p[0] && p[1] < ((xj - xi) * (p[0] - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}

function distToSegments(p, pts, closed) {
  const xy = pts.map((q) => toXY(p, q));
  let best = Infinity;
  for (let i = closed ? 0 : 1; i < xy.length; i++) {
    const a = xy[(i || xy.length) - 1];
    const b = xy[i];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy));
  }
  return best;
}
export const distToLine = (p, line) =>
  line.length > 1 ? distToSegments(p, line, false) : dist(p, line[0]);
export const distToPoly = (p, poly) => (inside(p, poly) ? 0 : distToSegments(p, poly, true));

// Vrai si la zone passe à moins de m mètres du trou, y compris quand elle le traverse
// avec des points de contour éloignés (grand plan d'eau en travers).
export function zoneNearLine(poly, line, m) {
  if (poly.some((p) => distToLine(p, line) < m)) return true;
  for (let i = 1; i < line.length; i++) {
    const n = Math.ceil(dist(line[i - 1], line[i]) / 10) || 1;
    for (let k = 0; k <= n; k++) {
      const p = [0, 1].map((j) => line[i - 1][j] + ((line[i][j] - line[i - 1][j]) * k) / n);
      if (inside(p, poly)) return true;
    }
  }
  return false;
}

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export const teeOf = (hole) => hole.line[0] ?? null;

export function greenCenter(hole) {
  if (hole.front && hole.back) return mid(hole.front, hole.back);
  if (hole.front || hole.back) return hole.front || hole.back;
  if (hole.green) return centroid(hole.green);
  return hole.line.length > 1 ? hole.line.at(-1) : null;
}

// Entrée / centre / fond du green, vus depuis la position du joueur.
export function greenDistances(hole, from) {
  const c = greenCenter(hole);
  if (!c) return { front: null, center: null, back: null };
  const center = dist(from, c);
  if (hole.front || hole.back) {
    return {
      front: hole.front ? dist(from, hole.front) : null,
      center,
      back: hole.back ? dist(from, hole.back) : null,
    };
  }
  if (!hole.green || center < 1) return { front: null, center, back: null };

  // On trace une demi-droite joueur -> centre et on regarde où elle coupe le contour du green.
  const [cx, cy] = toXY(from, c);
  const len = Math.hypot(cx, cy);
  const ux = cx / len, uy = cy / len;
  const pts = hole.green.map((p) => toXY(from, p));
  const hits = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const sa = a[0] * uy - a[1] * ux;
    const sb = b[0] * uy - b[1] * ux;
    if (sa > 0 === sb > 0) continue;
    const t = sa / (sa - sb);
    const along = (a[0] + t * (b[0] - a[0])) * ux + (a[1] + t * (b[1] - a[1])) * uy;
    if (along > 0) hits.push(along);
  }
  if (!hits.length) return { front: null, center, back: null };
  return {
    front: inside(from, hole.green) ? null : Math.min(...hits),
    center,
    back: Math.max(...hits),
  };
}
