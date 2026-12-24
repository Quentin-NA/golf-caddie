// Le caddie : distance de chaque club, puis choix du coup le moins risqué sur un trou.
import { greenCenter, teeOf, dist, distToLine, zoneNearLine } from './geo.js';

// ---------- Distances du sac ----------
// Loft habituel de chaque club du catalogue. Le joueur peut saisir le sien.
const LOFTS = {
  Driver: 10.5, 'Mini driver': 11.5,
  'Bois 3': 15, 'Bois 4': 16.5, 'Bois 5': 18, 'Bois 7': 21, 'Bois 9': 24,
  'Hybride 2': 17, 'Hybride 3': 19, 'Hybride 4': 22, Hybride: 22, 'Hybride 5': 25, 'Hybride 6': 28,
  'Fer 2': 17, 'Fer 3': 19, 'Fer 4': 21.5, 'Fer 5': 24, 'Fer 6': 27.5, 'Fer 7': 31, 'Fer 8': 35.5, 'Fer 9': 40,
  PW: 45, GW: 50, SW: 56, LW: 60,
  'Wedge 46°': 46, 'Wedge 48°': 48, 'Wedge 50°': 50, 'Wedge 52°': 52, 'Wedge 54°': 54, 'Wedge 56°': 56,
  'Wedge 58°': 58, 'Wedge 60°': 60, 'Wedge 64°': 64,
  Putter: null,
};
export const TYPES = ['Driver', 'Bois', 'Hybride', 'Fer', 'Wedge', 'Putter'];
export const typeOf = (club, gear = {}) =>
  gear[club]?.type ?? (club === 'Mini driver' ? 'Bois' : /^(PW|GW|SW|LW)$/.test(club) ? 'Wedge' : TYPES.find((t) => club.startsWith(t)));
export const loftOf = (club, gear = {}) => gear[club]?.loft ?? LOFTS[club] ?? null;

// Catalogue + clubs ajoutés par le joueur, du plus long au plus court.
export const allClubs = ({ custom, gear }) =>
  [...Object.keys(LOFTS), ...custom].sort((a, b) =>
    TYPES.indexOf(typeOf(a, gear)) - TYPES.indexOf(typeOf(b, gear)) || (loftOf(a, gear) ?? 99) - (loftOf(b, gear) ?? 99));

// Longueur par rapport au fer 7 (ou au driver pour les bois) selon le loft : [loft, rapport].
// D'après les écarts moyens entre clubs de joueurs mesurés au radar.
const IRON_CURVE = [[17, 1.26], [19, 1.23], [21.5, 1.19], [24, 1.14], [27.5, 1.07], [31, 1], [35.5, 0.92], [40, 0.84],
  [45, 0.76], [50, 0.67], [56, 0.57], [60, 0.46], [64, 0.4]];
const WOOD_CURVE = [[11.5, 0.96], [15, 0.9], [18, 0.85], [21, 0.8], [24, 0.75]];
function onCurve(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  const i = curve.findIndex(([loft]) => loft >= x);
  if (i < 0) return curve.at(-1)[1];
  const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}
// Part de roulement ajoutée au carry, sur un sol moyen : un driver roule, un wedge s'arrête.
export function rollOf(club, gear = {}) {
  const type = typeOf(club, gear);
  if (type === 'Driver') return 0.09;
  if (type === 'Bois') return 0.07;
  const loft = loftOf(club, gear) ?? 31;
  return Math.max(0.01, Math.min(0.06, 0.06 - (loft - 20) * 0.0018));
}

const KMH = 1.609344;

// Vitesses de swing en mph. S'il en manque une, on la déduit de l'autre.
export function estimate(club, { driver, iron }, gear = {}) {
  const d = driver ?? (iron ? iron / 0.81 : null);
  const i = iron ?? (driver ? driver * 0.81 : null);
  const type = typeOf(club, gear), loft = loftOf(club, gear);
  if (!d || type === 'Putter') return null;
  if (type === 'Driver') return d * 2.1;
  if (!loft) return null;
  if (type === 'Bois') return d * 2.1 * onCurve(WOOD_CURVE, loft);
  return i * 1.65 * onCurve(IRON_CURVE, loft);
}
export const toMph = (v, unit) => (unit === 'kmh' ? v / KMH : v);
export const fromMph = (v, unit) => (unit === 'kmh' ? v * KMH : v);

