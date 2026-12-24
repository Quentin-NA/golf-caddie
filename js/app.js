import { dist, greenCenter, greenDistances, teeOf, lineLength, distToLine, distToPoly, centroid, zoneNearLine } from './geo.js';
import { nearbyCourses, searchCourses, downloadCourse, COURSE_VERSION } from './osm.js';
import { strokesReceived, points, totals, stats, clubStats, shotLengths } from './score.js';
import { db, save, exportData, importData } from './store.js';
import { HoleMap, saveTiles } from './map.js';
import { LIES, SLOPES, advise, allClubs, bagDistances, canHalf, estimate, loftOf, typeOf, TYPES, flexGap, flexFor, toMph, fromMph } from './caddie.js';
import { fillCourse } from './extra.js';
import { technique } from './technique.js';
import { demoRounds } from './demo.js';
import { addAltitudes, fetchWeather } from './terrain.js';

const $ = (sel, root = document) => root.querySelector(sel);
const screen = $('#screen'), tabs = $('#tabs'), sheet = $('#sheet'), toastEl = $('#toast');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- Outils d'affichage ----------
const inUnit = (m) => (db.settings.unit === 'yd' ? m * 1.09361 : m);
const len = (m) => (m == null ? '–' : Math.round(inUnit(m)));
const signed = (n) => (n === 0 ? 'Par' : n > 0 ? `+${n}` : `−${-n}`);
const dec = (n, d = 1) => (n == null ? '–' : n.toFixed(d).replace('.', ','));
const pct = (n) => (n == null ? '–' : `${Math.round(n * 100)} %`);
const day = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

const ICONS = {
  home: '<path d="M7 21V4l11 4-11 4"/><path d="M4 21h9"/>',
  rounds: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/>',
  stats: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  gear: '<path d="M8 9h8l-1 12H9z"/><path d="M10 9V3M14 9V5M8 14h7"/>',
  settings: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  menu: '<path d="M5 7h14M5 12h14M5 17h14"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5.5 3.5-5.5 3.5z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  frame: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

let toastTimer;
// undo : action facultative du bouton « Annuler ».
function toast(text, undo) {
  toastEl.textContent = text;
  toastEl.classList.toggle('act', !!undo);
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Annuler';
    b.onclick = () => { toastEl.classList.remove('on', 'act'); undo(); };
    toastEl.append(b);
  }
  // En « popover », le message passe au-dessus du panneau ouvert.
  if (toastEl.showPopover) { toastEl.hidePopover(); toastEl.showPopover(); }
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on', 'act'), undo ? 7000 : 3500);
}

function persist() {
  try { save(); } catch { toast('Stockage plein : supprime un golf enregistré dans l\'onglet Jouer.'); }
}

// Notation d'une vraie carte : rond = sous le par, carré = au-dessus.
function mark(h) {
  if (h.picked) return '<span class="mark">✕</span>';
  if (!h.strokes) return '<span class="mark empty">·</span>';
  const d = h.strokes - h.par;
  const cls = d <= -2 ? 'round twice' : d === -1 ? 'round' : d === 1 ? 'square' : d >= 2 ? 'square twice' : '';
  return `<span class="mark ${cls}">${h.strokes}</span>`;
}

// ---------- GPS ----------
const gps = { pos: null, acc: null, time: 0, error: null, watch: null };
function startGps() {
  if (gps.watch != null || !navigator.geolocation) return;
  gps.watch = navigator.geolocation.watchPosition(
    (p) => {
      Object.assign(gps, { pos: [p.coords.latitude, p.coords.longitude], acc: p.coords.accuracy, time: Date.now(), error: null });
      play?.update();
    },
    (e) => {
      gps.error = e.code === 1 ? 'refused' : 'lost';
      play?.update();
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
}
function stopGps() {
  if (gps.watch != null) navigator.geolocation.clearWatch(gps.watch);
  gps.watch = null;
}
const gpsFresh = () => gps.pos && Date.now() - gps.time < 20000;

function locateOnce() {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) return ko(new Error('Ce navigateur ne donne pas accès au GPS.'));
    navigator.geolocation.getCurrentPosition(
      (p) => ok([p.coords.latitude, p.coords.longitude]),
      (e) => ko(new Error(e.code === 1
        ? 'Position refusée. Autorise-la dans Réglages › Confidentialité › Service de localisation.'
        : 'Position introuvable. Réessaie à l\'extérieur.')),
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 15000 },
    );
  });
}

// Empêche l'écran de s'éteindre pendant la partie.
let wake = null;
async function keepAwake() {
  if (!play || document.visibilityState !== 'visible') return;
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* économie d'énergie */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !play) return;
  keepAwake();
  stopGps(); // iOS fige parfois le suivi en arrière-plan : on le relance
  startGps();
});

// ---------- Navigation ----------
const TABS = [['home', 'Jouer'], ['rounds', 'Parties'], ['stats', 'Stats'], ['gear', 'Matériel'], ['settings', 'Réglages']];
const VIEWS = { home, course, rounds, round, stats: statsView, gear, settings, play: playView };
let play = null;
let view = { name: 'home' };

function go(name, params = {}) {
  if (play) { play.close(); play = null; }
  if (sheet.open) sheet.close();
  toastEl.classList.remove('on');
  view = { name, ...params };
  const tab = { course: 'home', round: 'rounds' }[name] ?? name;
  tabs.hidden = name === 'play';
  tabs.innerHTML = TABS.map(([id, label]) =>
    `<button data-act="tab" data-id="${id}" ${id === tab ? 'aria-current="page"' : ''}>${icon(id)}${label}</button>`).join('');
  screen.className = name;
  render();
  window.scrollTo(0, 0);
}
const render = () => VIEWS[view.name](view);

// ---------- Jouer ----------
let search = { list: null, busy: false, error: null, text: '' };

const currentRound = () => db.rounds.find((r) => !r.done);

function home() {
  const cur = currentRound();
  const saved = Object.values(db.courses).sort((a, b) => (b.used ?? 0) - (a.used ?? 0));
  const results = search.busy ? '<p class="note">Recherche en cours…</p>'
    : search.error ? `<p class="note bad">${esc(search.error)}</p>`
    : search.list && !search.list.length ? '<p class="note">Aucun golf trouvé. Essaie un autre nom, ou crée le parcours à la main.</p>'
    : (search.list ?? []).map((c, i) => `
        <button class="row" data-act="pick" data-i="${i}">
          <span><b>${esc(c.name)}</b>${c.place ? `<small>${esc(c.place)}</small>` : ''}</span>
          ${c.away != null ? `<em>${dec(c.away / 1000)} km</em>` : ''}
        </button>`).join('');
  const mine = saved.length ? `<h2>Mes golfs</h2><div class="list">${saved.slice(0, 5).map((c) => `
      <button class="row" data-act="open-course" data-id="${esc(c.id)}">
        <span><b>${esc(c.name)}</b><small>${c.layouts.map((l) => `${esc(l.name)} · ${plural(l.holes.length, 'trou')}`).slice(0, 3).join(', ')}</small></span>
      </button>`).join('')}</div>` : '';
  screen.innerHTML = `
    <h1>Où joues-tu ?</h1>
    ${cur ? `
      <button class="resume" data-act="resume">
        <span><small>Partie en cours</small><b>${esc(cur.courseName)}</b></span>
        <em>Trou ${cur.holes[cur.cur].n}</em>
      </button>` : ''}
    ${db.settings.gearDone ? '' : `
      <button class="setup" data-act="tab" data-id="gear"><b>Prépare ton sac</b>
        <small>Ta vitesse de swing et tes clubs, pour recevoir des conseils à chaque trou.</small></button>`}
${search.list || search.busy ? '' : mine}
    ${saved.length ? '<h2>Trouver un golf</h2>' : ''}
    <form class="search" data-form="search">
      <input name="q" type="search" placeholder="Nom du golf ou ville" value="${esc(search.text)}" enterkeyhint="search" aria-label="Nom du golf ou ville">
      <button class="btn">Chercher</button>
    </form>
    <button class="btn wide main" data-act="nearby">Golfs autour de moi</button>
    <div class="list">${results}</div>
    ${search.list || search.busy ? mine : ''}
    <button class="link" data-act="create">Créer un parcours à la main</button>`;
}

async function runSearch(job) {
  search = { ...search, list: null, busy: true, error: null };
  render();
  try { search.list = await job(); } catch (e) {
    search.error = e.name === 'TimeoutError' || e instanceof TypeError ? 'Pas de réponse. Vérifie ta connexion.' : e.message;
  }
  search.busy = false;
  if (view.name === 'home') render();
}

function blankLayout(count, name = 'Parcours') {
  return {
    name,
    holes: Array.from({ length: count }, (_, i) => ({ n: i + 1, par: 4, parGuess: true, hcp: null, line: [], green: null })),
  };
}

async function pickCourse(c) {
  // Un golf enregistré sans trous a pu être complété depuis : on le recharge.
  if (db.courses[c.id]?.layouts.length) return go('course', { id: c.id });
  toast(`Chargement de ${c.name}…`);
  try {
    const data = await downloadCourse(c);
    db.courses[c.id] = data;
    persist();
    go('course', { id: c.id });
  } catch (e) { toast(e.message); }
}

// ---------- Fiche d'un golf ----------
const layoutPar = (l) => l.holes.reduce((s, h) => s + h.par, 0);

