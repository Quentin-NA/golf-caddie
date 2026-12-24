// Récupération des golfs dans OpenStreetMap et conversion vers le format de l'app.
import { EXTRA } from './extra.js';
import { dist, distToPoly, zoneNearLine, lineLength } from './geo.js';

// À augmenter quand l'analyse d'un golf change : les golfs enregistrés sont alors complétés.
export const COURSE_VERSION = 3;

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

// Les serveurs Overpass sont gratuits et parfois saturés : on essaie chacun d'eux deux fois.
async function overpass(query) {
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const url of SERVERS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) continue;
        const json = await res.json();
        if (!json.remark) return json.elements;
      } catch { /* serveur suivant */ }
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error('Le serveur de cartes ne répond pas. Vérifie ta connexion ou réessaie dans une minute.');
}

export async function nearbyCourses([lat, lon], km) {
  // Position arrondie à ~1 km : inutile d'envoyer un point précis pour chercher un golf.
  const near = `${km * 1000},${lat.toFixed(2)},${lon.toFixed(2)}`;
  const els = await overpass(`[out:json][timeout:20];nwr[leisure=golf_course](around:${near});out tags center;`);
  return els
    .map((e) => ({
      id: `${e.type}/${e.id}`,
      name: e.tags?.name || 'Golf sans nom',
      center: [e.center?.lat ?? e.lat, e.center?.lon ?? e.lon],
    }))
    .map((c) => ({ ...c, away: dist([lat, lon], c.center) }))
    .sort((a, b) => a.away - b.away);
}

async function geocode(q) {
  const url = 'https://nominatim.openstreetmap.org/search?' +
    new URLSearchParams({ format: 'jsonv2', limit: 20, q, 'accept-language': 'fr' });
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('La recherche ne répond pas. Réessaie dans une minute.');
  return res.json();
}

// On cherche d'abord un golf portant ce nom. Sinon le texte est sans doute une ville :
// on la localise et on liste les golfs autour.
export async function searchCourses(text) {
  const places = await geocode(text);
  const golfs = places.filter((r) => r.type === 'golf_course');
  if (golfs.length) {
    return golfs.map((r) => ({
      id: `${r.osm_type}/${r.osm_id}`,
      name: r.name || 'Golf sans nom',
      place: r.display_name.split(', ').slice(1, 4).join(', '),
      center: [Number(r.lat), Number(r.lon)],
    }));
  }
  if (!places.length) return [];
  return nearbyCourses([Number(places[0].lat), Number(places[0].lon)], 20);
}

export async function downloadCourse({ id, name, center }) {
  const match = /^(node|way|relation)\/(\d+)$/.exec(id);
  if (!match) throw new Error('Identifiant de golf invalide.');
  const [, type, num] = match;
  const pick = (zone) =>
    `(wr${zone}[golf];wr${zone}[natural~"^(water|wood|scrub)$"];wr${zone}[landuse=forest];);out geom;`;
  let els = [];
  if (type !== 'node') {
    els = await overpass(`[out:json][timeout:20];${type}(${num});map_to_area->.a;${pick('(area.a)')}`);
  }
  if (!els.some((e) => e.tags?.golf === 'hole')) {
    els = await overpass(`[out:json][timeout:20];${pick(`(around:900,${center[0]},${center[1]})`)}`);
  }
  if (!els.some((e) => e.tags?.golf === 'hole')) els = [...els, ...extraElements(id)];
  return { id, name, center, v: COURSE_VERSION, ...parseCourse(els) };
}

// Nos tracés, mis au format d'OpenStreetMap pour suivre le même chemin que les autres golfs.
export function extraElements(id) {
  const extra = EXTRA[id];
  if (!extra) return [];
  const geometry = (pts) => pts.map(([lat, lon]) => ({ lat, lon }));
  const zones = [...extra.water.map((p) => [p, { natural: 'water' }]), ...extra.bunker.map((p) => [p, { golf: 'bunker' }])];
  return [...zones.map(([p, tags]) => ({ tags, geometry: geometry([...p, p[0]]) })), ...extra.holes.flatMap((h) => [
    { tags: { golf: 'hole', ref: `${h.n}`, par: `${h.par}`, handicap: `${h.hcp}`, 'golf:course:name': extra.name }, geometry: geometry(h.line) },
    { tags: { golf: 'green' }, geometry: geometry([...h.green, h.green[0]]) },
  ])];
}

const toPoints = (geometry) => geometry.filter(Boolean).map((g) => [g.lat, g.lon]);
function shape(e) {
  if (e.geometry) return toPoints(e.geometry);
  const outers = (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => toPoints(m.geometry));
  return outers.sort((a, b) => b.length - a.length)[0] ?? [];
}

// Trous dans une surface : une clairière dans un bois, une île sur un lac.
const inners = (e) =>
  (e.members ?? []).filter((m) => m.role === 'inner' && m.geometry).map((m) => thin(toPoints(m.geometry)));