// Demi-coup au système horloge (9 h - 3 h) : wedges et petits fers, à partir du fer 8.
// Sans mesure ni saisie, on compte 65 % du coup plein.
const HALF = 0.65;
export const canHalf = (club, gear = {}) =>
  typeOf(club, gear) === 'Wedge' || (typeOf(club, gear) === 'Fer' && loftOf(club, gear) >= 34);

// Toutes les distances de club sont au carry (point de chute, sans le roulement).
// Priorité : coups mesurés (au moins 3), puis distance saisie, puis estimation.
export function bagDistances(settings, measured, halves = []) {
  return settings.clubs
    .filter((c) => c !== 'Putter')
    .map((club) => {
      const type = typeOf(club, settings.gear);
      const roll = rollOf(club, settings.gear), loft = loftOf(club, settings.gear);
      const real = measured.find((m) => m.club === club && m.count >= 3);
      if (real) return { club, type, loft, roll, dist: real.median, source: 'mesuré' };
      const typed = settings.gear[club]?.dist;
      if (typed) return { club, type, loft, roll, dist: typed, source: 'saisi' };
      return { club, type, loft, roll, dist: estimate(club, settings.swing, settings.gear), source: 'estimé' };
    })
    .filter((c) => c.dist)
    .map((c) => {
      if (!canHalf(c.club, settings.gear)) return c;
      const real = halves.find((m) => m.club === c.club && m.count >= 3);
      return { ...c, half: real?.median ?? settings.gear[c.club]?.half ?? c.dist * HALF };
    })
    .sort((a, b) => b.dist - a.dist);
}

const FLEX = ['L', 'A', 'R', 'S', 'X'];
// Repère courant de rigidité selon la vitesse au driver.
export function flexFor({ driver, iron }) {
  const v = driver ?? (iron ? iron / 0.81 : null);
  if (!v) return null;
  return v < 75 ? 'L' : v < 85 ? 'A' : v < 95 ? 'R' : v < 105 ? 'S' : 'X';
}
export function flexGap(flex, swing) {
  const ideal = flexFor(swing);
  return ideal && FLEX.includes(flex) ? FLEX.indexOf(flex) - FLEX.indexOf(ideal) : 0;
}

// ---------- Lie ----------
// Effet de l'endroit où repose la balle : part du carry conservée, dispersion, roulement,
// et lofts jouables (min, max). Ordres de grandeur usuels.
export const LIES = {
  tee: { name: 'Départ', keep: 1, spread: 1, roll: 1 },
  fairway: { name: 'Fairway', keep: 1, spread: 1, roll: 1 },
  rough: { name: 'Rough léger', keep: 0.95, spread: 1.15, roll: 1.3 },
  deep: { name: 'Rough épais', keep: 0.8, spread: 1.4, roll: 1.4, min: 26 },
  bunker: { name: 'Bunker', keep: 0.9, spread: 1.3, roll: 1, min: 23 },
  divot: { name: 'Divot', keep: 0.93, spread: 1.15, roll: 1.2, min: 18 },
  hard: { name: 'Sol dur', keep: 0.95, spread: 1.2, roll: 1.4 },
  trees: { name: 'Sous les arbres', keep: 0.75, spread: 1.3, roll: 1.8, min: 18, max: 41 },
  green: { name: 'Green', keep: 1, spread: 1, roll: 1 },
};
// Pente sous les pieds. drift : sens dans lequel part la balle d'un droitier (1 = droite).
export const SLOPES = {
  flat: { name: 'À plat', keep: 1, drift: 0 },
  up: { name: 'En montée', keep: 0.93, drift: -1 },
  down: { name: 'En descente', keep: 0.97, drift: 1 },
  above: { name: 'Balle plus haute que les pieds', keep: 1, drift: -1 },
  below: { name: 'Balle plus basse que les pieds', keep: 0.96, drift: 1 },
};
// Près du green, une sortie de bunker se joue au wedge, sur quelques dizaines de mètres.
const SPLASH = 45;