function course({ id, first = 0, second = -1 }) {
  const c = db.courses[id];
  if (!c) return go('home');
  if (!c.layouts.length) {
    screen.innerHTML = `
      <button class="link back" data-act="tab" data-id="home">‹ Retour</button>
      <h1>${esc(c.name)}</h1>
      <p>OpenStreetMap connaît ce golf, mais personne n'y a encore dessiné les trous. Tu peux créer la carte et placer les greens toi-même sur la vue satellite.</p>
      <div class="pair">
        <button class="btn main" data-act="blank" data-n="9">Créer 9 trous</button>
        <button class="btn main" data-act="blank" data-n="18">Créer 18 trous</button>
      </div>
      ${c.id.startsWith('custom/') ? '' : '<button class="btn wide" data-act="retry-course">Vérifier si les trous ont été ajoutés</button>'}
      <button class="link danger" data-act="del-course">Supprimer ce golf</button>`;
    return;
  }
  enrich(c);
  const a = c.layouts[first], b = c.layouts[second];
  const holes = [...a.holes, ...(b?.holes ?? [])];
  const guess = holes.filter((h) => h.parGuess).length;
  const missing = holes.filter((h) => !greenCenter(h)).length;
  const received = Math.round((db.settings.index * holes.length) / 18);
  screen.innerHTML = `
    <button class="link back" data-act="tab" data-id="home">‹ Retour</button>
    <h1>${esc(c.name)}</h1>
    <div class="list" role="radiogroup" aria-label="Parcours">${c.layouts.map((l, i) => `
      <button class="row" role="radio" aria-checked="${i === first}" data-act="layout" data-i="${i}">
        <span><b>${esc(l.name)}</b><small>${plural(l.holes.length, 'trou')} · ${len(l.holes.reduce((s, h) => s + lineLength(h.line), 0))} ${db.settings.unit}</small></span>
        <em>Par ${layoutPar(l)}</em>
      </button>`).join('')}</div>
    <form data-form="start">
      ${c.layouts.length > 1 && a.holes.length <= 9 ? `
        <label class="field"><span>Enchaîner avec</span>
          <select name="second" data-change="second">
            <option value="-1">Rien, ${plural(a.holes.length, 'trou')}</option>
            ${c.layouts.map((l, i) => (l.holes.length <= 9 ? `<option value="${i}" ${i === second ? 'selected' : ''}>${esc(l.name)}</option>` : '')).join('')}
          </select>
        </label>` : ''}
      <label class="field"><span>Coups reçus<small>Calculés avec ton index de ${dec(db.settings.index)} (voir Matériel), à ajuster selon la table du club</small></span>
        <input name="received" type="number" inputmode="numeric" min="-10" max="72" value="${received}" required>
      </label>
      <button class="btn wide main">Commencer la partie</button>
    </form>
    ${guess ? `<p class="note">Le par de ${plural(guess, 'trou')} est estimé d'après la longueur. Corrige-le pendant la partie avec « Modifier ».</p>` : ''}
    ${missing ? `<p class="note">${plural(missing, 'trou')} sans green : place-le sur la carte avec « Modifier ».</p>` : ''}
    <button class="btn wide" data-act="offline">Enregistrer les images pour jouer sans réseau</button>
    <div class="links">
      ${c.id.startsWith('custom/') ? '' : '<button class="link" data-act="reload-course">Recharger depuis OpenStreetMap</button>'}
      <button class="link danger" data-act="del-course">Supprimer ce golf</button>
    </div>`;
}

// Complète un golf enregistré : fairways et bois s'il date d'avant le caddie, puis altitudes.
const enriching = new Set();
async function enrich(c) {
  if (enriching.has(c.id)) return;
  enriching.add(c.id);
  try {
    if (c.v !== COURSE_VERSION && !c.id.startsWith('custom/')) {
      c.hazards = (await downloadCourse(c)).hazards;
      c.v = COURSE_VERSION;
      persist();
      play?.replan();
    }
    if (await addAltitudes(c)) { persist(); play?.replan(); }
  } catch { /* sans réseau, le caddie fait sans ; nouvel essai à la prochaine ouverture */ }
  enriching.delete(c.id);
}

let weather = null;
async function refreshWeather(c) {
  if (weather?.id === c.id && Date.now() - weather.time < 20 * 60000) return;
  try {
    weather = { id: c.id, ...(await fetchWeather(c.center)) };
    play?.replan();
  } catch { /* pas de réseau */ }
}
// Au-delà d'une heure et demie, le vent a changé : on n'en tient plus compte.
const weatherFor = (c) => (weather?.id === c.id && Date.now() - weather.time < 90 * 60000 ? weather : null);

function startRound(c, first, second, received) {
  const cur = currentRound();
  if (cur && !confirm('Une partie est déjà en cours. La terminer et en commencer une nouvelle ?')) return;
  if (cur) finish(cur);
  const picks = [first, second].filter((i) => i >= 0);
  const holes = picks.flatMap((li, loop) => c.layouts[li].holes.map((h, hi) => ({
    li, hi, n: h.n + (loop && h.n <= 9 ? 9 : 0), par: h.par,
    // Deux boucles de 9 : le même handicap de trou peut exister deux fois, l'ordre de jeu départage.
    hcp: h.hcp, strokes: null, putts: null, pen: 0, fw: null, picked: false, shots: [], end: null,
  })));
  c.used = Date.now();
  db.rounds.push({
    id: `r${Date.now()}`, date: Date.now(), courseId: c.id, courseName: c.name,
    layoutName: picks.map((i) => c.layouts[i].name).join(' + '), received, holes, cur: 0, done: false,
  });
  persist();
  go('play');
}

function finish(r) {
  r.done = true;
  if (!r.holes.some((h) => h.strokes || h.picked || h.shots.length)) db.rounds = db.rounds.filter((x) => x !== r);
  persist();
}

// ---------- Partie en cours ----------
function playView() {
  const r = currentRound();
  if (!r) return go('home');
  screen.innerHTML = `
    <canvas id="map" aria-label="Vue satellite du trou"></canvas>
    <header>
      <button data-act="hole" data-d="-1" aria-label="Trou précédent">${icon('prev')}</button>
      <button class="title" data-act="card"><b id="h-n"></b><span id="h-info"></span></button>
      <button data-act="hole" data-d="1" aria-label="Trou suivant">${icon('next')}</button>
      <button data-act="menu" aria-label="Menu de la partie">${icon('menu')}</button>
    </header>
    <div class="dock" id="dock">
      <small class="credit" id="credit"></small>
      <button class="frame" data-act="frame" aria-label="Changer le cadrage : trou entier ou approche">${icon('frame')}</button>
      <div class="flags">
        <div class="flag front"><small><i></i>Entrée</small><b></b></div>
        <div class="flag center"><small><i></i>Centre</small><b></b></div>
        <div class="flag back"><small><i></i>Fond</small><b></b></div>
      </div>
      <p class="status"><span id="advice"></span><span id="origin"></span></p>
      <button class="btn wide" data-act="advance" id="advance" hidden></button>
      <button class="caddie" data-act="caddie" id="caddie"></button>
      <div class="choose">
        <button data-act="choose" id="club"></button>
        <button data-act="lie" id="lie"></button>
      </div>
      <footer>
        <button class="btn" data-act="mark" id="mark"></button>
        <button class="btn main" data-act="score">Score<small id="score-n"></small></button>
      </footer>
    </div>`;
  play = createPlay(r);
  play.showHole();
  startGps();
  keepAwake();
  const c = db.courses[r.courseId];
  if (c) { enrich(c); refreshWeather(c); }
}

function createPlay(r) {
  const c = db.courses[r.courseId];
  const clubs = clubStats(db.rounds, db.settings.gear);
  const bag = bagDistances(db.settings, clubs, clubStats(db.rounds, db.settings.gear, true));
  let advice = null, adviceFor = null;
  let target = null;
  let placing = null; // 'tee' | 'front' | 'back' pendant une modification
  let approach = false;

  const hole = () => r.holes[r.cur];
  const geo = () => c?.layouts[hole().li]?.holes[hole().hi] ?? { line: [], green: null };

  // Si le joueur n'est pas sur le trou affiché (chez lui, ou sur un autre trou), on mesure depuis le départ.
  function origin() {
    const g = geo();
    const pin = greenCenter(g);
    const line = g.line.length > 1 ? g.line : [teeOf(g), pin].filter(Boolean);
    if (gpsFresh() && (!line.length || distToLine(gps.pos, line) < (line.length > 1 ? 120 : 600))) return { pos: gps.pos, live: true };
    return { pos: teeOf(g), live: false };
  }

  // Le calcul est refait au changement de trou ou après 8 m de marche.
  function think() {
    const o = origin();
    // Le lie et le club indiqués valent pour cette balle : on les oublie une fois le joueur reparti.
    const h = hole();
    if (h.ball?.pos && o.live && dist(h.ball.pos, o.pos) > (h.ball.played ? 12 : 30)) delete h.ball;
    const key = `${r.cur}/${o.live}/${h.ball?.lie}/${h.ball?.slope}/${h.ball?.club}/${h.ball?.half}`;
    if (adviceFor && adviceFor.key === key && o.pos && dist(adviceFor.pos, o.pos) < 8) return;
    adviceFor = o.pos && { key, pos: o.pos };
    advice = advise({ hole: geo(), zones: c?.hazards ?? [], bag, from: o.pos, live: o.live,
      index: db.settings.index, weather: c && weatherFor(c), ball: h.ball });
  }

  const map = new HoleMap($('#map'), {
    onTap(pos, xy) {
      if (placing) return place(pos);
      const near = target && Math.hypot(...map.project(target).map((v, i) => v - xy[i])) < 28;
      target = near ? null : pos;
      map.draw();
    },
    onDraw: paint,
  });

  function place(pos) {
    const g = geo();
    if (placing === 'tee') g.line = g.line.length > 1 ? [pos, ...g.line.slice(1)] : [pos];
    else {
      g[placing] = pos;
    }
    toast({ tee: 'Départ placé', front: 'Entrée du green placée', back: 'Fond du green placé' }[placing]);
    placing = null;
    delete g.alt;
    adviceFor = null;
    persist();
    enrich(c);
    api.update();
  }

  function paint(ctx) {
    const g = geo();
    const P = (p) => map.project(p);
    const path = (pts, close) => {
      ctx.beginPath();
      pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...P(p)));
      if (close) ctx.closePath();
    };
    const dot = (p, radius, fill, stroke = '#fff') => {
      ctx.beginPath();
      ctx.arc(...P(p), radius, 0, 7);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    };
    const label = (text, x, y, fill = '#0c2329', ink = '#fff', size = 17) => {
      ctx.font = `700 ${size}px "Avenir Next Condensed", "Arial Narrow", sans-serif`;
      const w = ctx.measureText(text).width + 12;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - size / 2 - 4, w, size + 8, 4);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 1);
    };
    const from = origin().pos;
    const pin = greenCenter(g);

    if (g.line.length > 1) {
      path(g.line);
      ctx.setLineDash([2, 7]);
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (g.green) {
      path(g.green, true);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
    if (db.settings.hazards && from && pin && g.line.length > 1) {
      const reach = dist(from, pin) + 25;
      for (const hz of c.hazards ?? []) {
        if (hz.kind !== 'water' && hz.kind !== 'bunker') continue;
        if (!zoneNearLine(hz.poly, g.line, 45)) continue;
        path(hz.poly, true);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = hz.kind === 'water' ? '#8fd0ff' : '#ffe2a0';
        ctx.stroke();
        const d = distToPoly(from, hz.poly);
        if (d < 30 || d > reach || (hz.kind === 'bunker' && d > 280)) continue;
        const [x, y] = P(hz.kind === 'water' ? hz.poly.reduce((a, b) => (dist(from, a) < dist(from, b) ? a : b)) : centroid(hz.poly));
        label(len(d), x, y, hz.kind === 'water' ? '#cfeaff' : '#ffe9b8', '#0c2329', 13);
      }
    }

    // Coups marqués
    const h = hole();
    const trail = [...h.shots.map((s) => s.pos), ...(h.end ? [h.end] : [])];
    if (trail.length) {
      path(trail);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffd23f';
      ctx.stroke();
      trail.forEach((p) => dot(p, 5, '#ffd23f', '#0c2329'));
    }

    // Plan du caddie : un cercle par point de chute
    if (!target && advice?.plan.length && !placing) {
      path([adviceFor.pos, ...advice.plan.map((s) => s.to)]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(12,35,41,.55)';
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ff9a52';
      ctx.stroke();
      advice.plan.forEach((s) => {
        const [x, y] = P(s.to);
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, 7);
        ctx.stroke();
        if (s.left > 15) label(`${s.half ? '½ ' : ''}${s.club} ${len(s.length)}`, x + (x > map.w - 110 ? -52 : 48), y, '#ff9a52', '#0c2329', 14);
      });
    }

    // Visée : joueur -> cible -> green
    if (target) {
      path([from, target, pin].filter(Boolean));
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      const [tx, ty] = P(target);
      ctx.beginPath();
      ctx.arc(tx, ty, 15, 0, 7);
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx, ty, 2.5, 0, 7);
      ctx.fillStyle = '#fff';
      ctx.fill();
      if (from) label(len(dist(from, target)), tx + 40, ty + 14);
      if (pin) label(len(dist(target, pin)), tx + 40, ty - 14, '#fff', '#0c2329');
    }

    if (teeOf(g)) dot(teeOf(g), 5, '#0c2329');
    for (const [p, color] of [[g.front, '#d3202a'], [g.back, '#1d55c4']]) if (p) dot(p, 5, color);
    if (pin) {
      const [x, y] = P(pin);
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - 1, y - 24, 2, 24);
      ctx.fillStyle = '#d3202a';
      ctx.beginPath();
      ctx.moveTo(x + 1, y - 24);
      ctx.lineTo(x + 15, y - 18.5);
      ctx.lineTo(x + 1, y - 13);
      ctx.fill();
    }
    if (gpsFresh()) dot(gps.pos, 8, '#1c7cf2');
    $('#credit').textContent = `Image ${map.usesEsri ? 'Esri / IGN' : 'IGN'} · Tracés © OpenStreetMap`;
  }

  function frame() {
    const g = geo();
    const o = origin();
    const pin = greenCenter(g);
    const tee = teeOf(g);
    const pad = { top: $('.play header').offsetHeight + 40, bottom: $('#dock').offsetHeight + 34, left: 56, right: 76 };
    const start = approach && o.pos ? o.pos : tee ?? (o.live ? o.pos : null);
    if (start && pin) {
      const pts = approach ? [start, pin] : [...g.line, pin];
      return map.fit(start, pin, [...pts, ...(g.green ?? [])], pad);
    }
    const known = pin ?? tee ?? (o.live ? o.pos : null) ?? lastKnown() ?? c?.center;
    if (known) {
      const d = 0.0015;
      map.fit(known, known, [[known[0] - d, known[1]], [known[0] + d, known[1]]], pad);
    }
  }
  function lastKnown() {
    const holes = c?.layouts[hole().li]?.holes.slice(0, hole().hi) ?? [];
    return holes.map(greenCenter).filter(Boolean).at(-1);
  }

  // Le coup joué d'ici est déjà marqué.
  const marked = () => {
    const last = hole().shots.at(-1);
    return !!last && gpsFresh() && dist(last.pos, gps.pos) < 12;
  };
  // Le joueur est arrivé au départ du trou suivant.
  const atNextTee = () => {
    const next = r.holes[r.cur + 1], tee = teeOf(geo());
    const there = next && teeOf(c?.layouts[next.li]?.holes[next.hi] ?? { line: [] });
    return !!there && gpsFresh() && dist(gps.pos, there) < 25 && !(tee && dist(gps.pos, tee) < 25);
  };

  const api = {
    r, c, bag, hole, geo, origin, marked,
    get advice() { return advice; },
    replan() { adviceFor = null; api.update(); },
    showHole() {
      target = null;
      placing = null;
      approach = false;
      api.update(); // remplit le panneau du bas : sa hauteur sert au cadrage
      frame();
    },
    frame() {
      approach = !approach;
      frame();
    },
    place(what) {
      placing = what;
      target = null;
      toast({ tee: 'Touche le départ sur la carte', front: 'Touche l\'entrée du green', back: 'Touche le fond du green' }[what]);
    },
    redraw: () => map.draw(),
    retry: () => map.retryFailed(),
    close() {
      map.destroy();
      stopGps();
      wake?.release().catch(() => {});
      wake = null;
    },
    update() {
      const h = hole(), g = geo(), o = origin();
      const rec = strokesReceived(r.holes, r.received)[r.cur];
      const size = lineLength(g.line);
      $('#h-n').textContent = `Trou ${h.n}`;
      $('#h-info').textContent = [`Par ${h.par}${g.parGuess ? ' ?' : ''}`, size ? `${len(size)} ${db.settings.unit}` : '',
        h.hcp ? `Hcp ${h.hcp}` : '', rec ? `${rec > 0 ? '+' : '−'}${plural(Math.abs(rec), 'coup')}` : ''].filter(Boolean).join(' · ');
      const d = o.pos ? greenDistances(g, o.pos) : { front: null, center: null, back: null };
      for (const k of ['front', 'center', 'back']) $(`.flag.${k} b`).textContent = len(d[k]);
      $('#origin').textContent = o.live ? `GPS ± ${len(gps.acc)} ${db.settings.unit}`
        : gps.error === 'refused' ? 'GPS refusé, depuis le départ'
        : gpsFresh() ? 'Depuis le départ'
        : gps.time ? 'GPS perdu, depuis le départ' : 'GPS en attente, depuis le départ';
      $('#origin').classList.toggle('off', !o.live);
      think();
      $('#advice').textContent = advice?.plays != null && Math.abs(advice.plays - advice.center) >= 2
        ? `Joue comme ${len(advice.plays)}` : '';
      $('#caddie').innerHTML = caddieLine(advice, bag);
      $('#advance').hidden = !atNextTee();
      if (!$('#advance').hidden) {
        const n = r.holes[r.cur + 1].n;
        $('#advance').textContent = h.strokes || h.picked ? `Passer au trou ${n}` : `Noter le ${h.n}, puis trou ${n}`;
      }
      const shot = advice?.plan[0];
      $('#lie').hidden = !advice;
      $('#club').hidden = !shot;
      if (shot) $('#club').innerHTML = `<small>${advice.chosen ? 'Club, ton choix' : 'Club, caddie'}</small><b>${esc(clubName(shot))}</b>`;
      if (advice) {
        $('#lie').innerHTML = `<small>${h.ball?.lie ? 'Lie' : 'Lie, carte'}</small><b>${LIES[advice.lie].name}</b>`;
      }
      const quick = shot && o.live && !marked();
      $('#mark').innerHTML = quick ? `Marquer ce coup<small>${esc(clubName(shot))}, coup ${h.shots.length + 1}</small>`
        : `${marked() ? 'Coup marqué' : 'Marquer un coup'}<small>${h.shots.length ? `${h.shots.length} sur ce trou` : ''}</small>`;
      const t = totals(r);
      $('#score-n').textContent = h.picked ? 'Ramassé' : h.strokes ? `${h.strokes} sur ce trou` : t.scored ? signed(t.toPar) : '';
      map.draw();
    },
  };
  return api;
}

// Si le GPS se tait, l'affichage doit le dire au lieu de garder une vieille distance.
setInterval(() => play?.update(), 5000);
window.addEventListener('online', () => play?.retry());

// ---------- Panneaux de la partie ----------
const closeButton = `<button class="close" data-act="close" aria-label="Fermer">${icon('close')}</button>`;
let sheetView = null;
function openSheet(fn) {
  sheetView = fn;
  sheet.innerHTML = closeButton + fn();
  if (!sheet.open) sheet.showModal();
}
const refreshSheet = () => { sheet.innerHTML = closeButton + sheetView(); };
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
sheet.addEventListener('close', () => play?.update());

const stepper = (label, key, value, hint = '') => `
  <div class="step"><span>${label}${hint}</span>
    <button data-act="step" data-k="${key}" data-d="-1" aria-label="${label} : moins">−</button>
    <output>${value ?? '–'}</output>
    <button data-act="step" data-k="${key}" data-d="1" aria-label="${label} : plus">+</button>
  </div>`;

const QUICK = [[-2, 'Eagle'], [-1, 'Birdie'], [0, 'Par'], [1, 'Bogey'], [2, 'Double'], [3, 'Triple']];

function scoreSheet() {
  const h = play.hole();
  const rec = strokesReceived(play.r.holes, play.r.received)[play.r.cur];
  const p = points(h, rec);
  const last = play.r.cur === play.r.holes.length - 1;
  return `
    <h2>Trou ${h.n}<small>Par ${h.par}${p == null ? '. Compte les putts et les pénalités.' : `. ${plural(p, 'point')} stableford`}</small></h2>
    <div class="quick" role="group" aria-label="Score">${QUICK.filter(([d]) => h.par + d > 0).slice(0, 6).map(([d, name]) =>
      `<button data-act="strokes" data-v="${h.par + d}" aria-pressed="${h.strokes === h.par + d}"><b>${h.par + d}</b><small>${name}</small></button>`).join('')}</div>
    ${stepper('Autre score', 'strokes', h.picked ? '✕' : h.strokes)}
    <p class="label">Putts</p>
    <div class="seg" role="group" aria-label="Putts">${[0, 1, 2, 3, 4, 5].map((n) =>
      `<button data-act="putts" data-v="${n}" aria-pressed="${h.putts === n}">${n}</button>`).join('')}</div>
    ${stepper('Pénalités', 'pen', h.pen)}
    ${h.par > 3 ? `<p class="label">Mise en jeu</p><div class="seg" role="group" aria-label="Mise en jeu">${[['L', 'À gauche'], ['H', 'Fairway'], ['R', 'À droite']].map(([v, t]) =>
      `<button data-act="fw" data-v="${v}" aria-pressed="${h.fw === v}">${t}</button>`).join('')}</div>` : ''}
    <div class="pair">
      <button class="btn" data-act="picked" aria-pressed="${h.picked}">Balle ramassée</button>
      <button class="btn main" data-act="${last ? 'finish' : 'next'}">${last ? 'Terminer' : 'Trou suivant'}</button>
    </div>`;
}

function shotSheet() {
  const h = play.hole();
  const lengths = shotLengths(h);
  return `
    <h2>Coup ${h.shots.length + 1}<small>Choisis le club, à côté de ta balle. Distances au carry.</small></h2>
    <div class="clubs">${myClubs().map((c) => {
      const s = play.bag.find((x) => x.club === c);
      return `<button data-act="club" data-v="${esc(c)}">${esc(c)}<small>${s ? len(s.dist) : ''}</small></button>`;
    }).join('')}</div>
    ${halfButtons(play.bag, 'club', () => '')}
    ${h.shots.length ? `
      <ol class="shots">${h.shots.map((s, i) => `
        <li><span>${esc(clubName(s))}</span><b>${lengths[i] == null ? '' : `${len(lengths[i])} ${db.settings.unit}`}</b>
        <button class="link danger" data-act="del-shot" data-i="${i}" aria-label="Supprimer le coup ${i + 1}">Supprimer</button></li>`).join('')}</ol>
      <p class="note">Longueurs mesurées au sol, roulement compris.</p>
      <button class="btn wide" data-act="end">Marquer ici l'arrivée du dernier coup</button>` : ''}`;
}

// Demi-coups au système horloge, pour les clubs qui s'y prêtent.
function halfButtons(list, act, attrs) {
  const halves = list.filter((c) => c.half);
  if (!halves.length) return '';
  return `<h3>Demi-coup (${db.settings.hand === 'left' ? '3 h - 9 h' : '9 h - 3 h'})</h3><div class="clubs">${halves.map((c) =>
    `<button data-act="${act}" data-v="${esc(c.club)}" data-half="1" ${attrs(c)}>½ ${esc(c.club)}<small>${len(c.half)}</small></button>`).join('')}</div>`;
}

// Le joueur peut préférer un autre club que celui du caddie.
function chooseSheet() {
  const a = play.advice, s = a.plan[0], u = db.settings.unit;
  const best = shotName(a.chosen ? a.chosen.best : s);
  return `
    <h2>Avec quel club ?<small>Carry en ${u} depuis ce lie, hors vent et dénivelé</small></h2>
    <button class="btn wide" data-act="set-club" data-v="" aria-pressed="${!a.chosen}">Suivre le caddie : ${esc(best)}</button>
    <div class="clubs">${a.clubs.map((c) =>
      `<button data-act="set-club" data-v="${esc(c.club)}" aria-pressed="${!!a.chosen && !s.half && c.club === s.club}" class="${c.hard ? 'hard' : ''}">${esc(c.club)}<small>${len(c.dist)}</small></button>`).join('')}</div>
    ${halfButtons(a.clubs, 'set-club', (c) => `aria-pressed="${!!a.chosen && s.half && c.club === s.club}"`)}
    ${a.clubs.some((c) => c.hard) ? `<p class="note">En pointillés : clubs difficiles à jouer depuis ce lie (${LIES[a.lie].name.toLowerCase()}).</p>` : ''}`;
}

// Comparaison honnête entre le choix du joueur et celui du caddie.
function choiceText({ chosen, lie, plan: [s] }) {
  const { best, hard, extra } = chosen, name = esc(shotName(best));
  if (best.club === s.club && best.half === s.half) return 'C\'est aussi le club du caddie.';
  if (hard) return `${esc(clubName(s))} est difficile à jouer d'ici (${LIES[lie].name.toLowerCase()}) : compte moins de distance et de précision. Le caddie jouerait ${name}.`;
  if (extra < 0.1) return `Bon choix aussi. Le caddie jouerait ${name}, mais l'écart est minime.`;
  const [k, more] = ['water', 'wood', 'bunker'].map((x) => [x, s.risk[x] - best.risk[x]]).sort((x, y) => y[1] - x[1])[0];
  const cost = `environ ${dec(extra)} coup de mieux en moyenne`;
  return more > 0.08
    ? `Le caddie jouerait ${name}, ${cost} : tu amènes ${{ water: "l'eau", wood: 'les arbres', bunker: 'les bunkers' }[k]} en jeu ${Math.round(s.risk[k] * 100)} fois sur 100, contre ${Math.round(best.risk[k] * 100)}.`
    : `Le caddie jouerait ${name}, ${cost}.`;
}

