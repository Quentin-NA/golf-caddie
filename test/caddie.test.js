import test from 'node:test';
import assert from 'node:assert/strict';
import { rollOf, allClubs, estimate, bagDistances, flexGap, advise, altAt } from '../js/caddie.js';

const K = 111195, KX = K * Math.cos((48 * Math.PI) / 180);
const at = (x, y) => [48 + y / K, 2 + x / KX]; // x mètres à droite, y mètres devant le départ
const box = (x0, x1, y0, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
const clubs = ['Driver', 'Bois 3', 'Hybride', 'Fer 5', 'Fer 6', 'Fer 7', 'Fer 8', 'Fer 9', 'PW', 'SW', 'Putter'];
const bag = bagDistances({ clubs, gear: {}, swing: { driver: 93, iron: 76 } }, []);
const holeOf = (len) => ({ line: [at(0, 0), at(0, len)], green: box(-12, 12, len - 12, len + 12) });
const ask = (hole, zones = [], o = {}) => advise({ hole, zones, bag, from: at(0, 0), live: true, index: 18, ...o });

test('distances estimées, saisies puis mesurées', () => {
  assert.ok(Math.abs(estimate('Driver', { driver: 93, iron: null }) - 195) < 2);
  assert.equal(estimate('Driver', { driver: null, iron: null }), null);
  const s = { clubs: ['Fer 7', 'Putter'], gear: { 'Fer 7': { dist: 140 } }, swing: { driver: 93 } };
  assert.deepEqual(bagDistances(s, []), [{ club: 'Fer 7', type: 'Fer', loft: 31, roll: rollOf('Fer 7'), dist: 140, source: 'saisi' }]);
  assert.equal(bagDistances(s, [{ club: 'Fer 7', count: 3, median: 133 }])[0].source, 'mesuré');
  assert.ok(bag.every((c, i) => !i || bag[i - 1].dist >= c.dist));
});
test('le loft saisi et les clubs ajoutés comptent', () => {
  const swing = { driver: 93, iron: 76 };
  assert.ok(estimate('Fer 7', swing, { 'Fer 7': { loft: 28 } }) > estimate('Fer 7', swing) + 5);
  assert.equal(estimate('Wedge 56°', swing), estimate('SW', swing));
  const gear = { 'Mon 4H': { type: 'Hybride', loft: 21 }, Vieux: { type: 'Fer' } };
  assert.ok(estimate('Mon 4H', swing, gear) > estimate('Fer 5', swing));
  assert.equal(estimate('Vieux', swing, gear), null);
  const all = allClubs({ custom: ['Mon 4H'], gear });
  assert.ok(all.indexOf('Mon 4H') < all.indexOf('Hybride 4') && all.at(-1) === 'Putter');
});
test('flex trop rigide', () => {
  assert.equal(flexGap('X', { driver: 80 }), 3);
  assert.equal(flexGap('R', { driver: 90 }), 0);
});
test('par 4 dégagé : driver, puis arrivée au green', () => {
  const a = ask(holeOf(340));
  assert.equal(a.plan[0].club, 'Driver');
  assert.ok(a.plan.at(-1).left < 15);
});
test('eau à la retombée du driver : un club plus court', () => {
  const a = ask(holeOf(340), [{ kind: 'water', poly: box(-60, 60, 178, 235) }]);
  assert.notEqual(a.plan[0].club, 'Driver');
  assert.ok(a.versus.risk.water > 0.5);
  assert.ok(a.plan[0].risk.water < 0.1);
});
test('eau à droite : on vise à gauche et on la signale à droite', () => {
  const a = ask(holeOf(340), [{ kind: 'water', poly: box(8, 80, 100, 300) }]);
  assert.ok(a.plan[0].offset < 0);
  assert.equal(a.avoid[0].kind, 'water');
  assert.equal(a.avoid[0].side, 'right');
});
test('dénivelé : la montée demande plus de club', () => {
  const flat = ask(holeOf(130));
  const up = holeOf(130);
  up.alt = { samples: [[...at(0, 0), 100], [...at(0, 65), 107], [...at(0, 130), 114]], front: 113, back: 115 };
  const a = ask(up);
  assert.ok(Math.abs(a.plays - 144) < 1 && a.slope === 2);
  assert.ok(bag.find((c) => c.club === a.plan[0].club).dist > bag.find((c) => c.club === flat.plan[0].club).dist);
  assert.equal(altAt(up, at(900, 900)), null);
});
test('bunkers autour du green, petite distance, green, sac vide', () => {
  const h = holeOf(130);
  const a = ask(h, [{ kind: 'bunker', poly: box(16, 26, 120, 140) }]);
  assert.deepEqual(a.around, [{ side: 'right', kind: 'bunker' }]);
  assert.equal(ask(h, [], { from: at(0, 95) }).plan[0].soft, true);
  assert.equal(ask(h, [], { from: at(0, 128) }).onGreen, true);
  assert.equal(ask(h, [], { bag: [] }), null);
});
test('un bois qui recouvre tout le trou est ignoré', () => {
  const a = ask(holeOf(340), [{ kind: 'wood', poly: box(-200, 200, -50, 500) }]);
  assert.equal(a.plan[0].risk.wood, 0);
});
test('vent : de face il faut plus de club, et le côté est juste', () => {
  const calm = { temp: 20, wind: 0, from: 0 };
  const h = holeOf(130); // trou orienté plein nord
  assert.ok(Math.abs(ask(h, [], { weather: calm }).plays - 130) < 0.5);
  const north = ask(h, [], { weather: { ...calm, wind: 5 } });
  assert.ok(north.plays > 143 && north.wind.head > 4.9);
  assert.ok(ask(h, [], { weather: { ...calm, wind: 5, from: 180 } }).plays < 125);
  assert.ok(ask(h, [], { weather: { ...calm, wind: 5, from: 90 } }).wind.side > 4.9);
});
test('carry et roulement : l\'eau se juge au carry, le reste après roulement', () => {
  assert.ok(rollOf('Driver') > rollOf('Fer 5') && rollOf('Fer 5') > rollOf('SW'));
  const one = [{ club: 'X', type: 'Hybride', dist: 150, roll: 0.1, source: 'saisi' }];
  const h = holeOf(400);
  const pond = (y0, y1) => ask(h, [{ kind: 'water', poly: box(-90, 90, y0, y1) }], { bag: one, index: 0 }).plan[0];
  const s = pond(60, 125); // franchie : le carry suffit
  assert.ok(s.risk.water < 0.05 && Math.abs(s.length - 150) < 0.1);
  assert.ok(Math.abs(s.left - (400 - 165)) < 2);
  assert.ok(pond(162, 175).risk.water > 0.5); // au-delà du carry, mais la balle y roule
});
test('lie : la carte le devine, le joueur le corrige, le conseil change', () => {
  const h = holeOf(340), from = at(0, 200);
  const shot = (ball, o = {}) => ask(h, [], { from, ball, ...o });
  assert.equal(shot().lie, 'fairway');
  assert.equal(ask(h).lie, 'tee');
  assert.equal(ask(h, [{ kind: 'bunker', poly: box(-8, 8, 192, 208) }], { from }).lie, 'bunker');
  const deep = shot({ lie: 'deep' });
  const loft = (a) => bag.find((c) => c.club === a.plan[0].club).loft;
  assert.ok(loft(deep) >= 26 && deep.plan[0].length < 140 * 0.85);
  assert.ok(shot({ lie: 'rough' }).plan[0].length <= bag.find((c) => c.club === shot({ lie: 'rough' }).plan[0].club).dist * 0.951);
  assert.notEqual(shot({ lie: 'fairway' }, { from: at(0, 0) }).plan[0].club, 'Driver');
  const splash = shot({ lie: 'bunker' }, { from: at(0, 318) });
  assert.ok(splash.splash && loft(splash) >= 50 && splash.plan[0].length < 25);
  assert.equal(shot({ lie: 'green' }).onGreen, true);
  assert.ok(shot({ lie: 'trees' }).plan.length && shot({ slope: 'up' }).stance === 'up');
});
test('le joueur impose son club : le plan suit et se compare à celui du caddie', () => {
  const h = holeOf(340), pond = [{ kind: 'water', poly: box(-60, 60, 178, 235) }];
  const free = ask(h, pond);
  assert.equal(free.chosen, undefined);
  const mine = ask(h, pond, { ball: { club: 'Driver' } });
  assert.equal(mine.plan[0].club, 'Driver');
  assert.equal(mine.chosen.best.club, free.plan[0].club);
  assert.ok(mine.chosen.extra > 0.3 && !mine.chosen.hard);
  assert.ok(ask(h, pond, { ball: { club: free.plan[0].club } }).chosen.extra < 1e-9);
  const from = at(0, 200);
  const wood = ask(h, [], { from, ball: { lie: 'deep', club: 'Bois 3' } });
  assert.ok(wood.plan[0].club === 'Bois 3' && wood.chosen.hard && wood.plan[0].length < 180 * 0.7);
  assert.ok(wood.clubs.find((c) => c.club === 'Bois 3').hard && !wood.clubs.find((c) => c.club === 'PW').hard);
  const long = ask(h, [], { from: at(0, 260), ball: { club: 'Fer 5' } }).plan[0]; // trop de club : coup dosé
  assert.ok(long.soft && long.length < 80);
  assert.equal(ask(h, [], { ball: { club: 'Club vendu' } }).plan[0].club, ask(h).plan[0].club);
});
test('demi-coup : wedges et petits fers, proposé près du green, jamais mélangé au coup plein', () => {
  const get = (c) => bag.find((x) => x.club === c);
  assert.ok(!get('Fer 7').half && !get('Hybride').half && get('Fer 8').half);
  assert.ok(Math.abs(get('PW').half - get('PW').dist * 0.65) < 1e-9);
  const s = { clubs: ['PW'], gear: { PW: { half: 55 } }, swing: { driver: 93 } };
  assert.equal(bagDistances(s, [])[0].half, 55);
  assert.equal(bagDistances(s, [], [{ club: 'PW', count: 3, median: 58 }])[0].half, 58);
  const h = holeOf(340), from = at(0, 340 - get('PW').half * (1 + get('PW').roll));
  const free = ask(h, [], { from });
  assert.ok(free.plan[0].half && !free.plan[0].soft);
  const mine = ask(h, [], { from, ball: { club: 'PW', half: true } });
  assert.ok(mine.plan[0].club === 'PW' && mine.plan[0].half && Math.abs(mine.plan[0].length - get('PW').half) < 1);
  assert.equal(mine.normal, get('PW').half);
  assert.equal(ask(h, [], { from, ball: { club: 'PW' } }).plan[0].half, false);
  assert.ok(!ask(h).plan[0].half && !ask(h, [], { from, ball: { lie: 'bunker' } }).plan[0].half);
  assert.ok(ask(h, [], { from: at(0, 318) }).plan[0].soft); // trop près, même pour un demi-coup
});
