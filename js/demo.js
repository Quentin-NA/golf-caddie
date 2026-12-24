// Parties simulées, pour voir l'app remplie. Elles portent demo: true et se retirent d'un bouton.
import { bagDistances } from './caddie.js';

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const BASE = [48.75, 2.07];
const north = (m) => [BASE[0] + m / 111195, BASE[1]];

export function demoRounds(settings, count = 5) {
  // Sans vitesse ni distance connue, on suppose 90 mph au driver.
  const { driver, iron } = settings.swing;
  const swing = driver || iron ? settings.swing : { ...settings.swing, driver: 90 };
  const bag = bagDistances({ ...settings, swing }, []);
  const level = Math.max(0, settings.index);
  const now = Date.now();

  return Array.from({ length: count }, (_, k) => {
    const holes = PARS.map((par, i) => ({
      li: 0, hi: i, n: i + 1, par, hcp: ((i * 7) % 18) + 1, pen: 0, picked: false, shots: [], end: null,
      ...score(par, level),
    }));
    // Chaque club est joué une fois par partie ; un coup sur huit environ est mal touché.
    bag.forEach(({ club, dist, roll }, i) => {
      const clean = dist * (1 + gauss() * (0.03 + 0.0006 * level));
      const length = (Math.random() < 0.12 ? clean * 0.8 : clean) * (1 + roll);
      const hole = holes[i % holes.length];
      const from = hole.end ?? north(0);
      hole.shots.push({ club, pos: from });
      hole.end = [from[0] + length / 111195, from[1]];
    });
    const date = now - (count - k) * 7 * 864e5;
    return {
      id: `demo${k}`, demo: true, done: true, date, courseId: null, courseName: `Partie simulée ${k + 1}`,
      layoutName: 'Parcours fictif', received: Math.round(settings.index), holes, cur: 0,
    };
  });
}

function score(par, level) {
  const over = Math.max(-1, Math.round(level / 18 + gauss() * 0.85));
  const strokes = par + over;
  const putts = Math.min(strokes - 1, Math.random() < 0.2 ? 1 : Math.random() < 0.2 ? 3 : 2);
  const r = Math.random(), hit = 0.65 - level * 0.006;
  return { strokes, putts, fw: par === 3 ? null : r < hit ? 'H' : r < (1 + hit) / 2 ? 'L' : 'R' };
}