function editSheet() {
  const h = play.hole(), g = play.geo();
  return `
    <h2>Modifier le trou ${h.n}<small>Enregistré pour tes prochaines parties</small></h2>
    ${stepper('Par', 'par', h.par, g.parGuess ? '<small>estimé</small>' : '')}
    ${stepper('Handicap du trou', 'hcp', h.hcp)}
    <div class="stack">
      <button class="btn wide" data-act="place" data-v="tee">Placer le départ</button>
      <button class="btn wide" data-act="place" data-v="front">Placer l'entrée du green</button>
      <button class="btn wide" data-act="place" data-v="back">Placer le fond du green</button>
      ${g.front || g.back ? '<button class="link danger" data-act="reset-green">Retirer mes repères de green</button>' : ''}
    </div>`;
}

// ---------- Caddie ----------
const KIND = { water: 'Eau', wood: 'Arbres', bunker: 'Bunker' };
const SIDE = { left: 'à gauche', right: 'à droite', short: "devant l'entrée", long: 'derrière', axis: 'de chaque côté ou dans l\'axe' };

function aimText(s) {
  const off = Math.round(Math.abs(s.offset));
  return off < 6 ? 'dans l\'axe' : `${len(off)} ${db.settings.unit} à ${s.offset > 0 ? 'droite' : 'gauche'} de l'axe`;
}
const clubName = (s) => (s.half ? `${s.club} demi-coup` : s.club);
const shotName = (s) => (s.soft ? `${s.club} dosé` : clubName(s));

