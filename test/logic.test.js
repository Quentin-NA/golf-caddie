import test from 'node:test';
import assert from 'node:assert/strict';
import { dist, greenDistances, centroid, toWorld, fromWorld, distToPoly } from '../js/geo.js';
import { rollOf } from '../js/caddie.js';
import { courseNameFrom, parseCourse } from '../js/osm.js';
import { EXTRA, extraCourse, fillCourse } from '../js/extra.js';
import { strokesReceived, points, totals, stats, gir, clubStats } from '../js/score.js';

const M = 1 / 111195; // un mètre en degrés de latitude
const near = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
const square = (lat, lon, m) => {
  const k = m * M, l = k / Math.cos((lat * Math.PI) / 180);
  return [[lat - k, lon - l], [lat - k, lon + l], [lat + k, lon + l], [lat + k, lon - l], [lat - k, lon - l]];
};
const hole = (o) => ({ n: 1, par: 4, hcp: null, strokes: null, putts: null, shots: [], ...o });

test('entrée, centre et fond du green', () => {
  const d = greenDistances({ line: [], green: square(48 + 150 * M, 2, 10) }, [48, 2]);
  near(d.front, 140); near(d.center, 150); near(d.back, 160);
});
test('sur le green, pas de distance à l\'entrée', () => {
  const d = greenDistances({ line: [], green: square(48, 2, 10) }, [48 - 5 * M, 2]);
  assert.equal(d.front, null); near(d.center, 5); near(d.back, 15);
});
test('green placé à la main', () => {
  const d = greenDistances({ line: [], front: [48 + 100 * M, 2], back: [48 + 120 * M, 2] }, [48, 2]);
  near(d.front, 100); near(d.center, 110); near(d.back, 120);
});
test('projection aller-retour et distances', () => {
  const p = fromWorld(toWorld([48.75, 2.07]));
  near(dist(p, [48.75, 2.07]), 0, 0.01);
  near(dist(centroid(square(48, 2, 10)), [48, 2]), 0, 0.1);
  near(distToPoly([48 - 50 * M, 2], square(48, 2, 10)), 40);
});
test('nom du parcours extrait du nom du trou', () => {
  assert.equal(courseNameFrom("L'Albatros - Trou n°12", 12), "L'Albatros");
  assert.equal(courseNameFrom('Trou 12', 12), '');
  assert.equal(courseNameFrom('Les rosiers', 7), '');
  assert.equal(courseNameFrom('Les Pins 1', 1), 'Les Pins');
});
test('deux boucles sans nom sont séparées, un trou inversé est retourné', () => {
  const g = (pts) => pts.map(([lat, lon]) => ({ lat, lon }));
  const els = [];
  for (const lon of [2, 2.02]) {
    for (let i = 0; i < 3; i++) {
      const a = [48 + i * 400 * M, lon], b = [48 + (i * 400 + 350) * M, lon];
      const flip = lon === 2 && i === 1;
      els.push({ tags: { golf: 'hole', ref: String(i + 1) }, geometry: g(flip ? [b, a] : [a, b]) });
      els.push({ tags: { golf: 'green' }, geometry: g(square(b[0], lon, 10)) });
    }
  }
  const { layouts } = parseCourse(els);
  assert.deepEqual(layouts.map((l) => l.holes.map((h) => h.n)), [[1, 2, 3], [1, 2, 3]]);
  for (const l of layouts) {
    assert.equal(new Set(l.holes.map((h) => h.line[0][1])).size, 1);
    assert.ok(l.holes.every((h) => h.green && h.par === 4 && h.parGuess && h.line[0][0] < h.line[1][0]));
  }
});
test('coups reçus', () => {
  const hs = Array.from({ length: 18 }, (_, i) => ({ hcp: i + 1 }));
  assert.equal(strokesReceived(hs, 20)[0], 2);
  assert.equal(strokesReceived(hs, 20)[2], 1);
  assert.deepEqual(strokesReceived(hs, -2).slice(15), [0, -1, -1]);
});
test('stableford et totaux', () => {
  assert.equal(points(hole({ strokes: 5 }), 1), 2);
  assert.equal(points(hole({ strokes: 9 }), 0), 0);
  assert.equal(points(hole({}), 0), null);
  const t = totals({ received: 0, holes: [hole({ strokes: 3, putts: 1 }), hole({ picked: true }), hole({})] });
  assert.deepEqual([t.strokes, t.toPar, t.points, t.played, t.picked], [3, -1, 3, 2, 1]);
});
test('statistiques', () => {
  assert.equal(gir(hole({ strokes: 4, putts: 2 })), true);
  assert.equal(gir(hole({ strokes: 5, putts: 2 })), false);
  const s = stats([{ holes: [hole({ strokes: 5, putts: 2, fw: 'H' }), hole({ strokes: 4, putts: 2, fw: 'L' }), hole({})] }]);
  assert.deepEqual([s.holes, s.toPar18, s.putts18, s.gir, s.fairways], [2, 9, 36, 0.5, 0.5]);
  assert.equal(stats([]).toPar18, null);
});
test('un coup du rough ne compte pas dans le carry du club', () => {
  const h = hole({ shots: [{ club: 'Fer 7', pos: [48, 2], lie: 'deep' }], end: [48.001, 2] });
  assert.deepEqual(clubStats([{ holes: [h] }]), []);
});
test('distance par club', () => {
  const at = (m) => [48 + m * M, 2];
  const h = hole({ shots: [{ club: 'Fer 7', pos: at(0) }, { club: 'Putter', pos: at(140) }], end: at(143) });
  const c = clubStats([{ holes: [h, h, h] }]);
  assert.equal(c.length, 1);
  near(c[0].median * (1 + rollOf('Fer 7')), 140); // 140 m au sol, moins au carry
  assert.ok(c[0].median < 137);
});
test('les golfs tracés à la main sont complets et cohérents', () => {
  assert.equal(extraCourse('relation/1'), null);
  for (const id of Object.keys(EXTRA)) {
    const { layouts, hazards } = extraCourse(id);
    assert.equal(layouts.length, 1);
    const { holes } = layouts[0];
    assert.deepEqual(holes.map((h) => h.n), holes.map((_, i) => i + 1));
    assert.equal(new Set(holes.map((h) => h.hcp)).size, holes.length);
    for (const h of holes) {
      assert.ok(!h.parGuess && h.green, `trou ${h.n}`);
      assert.equal(distToPoly(h.line.at(-1), h.green), 0, `green du ${h.n}`);
    }
    assert.ok(hazards.length);
  }
});
test('un golf enregistré vide est complété, un golf déjà placé est respecté', () => {
  const id = 'relation/19597761';
  const blank = () => ({ n: 1, par: 4, parGuess: true, hcp: null, line: [], green: null });
  assert.equal(fillCourse({ id: 'relation/1', layouts: [] }, []), false);
  const empty = { id, layouts: [], hazards: [] };
  assert.ok(fillCourse(empty, []) && empty.layouts[0].holes.length === 18 && empty.hazards.length);
  const round = { courseId: id, done: false, holes: [{ li: 0, hi: 6, n: 7, par: 4, hcp: null, strokes: 5 }] };
  assert.ok(fillCourse({ id, layouts: [{ holes: [blank()] }] }, [round]));
  assert.deepEqual(round.holes[0], { li: 0, hi: 6, n: 7, par: 3, hcp: 5, strokes: 5 });
  assert.equal(fillCourse({ id, layouts: [{ holes: [{ ...blank(), line: [[48, 1]] }] }] }, []), false);
});
test('demi-coups et coups dosés ne comptent pas dans la distance du coup plein', () => {
  const h = (how) => hole({ shots: [{ club: 'PW', pos: [48, 2], ...how }], end: [48 + 60 * M, 2] });
  const rounds = [{ holes: [h({ half: true }), h({ soft: true }), h({})] }];
  assert.equal(clubStats(rounds)[0].count, 1);
  assert.equal(clubStats(rounds, {}, true)[0].count, 1);
});