// Le sac tel qu'il se comporte depuis ce lie.
function bagFrom(bag, lie, slope, toGreen) {
  const L = LIES[lie], k = L.keep * SLOPES[slope].keep;
  const splash = lie === 'bunker' && toGreen < SPLASH;
  const ok = bag.filter((c) => (lie === 'tee' || c.type !== 'Driver') &&
    (c.loft == null || (c.loft >= (splash ? 50 : L.min ?? 0) && c.loft <= (L.max ?? 90))));
  return (ok.length ? ok : bag.slice(-1)).map((c) => ({
    ...c, dist: splash ? Math.min(c.dist * k, SPLASH) : c.dist * k, roll: c.roll * L.roll,
    spread: L.spread * (slope === 'flat' ? 1 : 1.1),
  }));
}

// ---------- Altitude ----------
export function altAt(hole, p) {
  if (!hole.alt) return null;
  const near = hole.alt.samples.map(([lat, lon, z]) => ({ d: dist(p, [lat, lon]), z })).sort((a, b) => a.d - b.d);
  if (!near.length || near[0].d > 120) return null;
  if (near.length < 2 || near[0].d < 1) return near[0].z;
  const [a, b] = near;
  return (a.z * b.d + b.z * a.d) / (a.d + b.d);
}

// ---------- Stratégie ----------
const PENALTY = { water: 1.35, wood: 0.8, bunker: 0.45, rough: 0.2, fairway: 0 };
const LONG = [-1.6, -0.8, 0, 0.8, 1.6];
const SIDE = [-1.9, -1.2, -0.6, 0, 0.6, 1.2, 1.9];
const GRID = LONG.flatMap((a) => SIDE.map((s) => ({ a, s, w: Math.exp(-(a * a + s * s) / 2) })));
const SUM = GRID.reduce((t, g) => t + g.w, 0);
GRID.forEach((g) => { g.w /= SUM; });

function prepare(poly, toXY) {
  const pts = poly.map(toXY);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { pts, box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] };
}
function within([x, y], { pts, box }) {
  if (x < box[0] || x > box[1] || y < box[2] || y > box[3]) return false;
  let yes = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}
const inZone = (p, z) => within(p, z) && !z.inner.some((r) => within(p, r));
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Contour découpé tous les ~6 m, pour situer un obstacle par rapport au coup.
function outline({ pts }) {
  const out = [];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.ceil(gap(a, b) / 6));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  return out;
}

// Effet de l'air sur la longueur d'un coup joué dans la direction dir (1 = aucun effet).
// Ordres de grandeur usuels : 2 % perdus par m/s de vent de face, 1 % gagné par m/s de vent
// arrière, environ 2 % perdus tous les 10 °C sous 20 °C.
export function airEffect(weather, dir) {
  if (!weather) return 1;
  const a = (weather.from * Math.PI) / 180;
  const head = weather.wind * (dir[0] * Math.sin(a) + dir[1] * Math.cos(a));
  const k = 1 - head * (head > 0 ? 0.02 : 0.01) - (20 - weather.temp) * 0.0018;
  return Math.max(0.7, Math.min(1.2, k));
}