function caddieLine(a, bag) {
  if (!bag.length) return '<b>Caddie</b><span>Renseigne ton matériel pour recevoir des conseils</span>';
  if (!a) return '<b>Caddie</b><span>Place le green avec « Modifier » pour recevoir des conseils</span>';
  if (a.onGreen) return '<b>Sur le green</b><span>Touche pour lire la pente générale</span>';
  const s = a.plan[0];
  const top = a.avoid[0];
  return `<b>${esc(shotName(s))}, ${len(s.length)} ${db.settings.unit} de carry</b>
    <span>Vise ${aimText(s)}${top ? `. ${dangerText(top)}` : ''}</span>`;
}

function dangerText(z) {
  const u = db.settings.unit;
  if (z.side === 'carry') return `${KIND[z.kind]} à survoler, ${len(z.far)} ${u} de carry pour passer`;
  if (z.far - z.near < 8) return `${KIND[z.kind]} ${SIDE[z.side]}, vers ${len(z.near)} ${u}`;
  return `${KIND[z.kind]} ${SIDE[z.side]}, de ${len(z.near)} à ${len(z.far)} ${u}`;
}

// Conseils propres au lie et à la pente sous les pieds.
function lieTips(a) {
  const s = a.plan[0], u = db.settings.unit, tips = [];
  if (!s) return tips;
  const lost = a.normal && !s.soft && !a.splash ? a.normal * (1 - LIES[a.lie].keep * SLOPES[a.stance].keep) : 0;
  if (lost >= 3) tips.push(`Ton ${esc(clubName(s))} fait ${len(a.normal)} ${u} de carry d'habitude. D'ici, enlève environ ${len(lost)} ${u}.`);
  tips.push(...({
    rough: ["L'herbe entre la face et la balle réduit l'effet : elle roulera plus en arrivant."],
    deep: ['Priorité à la sortie : vise la zone la plus large.'],
    bunker: a.splash ? [] : ["Regarde la lèvre : si ce club ne passe pas au-dessus, prends plus de loft et accepte d'être court."],
    trees: ['Si la ligne vers le green est fermée, ressors sur le fairway le plus proche.', 'Je ne vois pas les branches : vérifie ta trajectoire avant de suivre ce plan.'],
  }[a.lie] ?? []));
  const drift = SLOPES[a.stance].drift * (db.settings.hand === 'left' ? -1 : 1);
  if (drift) {
    tips.push(`${SLOPES[a.stance].name} : la balle partira plutôt à ${drift > 0 ? 'droite' : 'gauche'}. Décale ta visée d'environ ${len(Math.max(2, s.length * 0.04))} ${u} à ${drift > 0 ? 'gauche' : 'droite'}.`);
  }
  return tips;
}

function techniqueBlock(a) {
  const s = a.plan[0];
  const t = technique({
    type: s && typeOf(s.club, db.settings.gear), half: s?.half, hand: db.settings.hand, lie: a.lie, slope: a.stance, soft: s?.soft, splash: a.splash,
    length: s?.length, full: a.normal, guarded: a.around.some((x) => x.side === 'short'), head: a.wind?.head, onGreen: a.onGreen,
  });
  const rows = [['Balle', t.ball], ['Placement', t.stance], ['Geste', t.swing], ...t.extras.map((x) => ['En plus', x]),
    ['À éviter', t.avoid]];
  const plain = ['tee', 'fairway', 'green', 'trees'].includes(a.lie) || a.splash;
  const html = `<div class="how"><p><small>${t.name}${plain ? '' : `, ${LIES[a.lie].name.toLowerCase()}`}</small><b>${t.thought}</b></p>
      <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>
    <h3>En vidéo</h3>
    <div class="list">${t.videos.map(([id, title, channel, time]) =>
      `<a class="row video" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">${icon('play')}<span><b>${title}</b><small>${channel}, ${time}</small></span></a>`).join('')}</div>
    <a class="more-videos" href="https://www.youtube.com/results?search_query=${encodeURIComponent(`cours golf français ${t.name}`)}" target="_blank" rel="noopener">Chercher d'autres vidéos sur YouTube</a>`;
  return html.replace(/ ([:;?!])/g, '&nbsp;$1'); // pas de « : » seul en début de ligne
}

const lieSheet = () => {
  const a = play.advice, ball = play.hole().ball;
  const grid = (list, act, now) => Object.entries(list).map(([k, v]) =>
    `<button data-act="${act}" data-v="${k}" aria-pressed="${now === k}">${v.name}</button>`).join('');
  return `<h2>Où est ta balle ?<small>${ball?.lie ? `La carte indiquait : ${LIES[a.seen].name.toLowerCase()}` : "Proposé d'après la carte, corrige si besoin"}</small></h2>
    <div class="clubs three">${grid(LIES, 'set-lie', a.lie)}</div>
    <h3>Sous tes pieds</h3>
    <div class="clubs two">${grid(SLOPES, 'set-slope', a.stance)}</div>
    <button class="btn wide main" data-act="caddie">Voir le conseil</button>`;
};

