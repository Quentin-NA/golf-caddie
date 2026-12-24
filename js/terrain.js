// Altitudes du terrain (IGN, France uniquement), demandées une fois puis gardées avec le golf.
import { greenCenter, dist } from './geo.js';

const URL_ALTI = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';

async function altitudes(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 2000) {
    const part = points.slice(i, i + 2000);
    const res = await fetch(URL_ALTI, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: part.map((p) => p[0].toFixed(6)).join('|'),
        lon: part.map((p) => p[1].toFixed(6)).join('|'),
        resource: 'ign_rge_alti_wld', delimiter: '|', zonly: 'true',
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error('Altitudes indisponibles');
    out.push(...(await res.json()).elevations);
  }
  return out.map((z) => (z > -1000 ? z : null));
}

function greenEnds(hole, pin) {
  if (hole.front && hole.back) return [hole.front, hole.back];
  if (!hole.green || hole.line.length < 2) return null;
  // Points du contour les plus proches et les plus éloignés du point d'où l'on attaque.
  const from = hole.line.at(-2);
  const sorted = [...hole.green].sort((a, b) => dist(from, a) - dist(from, b));
  const inward = (p) => [p[0] + (pin[0] - p[0]) * 0.2, p[1] + (pin[1] - p[1]) * 0.2];
  return [inward(sorted[0]), inward(sorted.at(-1))];
}

// Remplit hole.alt = { samples: [[lat, lon, z]], front, back }, ou null hors de France.
export async function addAltitudes(course) {
  const jobs = [];
  for (const hole of course.layouts.flatMap((l) => l.holes)) {
    const pin = greenCenter(hole);
    if (hole.alt !== undefined || !pin || !hole.line.length) continue;
    const line = hole.line.length > 1 ? hole.line : [hole.line[0], pin];
    const pts = [];
    for (let i = 1; i < line.length; i++) {
      const n = Math.max(1, Math.ceil(dist(line[i - 1], line[i]) / 25));
      for (let k = 0; k < n; k++) {
        pts.push([0, 1].map((j) => line[i - 1][j] + ((line[i][j] - line[i - 1][j]) * k) / n));
      }
    }
    pts.push(pin);
    jobs.push({ hole, pts, ends: greenEnds(hole, pin) });
  }
  if (!jobs.length) return false;
  const z = await altitudes(jobs.flatMap((j) => [...j.pts, ...(j.ends ?? [])]));
  const round = (v, n) => Number(v.toFixed(n));
  let at = 0;
  for (const { hole, pts, ends } of jobs) {
    const samples = pts.map((p) => [round(p[0], 6), round(p[1], 6), z[at++]]).filter((s) => s[2] != null);
    const [front, back] = ends ? [z[at++], z[at++]] : [null, null];
    hole.alt = samples.length ? { samples, front, back } : null;
  }
  return true;
}

// Vent et température du moment. Position arrondie à ~1 km.
export async function fetchWeather([lat, lon]) {
  const res = await fetch('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
    latitude: lat.toFixed(2), longitude: lon.toFixed(2),
    current: 'temperature_2m,wind_speed_10m,wind_direction_10m', wind_speed_unit: 'ms',
  }), { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('Météo indisponible');
  const { current: c } = await res.json();
  return { temp: c.temperature_2m, wind: c.wind_speed_10m, from: c.wind_direction_10m, time: Date.now() };
}