export function advise({ hole, zones, bag, from, live, index, weather, ball }) {
  const pin = greenCenter(hole);
  const tee = teeOf(hole);
  if (!pin || !from || !bag.length) return null;

  // Repère plat en mètres, centré sur le green (x vers l'est, y vers le nord).
  const kx = 111195 * Math.cos((pin[0] * Math.PI) / 180);
  const toXY = (p) => [(p[1] - pin[1]) * kx, (p[0] - pin[0]) * 111195];
  const toGeo = ([x, y]) => [pin[0] + y / 111195, pin[1] + x / kx];
  const C = [0, 0];
  const line = hole.line.length > 1 ? hole.line : [tee ?? from, pin];
  const path = [...line.slice(0, -1).map(toXY), C];
  const pathPts = [];
  for (let i = 1; i < path.length; i++) {
    const n = Math.max(1, Math.ceil(gap(path[i - 1], path[i]) / 5));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      pathPts.push([0, 1].map((j) => path[i - 1][j] + ((path[i][j] - path[i - 1][j]) * k) / n));
    }
  }

  const near = zones
    .filter((z) => distToLine(pin, z.poly) < 60 || zoneNearLine(z.poly, line, 70) || z.kind === 'wood')
    .map((z) => ({ kind: z.kind, ...prepare(z.poly, toXY), inner: (z.inner ?? []).map((r) => prepare(r, toXY)) }))
    // Une forêt qui recouvre tout le trou est un tracé approximatif : on l'ignore.
    .filter((z) => z.kind !== 'wood' || pathPts.filter((p) => inZone(p, z)).length < pathPts.length * 0.3);
  const of = (kind) => near.filter((z) => z.kind === kind);
  const water = of('water'), bunkers = of('bunker'), fairways = of('fairway'), woods = of('wood');
  const green = hole.green && !hole.front && !hole.back ? { ...prepare(hole.green, toXY), inner: [] } : null;
  const onGreen = (p) => (green ? within(p, green) : gap(p, C) < 12);
  // Sans fairway tracé, on suppose une bande de 36 m autour de l'axe du trou.
  const mapped = fairways.some((z) => pathPts.some((p) => inZone(p, z)));
  const lie = (p) => {
    if (water.some((z) => inZone(p, z))) return 'water';
    if (onGreen(p)) return 'green';
    if (bunkers.some((z) => inZone(p, z))) return 'bunker';
    if (mapped ? fairways.some((z) => inZone(p, z)) : pathPts.some((q) => gap(p, q) < 18)) return 'fairway';
    return woods.some((z) => inZone(p, z)) ? 'wood' : 'rough';
  };

  // Nombre de coups moyen pour finir, selon la distance et le niveau du joueur.
  const hcp = Math.max(0, index);
  const toFinish = (p) => {
    const where = lie(p), d = gap(p, C);
    if (where === 'green') return 1.6 + Math.min(d, 25) * 0.03;
    return 2.15 + d * (0.0045 + 0.0001 * hcp) + hcp * 0.012 + PENALTY[where];
  };
  const alt = (p) => altAt(hole, toGeo(p));
  const climb = (a, b) => {
    const za = alt(a), zb = alt(b);
    return za == null || zb == null ? 0 : zb - za;
  };

  function simulate(start, club, length, dir) {
    const wide = club.spread ?? 1;
    const sSide = length * (0.045 + 0.0012 * hcp) * wide, sLong = length * (0.04 + 0.001 * hcp) * wide;
    const risk = { water: 0, wood: 0, bunker: 0 };
    let cost = 1;
    for (const g of GRID) {
      const a = length + g.a * sLong, s = g.s * sSide;
      const spot = (along) => [start[0] + dir[0] * along + dir[1] * s, start[1] + dir[1] * along - dir[0] * s];
      // La balle tombe au carry, puis roule, sauf si un obstacle l'arrête en chemin.
      let p, where;
      for (const part of [0, 0.5, 1]) {
        p = spot(a * (1 + club.roll * part));
        where = lie(p);
        if (where in risk) break;
      }
      if (where in risk) risk[where] += g.w;
      cost += g.w * toFinish(p);
    }
    return { club: club.club, half: !!club.isHalf, type: club.type, length, dir, cost, risk, sSide, sLong, from: start,
      to: [start[0] + dir[0] * length, start[1] + dir[1] * length],
      rest: [start[0] + dir[0] * length * (1 + club.roll), start[1] + dir[1] * length * (1 + club.roll)] };
  }

  function bestShot(start, clubs) {
    const D = gap(start, C);
    let best = null;
    clubs.forEach((club) => {
      const shortest = club === clubs.at(-1);
      // Point du tracé situé à portée du club ; au-delà du green, on vise le green.
      const reach = (len) => pathPts.findLast((p) => Math.abs(gap(p, start) - len) < 5 && gap(p, C) < D) ?? C;
      const aim = reach(club.dist);
      const span = gap(start, aim) || 1;
      const carry = club.dist * airEffect(weather, [(aim[0] - start[0]) / span, (aim[1] - start[1]) / span]);
      let target = reach(carry);
      // Un mètre de montée coûte environ un mètre de distance.
      let length = Math.max(carry * 0.6, carry - climb(start, target));
      const run = 1 + club.roll;
      const soft = shortest && length * run > D;
      if (soft) { length = D / run; target = C; } else target = reach(length * run);
      const base = Math.atan2(target[1] - start[1], target[0] - start[0]);
      for (let deg = -10; deg <= 10; deg += 2) {
        const t = base - (deg * Math.PI) / 180;
        const shot = simulate(start, club, length, [Math.cos(t), Math.sin(t)]);
        const score = shot.cost + Math.abs(deg) * 0.002;
        if (!best || score < best.score) best = { ...shot, score, soft, half: shot.half && !soft, offset: Math.tan((deg * Math.PI) / 180) * length };
      }
    });
    return best;
  }

  const start = toXY(from);
  const rise = alt(start) == null || alt(C) == null ? null : climb(start, C);
  const center = gap(start, C);
  const slope = hole.alt?.front != null && hole.alt?.back != null ? hole.alt.back - hole.alt.front : null;
  const toPin = [-start[0] / (center || 1), -start[1] / (center || 1)];
  const air = airEffect(weather, toPin);
  const wind = weather && {
    head: weather.wind * (toPin[0] * Math.sin((weather.from * Math.PI) / 180) + toPin[1] * Math.cos((weather.from * Math.PI) / 180)),
    // positif : le vent vient de la droite
    side: weather.wind * (toPin[1] * Math.sin((weather.from * Math.PI) / 180) - toPin[0] * Math.cos((weather.from * Math.PI) / 180)),
  };
  const plays = rise == null && !weather ? null : center / air + (rise ?? 0);
  const common = { center, rise, wind, plays, slope };
  // Lie indiqué par le joueur, sinon celui de la carte.
  const seen = !live || (tee && dist(from, tee) < 30) ? 'tee'
    : { green: 'green', bunker: 'bunker', fairway: 'fairway', wood: 'trees' }[lie(start)] ?? 'rough';
  const now = ball?.lie ?? seen, slopeNow = ball?.slope ?? 'flat';
  Object.assign(common, { lie: now, seen, stance: slopeNow });
  if (now === 'green') return { ...common, onGreen: true, plan: [], avoid: [], around: [] };

  const onTee = now === 'tee';
  const usable = bagFrom(bag, now, slopeNow, center);
  const asHalf = (c) => ({ ...c, dist: c.half, isHalf: true });
  // Ajoute les demi-coups quand le green est à leur portée. Le sac reste trié du plus long au plus court.
  const withHalves = (list, from) => {
    const halves = list.filter((c) => c.half).map((c) => ({ ...asHalf(c), dist: c.dist * (c.half / bag.find((b) => b.club === c.club).dist) }));
    return halves.length && gap(from, C) < halves[0].dist * 1.2 ? [...list, ...halves].sort((a, b) => b.dist - a.dist) : list;
  };
  const options = now === 'bunker' || now === 'trees' ? usable : withHalves(usable, start);
  // Club imposé par le joueur. Hors des clubs conseillés pour ce lie, il perd en distance et en précision.
  const hard = (c) => !usable.some((x) => x.club === c.club);
  const fromHere = (c) => {
    const [x] = bagFrom([c], now, slopeNow, center);
    return hard(c) ? { ...x, dist: x.dist * 0.8, spread: x.spread * 1.3 } : x;
  };
  const picked = bag.find((c) => c.club === ball?.club);
  const wanted = picked && ball.half && picked.half ? asHalf(picked) : picked;
  const noDriver = bag.filter((c) => c.type !== 'Driver');
  const plan = [];
  let at = start;
  while (plan.length < 6) {
    const clubs = plan.length === 0 ? (wanted ? [fromHere(wanted)] : options) : withHalves(noDriver.length ? noDriver : bag, at);
    const shot = bestShot(at, clubs);
    plan.push(shot);
    if (onGreen(shot.rest) || gap(shot.rest, C) < 15 || gap(shot.rest, C) >= gap(at, C)) break;
    at = shot.rest;
  }

  const first = plan[0];
  const driver = bag.find((c) => c.type === 'Driver');
  const best = wanted && bestShot(start, options);
  const versus = !wanted && onTee && driver && first.type !== 'Driver' ? bestShot(start, usable.filter((c) => c === usable.find((x) => x.type === 'Driver'))) : null;

  // ---------- Zones à éviter sur ce coup ----------
  const place = (p, shot) => {
    const dx = p[0] - shot.from[0], dy = p[1] - shot.from[1];
    return { a: dx * shot.dir[0] + dy * shot.dir[1], l: dx * shot.dir[1] - dy * shot.dir[0] };
  };
  const found = new Map();
  const add = (kind, side, list) => {
    const key = kind + side;
    const e = found.get(key) ?? { kind, side, near: Infinity, far: 0 };
    list.forEach(({ a }) => { e.near = Math.min(e.near, a); e.far = Math.max(e.far, a); });
    found.set(key, e);
  };
  for (const z of [...water, ...woods, ...bunkers]) {
    const pts = outline(z).map((p) => place(p, first));
    const landing = pts.filter(({ a, l }) =>
      a > first.length - 3 * first.sLong && a < gap(first.rest, first.from) + 2.5 * first.sLong && Math.abs(l) < 2.6 * first.sSide + 4);
    if (landing.length) {
      const left = landing.some(({ l }) => l < -4), right = landing.some(({ l }) => l > 4);
      add(z.kind, left && right ? 'axis' : left || landing[0].l < 0 ? 'left' : 'right', landing);
      continue;
    }
    const under = pts.filter(({ a, l }) => a > 15 && a < first.length && Math.abs(l) < 10);
    if (under.length && z.kind !== 'bunker') add(z.kind, 'carry', under);
  }
  const rank = { water: 0, wood: 1, bunker: 2 };
  const avoid = [...found.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.near - b.near).slice(0, 4);

  // ---------- Autour du green ----------
  const last = plan.at(-1);
  const d = gap(last.from, C) || 1;
  const view = { from: last.from, dir: [-last.from[0] / d, -last.from[1] / d] };
  const edge = green ? outline(green) : [C];
  const around = new Map();
  for (const z of [...water, ...bunkers]) {
    const [p, away] = outline(z)
      .map((q) => [q, Math.min(...edge.map((e) => gap(e, q)))])
      .reduce((m, v) => (v[1] < m[1] ? v : m));
    if (away > (green ? 18 : 30)) continue;
    const { a, l } = place(p, view);
    const side = Math.abs(l) > Math.abs(a - d) ? (l > 0 ? 'right' : 'left') : a > d ? 'long' : 'short';
    if (around.get(side) !== 'water') around.set(side, z.kind);
  }

  return {
    ...common, onTee, avoid,
    splash: now === 'bunker' && center < SPLASH,
    normal: bag.find((c) => c.club === first.club)?.[first.half ? 'half' : 'dist'],
    around: [...around].map(([side, kind]) => ({ side, kind })),
    versus: versus && { risk: versus.risk },
    // Ce que le caddie aurait joué, et ce que le choix du joueur coûte en plus (en coups).
    chosen: wanted && { hard: hard(wanted), best: { club: best.club, half: best.half, soft: best.soft, risk: best.risk }, extra: first.cost - best.cost },
    clubs: bag.map((c) => ({ club: c.club, dist: fromHere(c).dist, hard: hard(c), half: c.half && fromHere(asHalf(c)).dist })),
    plan: plan.map((s) => ({ club: s.club, half: s.half, length: s.length, soft: s.soft, offset: s.offset, risk: s.risk,
      to: toGeo(s.to), left: gap(s.rest, C) })),
  };
}