function greenTips(a) {
  if (a.onGreen) {
    if (a.slope == null) return ['Pente indisponible : lis-la depuis le bas du green.'];
    if (Math.abs(a.slope) < 0.4) return ['Peu de dénivelé entre l\'entrée et le fond. Regarde quand même la pente autour du trou.'];
    return [`Le green ${a.slope > 0 ? 'monte' : 'descend'} d'environ ${dec(Math.abs(a.slope))} m de l'entrée vers le fond : un putt vers ${a.slope > 0 ? "l'entrée" : 'le fond'} ira plus vite.`,
      'Place-toi en contrebas de la balle pour lire la pente.'];
  }
  const tips = [];
  const by = Object.fromEntries(a.around.map((x) => [x.side, x.kind]));
  const u = db.settings.unit;
  if (by.short) tips.push(`${KIND[by.short]} devant l'entrée : prends assez de club pour atteindre le centre.`);
  if (by.long) tips.push(`${KIND[by.long]} derrière : ne dépasse pas le centre du green.`);
  if (by.left && by.right) tips.push('Danger des deux côtés : vise le centre, oublie le drapeau.');
  else if (by.left) tips.push(`${KIND[by.left]} à gauche : si tu rates, rate à droite.`);
  else if (by.right) tips.push(`${KIND[by.right]} à droite : si tu rates, rate à gauche.`);
  if (!a.around.length) tips.push('Aucun bunker ni eau tracé autour du green : vise le centre.');
  if (a.slope != null && Math.abs(a.slope) >= 0.4) {
    tips.push(a.slope > 0
      ? `Le green monte d'environ ${dec(a.slope)} m vers le fond : reste court du drapeau pour putter en montée.`
      : `Le green descend d'environ ${dec(-a.slope)} m vers le fond : fais atterrir la balle à l'entrée${by.short ? ' sans être court' : ''}, elle roulera.`);
  } else if (a.slope != null) tips.push(`Peu de dénivelé entre l'entrée et le fond (moins de ${u === 'yd' ? '0,5 yd' : '40 cm'}).`);
  return tips;
}

function conditions(a) {
  const u = db.settings.unit, out = [];
  if (a.rise != null) {
    out.push(Math.abs(a.rise) < 1 ? 'Le green est à ta hauteur.'
      : `Le green est ${len(Math.abs(a.rise))} ${u} plus ${a.rise > 0 ? 'haut' : 'bas'} que toi.`);
  }
  if (a.wind) {
    const { head, side } = a.wind;
    const force = Math.hypot(head, side) * 3.6;
    const from = [Math.abs(head) * 2 > Math.abs(side) ? (head > 0 ? 'de face' : 'arrière') : '',
      Math.abs(side) * 2 > Math.abs(head) ? `venant de la ${side > 0 ? 'droite' : 'gauche'}` : ''].filter(Boolean).join(' et ');
    out.push(force < 6 ? 'Presque pas de vent.' : `Vent de ${Math.round(force)} km/h, ${from}.`);
  }
  if (a.plays != null) out.push(`Les ${len(a.center)} ${u} jusqu'au centre se jouent comme ${len(a.plays)} ${u}.`);
  return out.length ? out.join(' ') : 'Dénivelé et vent indisponibles pour le moment.';
}

