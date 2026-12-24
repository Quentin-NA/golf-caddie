import test from 'node:test';
import assert from 'node:assert/strict';
import { technique, VIDEOS } from '../js/technique.js';
import { LIES, SLOPES, TYPES } from '../js/caddie.js';

const ask = (o) => technique({ type: 'Fer', lie: 'fairway', slope: 'flat', length: 130, full: 130, ...o });
test('le coup est reconnu', () => {
  assert.equal(ask({ type: 'Driver', lie: 'tee' }).name, 'Driver au départ');
  assert.equal(ask({ lie: 'tee' }).name, 'Fer au départ');
  assert.equal(ask({ type: 'Wedge', soft: true, length: 15 }).name, 'Chip roulé');
  assert.equal(ask({ type: 'Wedge', soft: true, length: 15, guarded: true }).name, 'Pitch court');
  assert.equal(ask({ type: 'Wedge', soft: true, splash: true, lie: 'bunker', length: 15 }).name, 'Sortie de bunker');
  assert.equal(ask({ onGreen: true }).name, 'Putt');
  assert.equal(ask({ lie: 'trees' }).name, 'Balle basse sous les arbres');
});
test('le lie, la pente et le vent changent les consignes', () => {
  assert.notEqual(ask({ lie: 'bunker' }).swing, ask({}).swing);
  assert.notEqual(ask({ type: 'Wedge', soft: true, length: 35, full: 80 }).swing, ask({ type: 'Wedge', soft: true, length: 70, full: 80 }).swing);
  assert.equal(ask({ lie: 'rough', slope: 'above', head: 6 }).extras.length, 3);
  assert.equal(ask({}).extras.length, 0);
});
test('toutes les combinaisons donnent un conseil complet', () => {
  for (const type of TYPES.slice(0, 5)) for (const lie of Object.keys(LIES)) for (const slope of Object.keys(SLOPES)) {
    for (const soft of [false, true]) for (const length of [15, 60]) {
      const t = ask({ type, lie, slope, soft, length, onGreen: lie === 'green' });
      for (const k of ['name', 'ball', 'stance', 'swing', 'thought', 'avoid']) assert.ok(t[k], `${type} ${lie} ${k}`);
      assert.ok(t.videos.length && t.videos.every(Boolean), `${type} ${lie} ${slope} vidéo`);
    }
  }
});
test('les vidéos suivent le coup, le lie et la pente', () => {
  assert.deepEqual(ask({}).videos, [VIDEOS.iron]);
  assert.deepEqual(ask({ type: 'Hybride' }).videos, [VIDEOS.hybrid]);
  assert.deepEqual(ask({ lie: 'trees' }).videos, [VIDEOS.trees]);
  assert.deepEqual(ask({ lie: 'deep', slope: 'above' }).videos, [VIDEOS.iron, VIDEOS.rough, VIDEOS.side]);
  assert.deepEqual(ask({ type: 'Wedge', soft: true, splash: true, lie: 'bunker', length: 15 }).videos, [VIDEOS.splash]);
  assert.deepEqual(ask({ onGreen: true, slope: 'up' }).videos, [VIDEOS.putt]);
});
test('un club trop long se dose', () => {
  const t = ask({ type: 'Fer', soft: true, length: 80, full: 145 });
  assert.equal(t.name, 'Fer dosé');
  assert.match(t.swing, /horizontale/);
  assert.equal(ask({ type: 'Fer', soft: true, length: 20, guarded: true }).name, 'Chip roulé');
});
test('demi-coup au système horloge', () => {
  const t = ask({ type: 'Wedge', half: true, length: 60, full: 60, lie: 'rough' });
  assert.match(t.swing, /à 9 h, puis .* à 3 h/);
  assert.match(ask({ type: 'Wedge', half: true, hand: 'left' }).swing, /à 3 h, puis .* à 9 h/);
  assert.deepEqual(t.videos, [VIDEOS.partial, VIDEOS.rough]);
});
