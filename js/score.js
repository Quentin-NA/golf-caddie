// Règles de score et statistiques. Une partie contient des trous :
// { n, par, hcp, strokes, putts, pen, fw: 'L'|'H'|'R'|null, picked, shots: [{club, pos}], end }
import { dist } from './geo.js';
import { rollOf } from './caddie.js';

// Répartit les coups reçus : un par trou, du plus difficile (hcp 1) au plus facile.
export function strokesReceived(holes, total) {
  const order = holes
    .map((h, i) => ({ i, hcp: h.hcp ?? 99 }))
    .sort((a, b) => a.hcp - b.hcp || a.i - b.i);
  const base = Math.floor(total / holes.length);
  const extra = total - base * holes.length;
  const out = Array(holes.length).fill(base);
  order.slice(0, extra).forEach(({ i }) => out[i]++);
  return out;
}

export function points(hole, received) {
  if (hole.picked) return 0;
  if (!hole.strokes) return null;
  return Math.max(0, 2 + hole.par - (hole.strokes - received));
}

export function totals(round) {
  const rec = strokesReceived(round.holes, round.received);
  const t = { strokes: 0, toPar: 0, points: 0, putts: 0, scored: 0, played: 0, picked: 0 };
  round.holes.forEach((h, i) => {
    if (h.picked) { t.picked++; t.played++; }
    else if (h.strokes) {
      t.scored++; t.played++;
      t.strokes += h.strokes;
      t.toPar += h.strokes - h.par;
      t.putts += h.putts ?? 0;
    }
    t.points += points(h, rec[i]) ?? 0;
  });
  return t;
}

// Green en régulation : sur le green avec au moins deux putts d'avance pour le par.
export const gir = (h) => (h.strokes && h.putts != null ? h.strokes - h.putts <= h.par - 2 : null);

const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const rate = (list) => avg(list.map(Number));

export function stats(rounds) {
  const holes = rounds.flatMap((r) => r.holes).filter((h) => h.strokes && !h.picked);
  const diff = (h) => h.strokes - h.par;
  const byPar = {};
  for (const par of [3, 4, 5]) byPar[par] = avg(holes.filter((h) => h.par === par).map((h) => h.strokes));
  const putts = avg(holes.filter((h) => h.putts != null).map((h) => h.putts));
  return {
    holes: holes.length,
    toPar18: holes.length ? avg(holes.map(diff)) * 18 : null,
    putts18: putts == null ? null : putts * 18,
    gir: rate(holes.map(gir).filter((v) => v != null)),
    fairways: rate(holes.filter((h) => h.par > 3 && h.fw).map((h) => h.fw === 'H')),
    byPar,
    spread: {
      'Birdie ou mieux': holes.filter((h) => diff(h) < 0).length,
      Par: holes.filter((h) => diff(h) === 0).length,
      Bogey: holes.filter((h) => diff(h) === 1).length,
      'Double ou plus': holes.filter((h) => diff(h) > 1).length,
    },
  };
}

// Longueur au sol d'un coup, roulement compris = distance jusqu'au coup suivant, ou jusqu'à l'arrivée marquée.
export function shotLengths(hole) {
  return hole.shots.map((s, i) => {
    const next = hole.shots[i + 1]?.pos ?? hole.end;
    return next ? dist(s.pos, next) : null;
  });
}

// La médiane plutôt que la moyenne : un coup gratté ne fausse pas la distance du club.
// Le GPS mesure jusqu'à la balle arrêtée : on retire le roulement estimé pour obtenir le carry.
// Un coup dosé ne dit rien du club ; les demi-coups se mesurent à part (half).
export function clubStats(rounds, gear = {}, half = false) {
  const map = {};
  for (const h of rounds.flatMap((r) => r.holes)) {
    shotLengths(h).forEach((d, i) => {
      const { club, lie, soft, half: isHalf = false } = h.shots[i];
      if (soft || isHalf !== half) return;
      // Un coup joué du rough ou d'un bunker ne dit rien de la distance normale du club.
      if (lie && lie !== 'tee' && lie !== 'fairway') return;
      if (d != null && club !== 'Putter') (map[club] ??= []).push(d / (1 + rollOf(club, gear)));
    });
  }
  return Object.entries(map)
    .map(([club, list]) => {
      list.sort((a, b) => a - b);
      const m = list.length >> 1;
      return {
        club,
        count: list.length,
        median: list.length % 2 ? list[m] : (list[m - 1] + list[m]) / 2,
        min: list[0],
        max: list.at(-1),
      };
    })
    .sort((a, b) => b.median - a.median);
}