let caddieTab = 'plan';
function caddieSheet() {
  const a = play.advice, h = play.hole(), u = db.settings.unit;
  if (!play.bag.length) {
    return `<h2>Ton caddie</h2><p>Il me faut ta vitesse de swing ou tes distances pour choisir un club.</p>
      <button class="btn wide main" data-act="tab" data-id="gear">Remplir mon matériel</button>`;
  }
  if (!a) return '<h2>Ton caddie</h2><p>Ce trou n\'est pas tracé. Place le départ et le green avec « Modifier ».</p>';
  const rec = strokesReceived(play.r.holes, play.r.received)[play.r.cur];
  const goal = Math.max(2, h.par + rec);
  const tabsFor = a.onGreen ? [['how', 'Geste'], ['ground', 'Green']] : [['plan', 'Plan'], ['how', 'Geste'], ['ground', 'Terrain']];
  const s = a.plan[0];
  const list = (items) => `<ul class="tips">${items.map((t) => `<li>${t}</li>`).join('')}</ul>`;
  let why = '';
  if (a.chosen) why = choiceText(a);
  else if (s && a.versus) {
    const worst = ['water', 'wood', 'bunker'].map((k) => [k, a.versus.risk[k] - s.risk[k]]).sort((x, y) => y[1] - x[1])[0];
    why = worst[1] > 0.08
      ? `Laisse le driver dans le sac : il amène ${{ water: "l'eau", wood: 'les arbres', bunker: 'les bunkers' }[worst[0]]} en jeu environ ${Math.round(a.versus.risk[worst[0]] * 100)} fois sur 100, contre ${Math.round(s.risk[worst[0]] * 100)} avec ${esc(s.club)}.`
      : 'Le driver ne t\'apporte pas d\'avantage ici : la zone de chute est meilleure avec moins de club.';
  } else if (s && s.risk.water > 0.15) why = `Coup risqué : environ ${Math.round(s.risk.water * 100)} balles sur 100 finissent dans l'eau. Joue une zone plus courte si tu ne le sens pas.`;
  return `
    <h2>Trou ${h.n}, le conseil<small>Objectif ${goal} coups, soit 2 points${rec > 0 ? `, avec ${rec > 1 ? `tes ${rec} coups reçus` : 'ton coup reçu'}` : ''}</small></h2>
    <div class="seg" role="tablist">${tabsFor.map(([v, t]) =>
      `<button role="tab" data-act="caddie-tab" data-v="${v}" aria-selected="${caddieTab === v}">${t}</button>`).join('')}</div>
    ${{
      plan: () => `
        <ol class="plan">${a.plan.map((p) => `<li><b>${esc(shotName(p))}</b>
          <span>${len(p.length)} ${u} de carry, ${aimText(p)}${p.left > 15 ? `<small>Il restera ${len(p.left)} ${u}</small>` : '<small>Au green</small>'}</span></li>`).join('')}</ol>
        ${why ? `<p>${why}</p>` : ''}
        <button class="btn wide" data-act="choose">Choisir un autre club</button>
        <h3>À éviter sur ce coup</h3>${a.avoid.length ? list(a.avoid.map(dangerText)) : '<p>Rien de tracé dans ta zone de chute.</p>'}`,
      how: () => `${techniqueBlock(a)}
        ${lieTips(a).length ? `<h3>${LIES[a.lie].name}${a.stance === 'flat' ? '' : ', en pente'}</h3>${list(lieTips(a))}` : ''}`,
      ground: () => `
        <h3>Le green</h3>${list(greenTips(a))}
        ${a.onGreen ? '' : `<h3>Dénivelé et vent</h3><p>${conditions(a)}</p>`}
        <p class="note">Conseils calculés avec tes distances au carry, un roulement estimé et ton index. Les hors-limites et les arbres isolés ne sont pas toujours tracés : garde l'œil sur le terrain.</p>`,
    }[caddieTab]()}`;
}

const menuSheet = () => `
  <h2>Partie en cours<small>${esc(play.r.courseName)}</small></h2>
  <div class="list">
    <button class="row" data-act="card"><span><b>Carte de score</b><small>Tous les trous, et fin de partie</small></span></button>
    <button class="row" data-act="shot"><span><b>Coups marqués</b><small>Voir, supprimer, marquer l'arrivée</small></span><em>${play.hole().shots.length}</em></button>
    <button class="row" data-act="edit"><span><b>Modifier le trou</b><small>Par, départ, entrée et fond du green</small></span></button>
    <button class="row" data-act="hazards"><span><b>Distances des obstacles</b><small>Bunkers et eau sur la carte</small></span><em>${db.settings.hazards ? 'Oui' : 'Non'}</em></button>
    <button class="row" data-act="leave"><span><b>Quitter l'écran</b><small>La partie est gardée, tu pourras la reprendre</small></span></button>
  </div>`;

const cardSheet = () => `
  <h2>${esc(play.r.courseName)}<small>${esc(play.r.layoutName)}</small></h2>
  ${summary(play.r)}${scoreCard(play.r, true)}
  <button class="btn wide" data-act="finish">Terminer la partie</button>`;

function step(key, d) {
  const h = play.hole(), g = play.geo();
  const limit = (v, min, max) => Math.max(min, Math.min(max, v));
  if (key === 'strokes') {
    // Premier appui : on part du par, le score le plus rapide à ajuster.
    h.strokes = h.strokes ? limit(h.strokes + d, 1, 20) : h.par;
    h.picked = false;
    if (h.putts != null) h.putts = Math.min(h.putts, h.strokes - 1);
  } else if (key === 'putts') {
    h.putts = h.putts == null ? 2 : limit(h.putts + d, 0, 10);
    if (h.strokes) h.putts = Math.min(h.putts, h.strokes - 1);
  } else if (key === 'pen') h.pen = limit(h.pen + d, 0, 10);
  else if (key === 'par') {
    h.par = g.par = limit(h.par + d, 3, 6);
    g.parGuess = false;
  } else if (key === 'hcp') h.hcp = g.hcp = limit((h.hcp ?? 0) + d, 1, 18);
}

function markPosition() {
  if (!gpsFresh()) { toast('Pas de position GPS récente. Attends quelques secondes à découvert.'); return null; }
  if (gps.acc > 30) { toast(`GPS trop imprécis (± ${len(gps.acc)} ${db.settings.unit}). Réessaie dans un instant.`); return null; }
  return gps.pos;
}

// ---------- Parties ----------
function summary(r) {
  const t = totals(r);
  return `<div class="sum">
    <div><b>${t.scored ? t.strokes : '–'}</b><small>${t.picked ? `coups, ${plural(t.picked, 'trou')} ramassé${t.picked > 1 ? 's' : ''}` : 'coups'}</small></div>
    <div><b>${t.scored ? signed(t.toPar) : '–'}</b><small>au par</small></div>
    <div><b>${t.points}</b><small>points</small></div>
    <div><b>${t.putts || '–'}</b><small>putts</small></div>
  </div>`;
}

function scoreCard(r, jump) {
  const rec = strokesReceived(r.holes, r.received);
  const half = (from, to, title) => {
    const hs = r.holes.slice(from, to);
    if (!hs.length) return '';
    const sum = (f) => hs.reduce((s, h) => s + (f(h) ?? 0), 0);
    return `<table class="card"><thead><tr><th>${title}</th><th>Par</th><th>Hcp</th><th>Score</th><th>Putts</th><th>Pts</th></tr></thead>
      <tbody>${hs.map((h, k) => {
        const i = from + k;
        return `<tr ${jump ? `data-act="jump" data-i="${i}"` : ''} ${jump && i === r.cur ? 'class="now"' : ''}>
          <th>${jump ? `<button class="link">${h.n}</button>` : h.n}</th><td>${h.par}</td><td>${h.hcp ?? '–'}${rec[i] > 0 ? `<sup>${'•'.repeat(Math.min(rec[i], 4))}</sup>` : ''}</td>
          <td>${mark(h)}</td><td>${h.putts ?? '–'}</td><td>${points(h, rec[i]) ?? '–'}</td></tr>`;
      }).join('')}</tbody>
      <tfoot><tr><th>Total</th><td>${sum((h) => h.par)}</td><td></td><td>${sum((h) => (h.picked ? 0 : h.strokes)) || '–'}</td><td>${sum((h) => h.putts) || '–'}</td><td>${hs.reduce((s, h, k) => s + (points(h, rec[from + k]) ?? 0), 0)}</td></tr></tfoot></table>`;
  };
  return r.holes.length > 9 ? half(0, 9, 'Aller') + half(9, 99, 'Retour') : half(0, 9, 'Trou');
}

const hasDemo = () => db.rounds.some((r) => r.demo);
const demoNote = () => (hasDemo()
  ? '<p class="demo"><span>Ces chiffres contiennent 5 parties simulées.</span><button class="link" data-act="demo-off">Les retirer</button></p>' : '');

const doneRounds = () => db.rounds.filter((r) => r.done).sort((a, b) => b.date - a.date);

function rounds() {
  const list = doneRounds();
  screen.innerHTML = `<h1>Mes parties</h1>${demoNote()}${list.length ? `<div class="list">${list.map((r) => {
    const t = totals(r);
    return `<button class="row" data-act="open-round" data-id="${esc(r.id)}">
      <span><b>${esc(r.courseName)}</b><small>${day(r.date)} · ${plural(t.played, 'trou')} · ${plural(t.points, 'point')}</small></span>
      <em>${t.scored ? signed(t.toPar) : '–'}</em></button>`;
  }).join('')}</div>` : '<p>Tes parties terminées apparaîtront ici, avec leur carte de score.</p><button class="btn main" data-act="tab" data-id="home">Choisir un golf</button>'}`;
}

function round({ id }) {
  const r = db.rounds.find((x) => x.id === id);
  if (!r) return go('rounds');
  screen.innerHTML = `
    <button class="link back" data-act="tab" data-id="rounds">‹ Retour</button>
    <h1>${esc(r.courseName)}</h1>
    <p>${esc(r.layoutName)}, ${day(r.date)}. ${plural(r.received, 'coup')} reçu${r.received > 1 ? 's' : ''}.</p>
    ${summary(r)}${scoreCard(r)}
    <div class="links">
      ${currentRound() || r.demo ? '' : '<button class="link" data-act="reopen">Reprendre cette partie</button>'}
      <button class="link danger" data-act="del-round">Supprimer cette partie</button>
    </div>`;
}

// ---------- Statistiques ----------
function trend(list) {
  const pts = list.map((r) => ({ r, t: totals(r) })).filter(({ t }) => t.scored >= 9)
    .slice(0, 20).reverse().map(({ r, t }) => ({ r, v: (t.toPar / t.scored) * 18 }));
  if (pts.length < 2) return '<p class="note">La courbe apparaît après deux parties d\'au moins 9 trous.</p>';
  const W = 340, H = 150, L = 34, B = 10;
  const lo = Math.floor(Math.min(...pts.map((p) => p.v)) / 5) * 5;
  const hi = Math.max(lo + 5, Math.ceil(Math.max(...pts.map((p) => p.v)) / 5) * 5);
  const x = (i) => L + 8 + (i * (W - L - 20)) / (pts.length - 1);
  const y = (v) => B + ((hi - v) / (hi - lo)) * (H - 2 * B);
  return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="group" aria-label="Score par rapport au par, ramené à 18 trous">
    ${[lo, (lo + hi) / 2, hi].map((v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}">${v > 0 ? '+' : ''}${dec(v, v % 1 ? 1 : 0)}</text>`).join('')}
    <polyline points="${pts.map((p, i) => `${x(i)},${y(p.v)}`).join(' ')}"/>
    ${pts.map((p, i) => `<g data-act="dot" data-text="${esc(`${day(p.r.date)}, ${p.r.courseName} : ${p.v > 0 ? '+' : ''}${dec(p.v)}`)}" tabindex="0" role="button" aria-label="${esc(day(p.r.date))}"><circle class="hit" cx="${x(i)}" cy="${y(p.v)}" r="16"/><circle cx="${x(i)}" cy="${y(p.v)}" r="4.5"/></g>`).join('')}
  </svg><p class="note" id="dot-text">Touche un point pour voir la partie.</p>`;
}

const bars = (rows) => {
  const max = Math.max(...rows.map((r) => r.v), 1);
  return `<div class="bars">${rows.map((r) => `<div><span>${esc(r.label)}${r.sub ? `<small>${r.sub}</small>` : ''}</span><i><u style="width:${(r.v / max) * 100}%"></u></i><b>${r.text}</b></div>`).join('')}</div>`;
};

function statsView() {
  const list = doneRounds();
  const s = stats(list);
  const clubs = [...clubStats(db.rounds, db.settings.gear),
    ...clubStats(db.rounds, db.settings.gear, true).map((c) => ({ ...c, club: `½ ${c.club}` }))];
  if (!s.holes && !clubs.length) {
    screen.innerHTML = '<h1>Mes stats</h1><p>Termine une première partie pour voir tes moyennes. Marque tes coups pendant le jeu pour connaître la distance de chaque club.</p>';
    return;
  }
  const u = db.settings.unit;
  screen.innerHTML = `
    <h1>Mes stats</h1>${demoNote()}
    <div class="sum four">
      <div><b>${s.toPar18 == null ? '–' : `${s.toPar18 > 0 ? '+' : ''}${dec(s.toPar18)}`}</b><small>au par sur 18</small></div>
      <div><b>${dec(s.putts18)}</b><small>putts sur 18</small></div>
      <div><b>${pct(s.fairways)}</b><small>fairways</small></div>
      <div><b>${pct(s.gir)}</b><small>greens en régulation</small></div>
    </div>
    <h2>Score au par, ramené à 18 trous</h2>${trend(list)}
    <h2>Mes résultats par trou</h2>
    ${bars(Object.entries(s.spread).map(([label, v]) => ({ label, v, text: s.holes ? pct(v / s.holes) : '–' })))}
    <h2>Score moyen</h2>
    <div class="sum three">${[3, 4, 5].map((p) => `<div><b>${dec(s.byPar[p])}</b><small>sur les par ${p}</small></div>`).join('')}</div>
    <h2>Carry par club<small>Coups mesurés au sol, moins un roulement estimé</small></h2>
    ${clubs.length ? bars(clubs.map((c) => ({ label: c.club, v: c.median, text: `${len(c.median)} ${u}<small>${len(c.min)} à ${len(c.max)}</small>`, sub: plural(c.count, 'coup') })))
      : '<p class="note">Pendant une partie, appuie sur « Coup » à côté de ta balle avant de jouer.</p>'}`;
}

// ---------- Matériel ----------
const myClubs = () => allClubs(db.settings).filter((c) => db.settings.clubs.includes(c));
const ironsOf = (s) => allClubs(s).filter((c) => typeOf(c, s.gear) === 'Fer');
const BRANDS = ['Callaway', 'Cleveland', 'Cobra', 'Honma', 'Inesis', 'Mizuno', 'Odyssey', 'PING', 'PXG', 'Srixon', 'TaylorMade', 'Titleist', 'Vokey', 'Wilson', 'XXIO'];
const FLEXES = [['L', 'Ladies (L)'], ['A', 'Senior (A)'], ['R', 'Regular (R)'], ['S', 'Stiff (S)'], ['X', 'Extra stiff (X)']];

function gear() {
  const s = db.settings, u = s.unit;
  const bag = bagDistances(s, clubStats(db.rounds, s.gear), clubStats(db.rounds, s.gear, true));
  const speed = (k) => (s.swing[k] ? Math.round(fromMph(s.swing[k], s.swing.unit)) : '');
  const [min, max] = s.swing.unit === 'kmh' ? [60, 225] : [40, 140];
  const field = (k, label) => `<label class="field"><span>${label}</span>
    <input type="number" inputmode="numeric" min="${min}" max="${max}" placeholder="–" value="${speed(k)}" data-change="swing" data-k="${k}"></label>`;
  const d = s.gear.Driver;
  const off = d?.flex && s.clubs.includes('Driver') ? flexGap(d.flex, s.swing) : 0;
  screen.innerHTML = `
    <h1>Mon matériel</h1>${demoNote()}
    <h2>Mon swing<small>Une seule vitesse suffit, je déduis l'autre</small></h2>
    <div class="seg" role="group" aria-label="Unité de vitesse">${[['mph', 'mph'], ['kmh', 'km/h']].map(([v, t]) =>
      `<button data-act="speed-unit" data-v="${v}" aria-pressed="${s.swing.unit === v}">${t}</button>`).join('')}</div>
    <div class="seg" role="group" aria-label="Main">${[['right', 'Droitier'], ['left', 'Gaucher']].map(([v, t]) =>
      `<button data-act="hand" data-v="${v}" aria-pressed="${s.hand === v}">${t}</button>`).join('')}</div>
    ${field('driver', 'Vitesse au driver')}${field('iron', 'Vitesse au fer 7')}
    <label class="field"><span>Mon index</span><input type="number" inputmode="decimal" step="0.1" min="-10" max="54" value="${s.index}" data-change="index"></label>
    ${off ? `<p class="note">Ton shaft de driver (${esc(d.flex)}) est plus ${off > 0 ? 'rigide' : 'souple'} que le repère habituel pour ta vitesse (${flexFor(s.swing)}). Un fitting te dira si ça te coûte de la distance.</p>` : ''}
    <h2>Mes clubs<small>Touche un club pour entrer son modèle, son loft, son shaft et ta distance au carry</small></h2>
    <button class="btn wide" data-act="bag-edit">Ajouter ou retirer un club</button>
    <div class="list">${myClubs().map((c) => {
      const g = s.gear[c] ?? {}, b = bag.find((x) => x.club === c);
      const text = [[g.brand, g.model].filter(Boolean).join(' '), g.loft ? `${dec(g.loft, g.loft % 1 ? 1 : 0)}°` : '', [g.shaft, g.flex].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
      return `<button class="row" data-act="club-edit" data-v="${esc(c)}"><span><b>${esc(c)}</b><small>${esc(text) || 'À compléter'}${b?.half ? `<br>Demi-coup : ${len(b.half)} ${u}` : ''}</small></span>
        ${c === 'Putter' ? '' : `<em>${b ? `${len(b.dist)} ${u}<small>${`carry ${b.source === 'mesuré' && hasDemo() ? 'simulé' : b.source}`}</small>` : '–'}</em>`}</button>`;
    }).join('')}</div>
    <label class="field"><span>Ma balle</span><input class="long" maxlength="60" placeholder="Marque et modèle" value="${esc(s.ball)}" data-change="ball" autocomplete="off"></label>
    ${view.next ? '<button class="btn wide main" data-act="gear-done">Continuer vers le parcours</button>' : ''}
    <p class="note">Tout est enregistré au fur et à mesure. Toutes les distances de club sont au carry : là où la balle tombe, sans le roulement. L'estimation vient de ta vitesse et du loft, pas de la marque. Après trois coups marqués avec un club, sa distance réelle prend le relais, roulement estimé déduit.</p>`;
}

