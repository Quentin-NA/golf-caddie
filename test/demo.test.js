import test from 'node:test';
import assert from 'node:assert/strict';
import { demoRounds } from '../js/demo.js';
import { clubStats, totals } from '../js/score.js';

const settings = { clubs: ['Driver', 'Fer 7', 'PW', 'Putter'], gear: { 'Fer 7': { dist: 140 } }, swing: { driver: null, iron: null }, index: 18 };
test('simulation : 5 coups par club, autour de la distance du joueur', () => {
  const rounds = demoRounds(settings);
  const clubs = clubStats(rounds);
  assert.deepEqual(clubs.map((c) => [c.club, c.count]), [['Driver', 5], ['Fer 7', 5], ['PW', 5]]);
  const seven = clubs[1];
  assert.ok(seven.min <= seven.median && seven.median <= seven.max && seven.min > 80 && seven.max < 180);
  assert.ok(rounds.every((r) => r.demo && r.done && totals(r).played === 18));
});