// Allège les contours : un point tous les 4 m suffit pour les zones.
function thin(pts) {
  const out = [];
  for (const p of pts) if (!out.length || dist(out.at(-1), p) > 4) out.push(p.map((v) => Number(v.toFixed(6))));
  return out;
}

function zoneKind(t) {
  if (t.golf === 'bunker' || t.golf === 'fairway') return t.golf;
  if (/water_hazard/.test(t.golf ?? '') || t.natural === 'water') return 'water';
  return /^(wood|scrub)$/.test(t.natural ?? '') || t.landuse === 'forest' ? 'wood' : null;
}

const int = (v) => (/^\s*\d+/.test(v ?? '') ? parseInt(v, 10) : null);

// "L'Albatros - Trou n°12" -> "L'Albatros". Un simple surnom de trou ("Les rosiers") est ignoré.
export function courseNameFrom(name, n) {
  if (!name || !n) return '';
  const re = new RegExp(`^(.*?)(?:^|[\\s\\-–—:,(]+)(?:trou|hole)?\\s*(?:n\\s*[°ºo]\\s*)?#?0*${n}(?!\\d)`, 'i');
  return re.exec(name)?.[1].trim() ?? '';
}

export function guessPar(line) {
  const length = lineLength(line);
  return length < 230 ? 3 : length < 430 ? 4 : 5;
}

export function parseCourse(elements) {
  const greens = [];
  const hazards = [];
  const raw = [];
  for (const e of elements) {
    const t = e.tags ?? {};
    const pts = shape(e);
    if (pts.length < 2) continue;
    if (t.golf === 'hole') raw.push({ t, pts });
    else if (pts.length < 4) continue;
    else if (t.golf === 'green') greens.push(pts);
    else if (zoneKind(t)) {
      const inner = inners(e);
      hazards.push({ kind: zoneKind(t), poly: thin(pts), ...(inner.length && { inner }) });
    }
  }

  const holes = raw.map(({ t, pts }) => {
    const nearest = (p) =>
      greens.map((g) => [distToPoly(p, g), g]).sort((a, b) => a[0] - b[0])[0] ?? [Infinity, null];
    let line = pts;
    let [gap, green] = nearest(line.at(-1));
    // Un trou se trace du départ vers le green ; s'il a été dessiné à l'envers, on le retourne.
    const [startGap, startGreen] = nearest(line[0]);
    if (gap > 25 && startGap === 0) {
      line = [...line].reverse();
      [gap, green] = [startGap, startGreen];
    }
    const n = int(t.ref) ?? int(/\d+/.exec(t.name ?? '')?.[0]);
    const par = int(t.par);
    const parOk = par >= 3 && par <= 6;
    return {
      n,
      par: parOk ? par : guessPar(line),
      parGuess: !parOk,
      hcp: int(t.handicap),
      line,
      green: gap < 40 ? green : null,
      group: t['golf:course:name'] || t['course:name'] || courseNameFrom(t.name, n),
    };
  });

  const groups = Map.groupBy ? Map.groupBy(holes, (h) => h.group) : groupBy(holes);
  const layouts = [];
  for (const [group, list] of groups) {
    const chains = chainHoles(list);
    chains.forEach((chain, i) => {
      const base = group || 'Parcours';
      layouts.push({
        name: chains.length > 1 ? `${base} ${i + 1}` : base,
        holes: chain.map(({ group: _, ...h }) => h),
      });
    });
  }
  layouts.sort((a, b) => b.holes.length - a.holes.length);

  // On ne garde que les zones proches d'un trou.
  const near = hazards.filter((h) => holes.some((o) => zoneNearLine(h.poly, o.line, 60)));
  return { layouts, hazards: near };
}

function groupBy(holes) {
  const map = new Map();
  for (const h of holes) map.set(h.group, [...(map.get(h.group) ?? []), h]);
  return map;
}

// Un site peut avoir plusieurs trous n°1. On reconstitue chaque parcours en reliant
// la fin d'un trou au départ le plus proche portant le numéro suivant.
export function chainHoles(holes) {
  const numbered = holes.filter((h) => h.n);
  const chains = [];
  for (const n of [...new Set(numbered.map((h) => h.n))].sort((a, b) => a - b)) {
    const todo = new Set(numbered.filter((h) => h.n === n));
    const free = new Set(chains);
    const pairs = [];
    for (const c of chains) {
      for (const h of todo) pairs.push({ c, h, d: dist(c.at(-1).line.at(-1), h.line[0]) });
    }
    pairs.sort((a, b) => a.d - b.d);
    for (const { c, h, d } of pairs) {
      if (d > 700 || !free.has(c) || !todo.has(h)) continue;
      c.push(h);
      free.delete(c);
      todo.delete(h);
    }
    for (const h of todo) chains.push([h]);
  }
  const split = chains.flatMap((c) => [c.filter((h) => h.n <= 18), c.filter((h) => h.n > 18)]);
  const unnumbered = holes.filter((h) => !h.n).map((h, i) => ({ ...h, n: i + 1 }));
  return [...split, unnumbered].filter((c) => c.length);
}