const GROUPS = { Driver: 'Driver', Bois: 'Bois', Hybride: 'Hybrides', Fer: 'Fers', Wedge: 'Wedges', Putter: 'Putter' };
const bagSheet = () => {
  const s = db.settings;
  return `<h2>Mon sac<small>${plural(s.clubs.length, 'club')} choisi${s.clubs.length > 1 ? 's' : ''}, 14 maximum en compétition</small></h2>
    ${TYPES.map((t) => `<h3>${GROUPS[t]}</h3><div class="clubs">${allClubs(s).filter((c) => typeOf(c, s.gear) === t).map((c) =>
      `<button data-act="bag" data-v="${esc(c)}" aria-pressed="${s.clubs.includes(c)}">${esc(c)}</button>`).join('')}</div>`).join('')}
    <h3>Un autre club</h3>
    <form data-form="custom" class="gearform">
      <label>Type<select name="type">${TYPES.filter((t) => t !== 'Putter').map((t) => `<option>${t}</option>`).join('')}</select></label>
      <label>Nom<input name="name" maxlength="20" required placeholder="Par exemple Chipper" autocomplete="off"></label>
      <button class="btn wide">Ajouter ce club</button>
    </form>
    <button class="btn wide main" data-act="close">Terminé</button>`;
};

const SPECS = [['loft', 'Loft (°)', 5, 75], ['length', 'Longueur (pouces)', 28, 50], ['lie', 'Lie (°)', 45, 80],
  ['weight', 'Poids du shaft (g)', 30, 150], ['year', 'Année du modèle', 1950, 2050]];

const clubSheet = (club) => () => {
  const s = db.settings, g = s.gear[club] ?? {};
  const type = typeOf(club, s.gear), putter = type === 'Putter';
  const auto = estimate(club, s.swing, s.gear);
  const loft = loftOf(club, s.gear);
  const text = (k, label, hint = '') =>
    `<label>${label}<input name="${k}" maxlength="80" placeholder="${hint}" value="${esc(g[k])}" autocomplete="off"></label>`;
  const number = ([k, label, min, max]) =>
    `<label>${label}<input name="${k}" type="number" inputmode="decimal" min="${min}" max="${max}" step="any" value="${g[k] ?? ''}"
      placeholder="${k === 'loft' && loft ? `Habituel : ${dec(loft, loft % 1 ? 1 : 0)}` : ''}"></label>`;
  // Proposé d'office seulement tant qu'aucun autre fer n'est rempli, pour ne pas écraser un sac mixte.
  const others = ironsOf(s).some((c) => c !== club && (s.gear[c]?.brand || s.gear[c]?.model));
  return `<h2>${esc(club)}</h2><form data-form="club" data-club="${esc(club)}" class="gearform">
    <label>Marque<input name="brand" list="brands" maxlength="40" value="${esc(g.brand)}" autocomplete="off"></label>
    <datalist id="brands">${BRANDS.map((b) => `<option value="${b}">`).join('')}</datalist>
    ${text('model', 'Modèle')}
    ${number(SPECS[0])}
    ${text('shaft', 'Shaft', 'Marque et modèle')}
    ${putter ? '' : `
      <label>Flex<select name="flex"><option value="">Je ne sais pas</option>${FLEXES.map(([v, t]) => `<option value="${v}" ${g.flex === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Mon carry (${s.unit}), sans le roulement<input name="dist" type="number" inputmode="numeric" min="20" max="400" placeholder="${auto ? `Estimé à ${len(auto)}` : loft ? 'Entre ta vitesse pour une estimation' : 'À remplir, ou donne le loft'}" value="${g.dist ? Math.round(inUnit(g.dist)) : ''}"></label>`}
    ${canHalf(club, s.gear) ? `<label>Mon demi-coup au carry (${s.unit}), bras à ${s.hand === 'left' ? 3 : 9} h<input name="half" type="number" inputmode="numeric" min="10" max="200" placeholder="Estimé à 65 % du coup plein" value="${g.half ? Math.round(inUnit(g.half)) : ''}"></label>` : ''}
    <details class="more"><summary>Plus de détails (longueur, lie, grip...)</summary>
    <div class="two">${SPECS.slice(1).map(number).join('')}</div>
    ${text('grip', 'Grip')}${text('note', 'Notes', 'Swingweight, réglage du hosel...')}</details>
    ${type === 'Fer' ? `<label class="check"><input type="checkbox" name="all" ${others ? '' : 'checked'}>Copier marque, modèle, shaft, flex, poids, année et grip sur tous mes fers</label>` : ''}
    <button class="btn wide main">Enregistrer</button>
    ${s.custom.includes(club) ? `<button type="button" class="link danger" data-act="del-club" data-v="${esc(club)}">Supprimer ce club</button>` : ''}</form>`;
};

// ---------- Réglages ----------
function settings() {
  const s = db.settings;
  screen.innerHTML = `
    <h1>Réglages</h1>
    <div class="field"><span>Distances</span><div class="seg">${[['m', 'Mètres'], ['yd', 'Yards']].map(([v, t]) =>
      `<button data-act="unit" data-v="${v}" aria-pressed="${s.unit === v}">${t}</button>`).join('')}</div></div>
    <h2>Sauvegarde</h2>
    <p>Tes données restent sur ce téléphone. Exporte-les de temps en temps pour ne pas les perdre.</p>
    <div class="pair">
      <button class="btn" data-act="export">Exporter</button>
      <label class="btn">Importer<input type="file" accept="application/json,.json" data-change="import" hidden></label>
    </div>
    <h2>Essayer l'app</h2>
    <p>Ajoute 5 parties simulées où chacun de tes clubs est joué une fois par partie.</p>
    <button class="btn wide" data-act="${hasDemo() ? 'demo-off' : 'demo'}">${hasDemo() ? 'Retirer la simulation' : 'Simuler 5 parties'}</button>
    <p class="note">Quand tu cherches un golf autour de toi, ta position arrondie à 1 km est envoyée à OpenStreetMap. Les images et altitudes viennent de l'IGN (Esri hors de France), la météo d'Open-Meteo.</p>`;
}

async function exportBackup() {
  const name = `golf-caddie-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([exportData()], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------- Actions ----------
function setBall(part) {
  const h = play.hole(), o = play.origin();
  h.ball = { ...h.ball, ...part, pos: o.pos, played: false };
  persist();
  play.replan();
  refreshSheet();
}
// Remet les coups du trou comme avant l'action.
function undoShots(h) {
  const { shots, end, ball } = structuredClone({ shots: h.shots, end: h.end, ball: h.ball });
  return () => {
    Object.assign(h, { shots, end, ball });
    persist();
    play?.replan();
  };
}
// how : { half } ou { soft }, pour ne pas fausser la distance du coup plein.
function markShot(club, how) {
  const pos = markPosition();
  if (!pos) return;
  const h = play.hole(), undo = undoShots(h);
  h.shots.push({ club, pos, ...(how?.half && { half: true }), ...(how?.soft && { soft: true }), ...(h.ball?.lie && { lie: h.ball.lie }) });
  if (h.ball) Object.assign(h.ball, { pos, played: true }); // oublié dès que le joueur repart
  h.end = null;
  persist();
  sheet.close();
  play.update();
  toast(`${clubName(h.shots.at(-1))} marqué`, undo);
}
const changed = () => { persist(); refreshSheet(); play?.update(); };

const ACTIONS = {
  tab: (d) => go(d.id),
  resume: () => go('play'),
  nearby: () => runSearch(async () => {
    const pos = await locateOnce();
    const near = await nearbyCourses(pos, 30);
    return near.length ? near : nearbyCourses(pos, 80);
  }),
  pick: (d) => pickCourse(search.list[d.i]),
  'open-course': (d) => (db.courses[d.id].layouts.length ? go('course', { id: d.id }) : pickCourse(db.courses[d.id])),
  async create() {
    const name = prompt('Nom du golf')?.trim();
    if (!name) return;
    try {
      const center = await locateOnce();
      const id = `custom/${Date.now()}`;
      db.courses[id] = { id, name, center, layouts: [], hazards: [] };
      persist();
      go('course', { id });
    } catch (e) { toast(`${e.message} Il faut être au golf pour centrer la carte.`); }
  },
  blank(d) {
    db.courses[view.id].layouts = [blankLayout(Number(d.n))];
    persist();
    render();
  },
  layout(d) { view.first = Number(d.i); view.second = -1; render(); },
  async offline(d, el) {
    const c = db.courses[view.id];
    const lines = c.layouts.flatMap((l) => l.holes.map((h) => h.line)).filter((l) => l.length > 1);
    if (!lines.length) return toast('Place d\'abord les départs et les greens.');
    el.disabled = true;
    const { total, failed } = await saveTiles(lines, (n, all) => { el.textContent = `Images : ${n} sur ${all}`; });
    el.disabled = false;
    el.textContent = failed ? `${failed} images manquantes sur ${total}. Réessayer` : 'Images enregistrées';
  },
  async 'reload-course'(d, el) {
    const c = db.courses[view.id];
    if (currentRound()?.courseId === c.id) return toast('Termine d\'abord la partie en cours sur ce golf.');
    if (!confirm('Recharger ce golf efface tes corrections de par et de greens. Continuer ?')) return;
    el.disabled = true;
    try {
      const data = await downloadCourse(c);
      db.courses[c.id] = { ...data, used: c.used };
      persist();
      go('course', { id: c.id });
      toast('Golf mis à jour');
    } catch (e) { el.disabled = false; toast(e.message); }
  },
  async 'retry-course'(d, el) {
    el.disabled = true;
    await pickCourse(db.courses[view.id]);
    if (db.courses[view.id]?.layouts.length === 0) toast('Toujours pas de trous pour ce golf.');
  },
  'del-course'() {
    if (currentRound()?.courseId === view.id) return toast('Termine d\'abord la partie en cours sur ce golf.');
    if (!confirm('Supprimer ce golf ? Tes parties jouées sont conservées.')) return;
    delete db.courses[view.id];
    persist();
    go('home');
  },

  hole(d) {
    const n = play.r.holes.length;
    play.r.cur = (play.r.cur + Number(d.d) + n) % n;
    persist();
    play.showHole();
  },
  jump(d) { play.r.cur = Number(d.i); persist(); sheet.close(); play.showHole(); },
  next() { sheet.close(); ACTIONS.hole({ d: 1 }); },
  frame: () => play.frame(),
  hazards() {
    db.settings.hazards = !db.settings.hazards;
    refreshSheet();
    persist();
    play.redraw();
  },
  leave: () => go('home'),
  score: () => openSheet(scoreSheet),
  shot: () => openSheet(shotSheet),
  edit: () => (play.c ? openSheet(editSheet) : toast('Ce golf a été supprimé, sa carte n\'est plus modifiable.')),
  card: () => openSheet(cardSheet),
  caddie() { caddieTab = play.advice?.onGreen ? 'how' : 'plan'; openSheet(caddieSheet); sheet.scrollTop = 0; },
  lie: () => openSheet(lieSheet),
  'set-lie': (d) => setBall({ lie: d.v }),
  'set-slope': (d) => setBall({ slope: d.v }),
  hand(d) { db.settings.hand = d.v; persist(); render(); },
  step(d) { step(d.k, Number(d.d)); changed(); },
  strokes(d) {
    const h = play.hole();
    h.strokes = Number(d.v);
    h.picked = false;
    if (h.putts != null) h.putts = Math.min(h.putts, h.strokes - 1);
    changed();
  },
  putts(d) {
    const h = play.hole(), n = Number(d.v);
    if (h.strokes && n >= h.strokes) return toast(`${plural(n, 'putt')}, c'est trop pour ${plural(h.strokes, 'coup')}.`);
    h.putts = h.putts === n ? null : n;
    changed();
  },
  menu: () => openSheet(menuSheet),
  'caddie-tab'(d) { caddieTab = d.v; refreshSheet(); sheet.scrollTop = 0; },
  fw(d) { const h = play.hole(); h.fw = h.fw === d.v ? null : d.v; changed(); },
  picked() {
    const h = play.hole();
    h.picked = !h.picked;
    if (h.picked) h.strokes = h.putts = null;
    changed();
  },
  club: (d) => markShot(d.v, { half: !!d.half }),
  // Un appui suffit pour le club affiché ; sinon on ouvre la liste.
  mark() {
    const s = play.advice?.plan[0];
    if (s && play.origin().live && !play.marked()) markShot(s.club, s);
    else openSheet(shotSheet);
  },
  choose: () => { openSheet(chooseSheet); sheet.scrollTop = 0; },
  'set-club'(d) { setBall({ club: d.v || undefined, half: !!d.half }); sheet.close(); },
  advance() {
    const h = play.hole();
    if (h.strokes || h.picked) ACTIONS.next();
    else openSheet(scoreSheet);
  },
  end() {
    const pos = markPosition();
    if (!pos) return;
    play.hole().end = pos;
    changed();
  },
  'del-shot'(d) {
    const h = play.hole(), undo = undoShots(h);
    const [gone] = h.shots.splice(Number(d.i), 1);
    if (!h.shots.length) h.end = null;
    persist();
    sheet.close(); // le bouton « Annuler » n'est pas touchable sous un panneau ouvert
    toast(`${clubName(gone)} supprimé`, undo);
  },
  place(d) { sheet.close(); play.place(d.v); },
  'reset-green'() { const g = play.geo(); delete g.front; delete g.back; delete g.alt; play.replan(); enrich(play.c); changed(); },
  finish() {
    const r = play.r;
    const left = r.holes.filter((h) => !h.strokes && !h.picked).length;
    if (left && !confirm(`${plural(left, 'trou')} sans score. Terminer quand même ?`)) return;
    finish(r);
    if (db.rounds.includes(r)) go('round', { id: r.id });
    else go('home');
  },

  'open-round': (d) => go('round', { id: d.id }),
  reopen() { db.rounds.find((r) => r.id === view.id).done = false; persist(); go('play'); },
  'del-round'() {
    if (!confirm('Supprimer définitivement cette partie ?')) return;
    db.rounds = db.rounds.filter((r) => r.id !== view.id);
    persist();
    go('rounds');
  },
  dot: (d) => { $('#dot-text').textContent = d.text; },
  unit(d) { db.settings.unit = d.v; persist(); render(); },
  bag(d, el) {
    const { clubs } = db.settings;
    db.settings.clubs = clubs.includes(d.v) ? clubs.filter((c) => c !== d.v) : [...clubs, d.v];
    persist();
    refreshSheet();
    render();
  },
  'bag-edit': () => openSheet(bagSheet),
  close: () => sheet.close(),
  'del-club'(d) {
    if (!confirm(`Supprimer ${d.v} ? Les coups déjà marqués avec ce club sont conservés.`)) return;
    const s = db.settings;
    s.custom = s.custom.filter((c) => c !== d.v);
    s.clubs = s.clubs.filter((c) => c !== d.v);
    delete s.gear[d.v];
    persist();
    sheet.close();
    render();
  },
  'club-edit': (d) => openSheet(clubSheet(d.v)),
  'speed-unit'(d) { db.settings.swing.unit = d.v; persist(); render(); },
  'gear-done'() {
    db.settings.gearDone = true;
    persist();
    go('course', view.next);
  },
  export: exportBackup,
  demo() {
    db.rounds = [...db.rounds.filter((r) => !r.demo), ...demoRounds(db.settings)];
    persist();
    go('stats');
    toast('5 parties simulées ajoutées');
  },
  'demo-off'() {
    db.rounds = db.rounds.filter((r) => !r.demo);
    persist();
    render();
    toast('Simulation retirée');
  },
};

const CHANGES = {
  second(el) { view.second = Number(el.value); render(); },
  index(el) {
    const v = Number(el.value);
    if (el.value === '' || !el.checkValidity()) return toast('L\'index va de −10 à 54.');
    db.settings.index = v;
    persist();
  },
  ball(el) { db.settings.ball = el.value.trim(); persist(); },
  swing(el) {
    if (!el.checkValidity()) return toast(`Entre une vitesse entre ${el.min} et ${el.max}.`);
    db.settings.swing[el.dataset.k] = el.value ? toMph(Number(el.value), db.settings.swing.unit) : null;
    db.settings.gearDone = true;
    persist();
    // Laisse le champ suivant prendre le focus avant de recalculer la liste.
    setTimeout(() => {
      if (view.name !== 'gear') return;
      const next = document.activeElement?.dataset?.k;
      render();
      if (next) $(`input[data-k="${next}"]`)?.focus();
    });
  },
  async import(el) {
    const file = el.files[0];
    if (!file || !confirm('Importer remplace toutes les données actuelles. Continuer ?')) { el.value = ''; return; }
    try { importData(await file.text()); render(); toast('Sauvegarde importée'); } catch (e) {
      toast(e instanceof SyntaxError ? 'Fichier illisible.' : e.message);
    }
  },
};

const FORMS = {
  search(form) {
    const q = form.q.value.trim();
    if (!q) return;
    search.text = q;
    form.q.blur();
    runSearch(() => searchCourses(q));
  },
  club(form) {
    const s = db.settings, { club } = form.dataset;
    const text = (k) => form[k]?.value.trim() || undefined;
    const num = (k) => (form[k]?.value ? Number(form[k].value) : undefined);
    // Commun à une série de fers ; le loft, la longueur, le lie et la distance restent propres à chaque club.
    const kit = { brand: text('brand'), model: text('model'), shaft: text('shaft'), flex: text('flex'),
      weight: num('weight'), year: num('year'), grip: text('grip') };
    for (const c of form.all?.checked ? ironsOf(s) : [club]) s.gear[c] = { ...s.gear[c], ...kit };
    const metres = (v) => v && (s.unit === 'yd' ? v / 1.09361 : v);
    Object.assign(s.gear[club], { loft: num('loft'), length: num('length'), lie: num('lie'), note: text('note'),
      dist: metres(num('dist')), half: metres(num('half')) });
    s.gearDone = true;
    persist();
    sheet.close();
    render();
    toast(`${club} enregistré`);
  },
  custom(form) {
    const s = db.settings, name = form.name.value.trim();
    if (!name) return;
    if (allClubs(s).some((c) => c.toLowerCase() === name.toLowerCase())) return toast('Ce club existe déjà dans la liste.');
    s.custom.push(name);
    s.clubs.push(name);
    s.gear[name] = { type: form.type.value };
    persist();
    render();
    openSheet(clubSheet(name));
    sheet.scrollTop = 0;
  },
  start(form) {
    if (!db.settings.gearDone) {
      const { id, first, second } = view;
      return go('gear', { next: { id, first, second } });
    }
    startRound(db.courses[view.id], view.first ?? 0, view.second ?? -1, Number(form.received.value));
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) ACTIONS[el.dataset.act](el.dataset, el);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches?.('g[data-act]')) ACTIONS[e.target.dataset.act](e.target.dataset);
});
document.addEventListener('change', (e) => CHANGES[e.target.dataset.change]?.(e.target));
document.addEventListener('submit', (e) => {
  e.preventDefault();
  FORMS[e.target.dataset.form]?.(e.target);
});

navigator.storage?.persist?.();
if (Object.values(db.courses).filter((c) => fillCourse(c, db.rounds)).length) persist();
navigator.serviceWorker?.register('sw.js');
if (new URLSearchParams(location.search).has('simuler')) {
  history.replaceState(null, '', location.pathname);
  ACTIONS.demo();
} else go('home');
