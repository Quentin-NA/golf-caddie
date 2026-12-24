// Service worker : permet d'ouvrir l'app et de revoir les images satellite sans réseau.
// À changer à chaque nouvelle version : l'app ouverte se recharge alors toute seule.
const VERSION = '2026-12-24.19';
const SHELL = 'shell';
const TILES = 'tiles';
const MAX_TILES = 4000;
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/geo.js', 'js/osm.js', 'js/score.js', 'js/store.js', 'js/map.js', 'js/caddie.js', 'js/terrain.js', 'js/demo.js', 'js/technique.js', 'js/extra.js'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    // Une app installée avant l'arrivée des numéros de version compte comme ancienne.
    const old = await caches.has(SHELL);
    const versions = await caches.open('version');
    if (old && !(await versions.match('./version'))) await versions.put('./version', new Response('ancienne'));
    const cache = await caches.open(SHELL);
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
  })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  await self.clients.claim();
  const cache = await caches.open('version');
  const before = await (await cache.match('./version'))?.text();
  await cache.put('./version', new Response(VERSION));
  // Mise à jour d'une app déjà installée : on recharge la page pour montrer la nouvelle version.
  const pages = await self.clients.matchAll({ type: 'window' });
  // Surtout pas de « await » : la page attendrait la fin de l'activation, qui attendrait la page.
  if (before && before !== VERSION) pages.forEach((p) => p.navigate(p.url).catch(() => {}));
})()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.host === 'data.geopf.fr' || url.host === 'server.arcgisonline.com') e.respondWith(tile(e.request));
  else if (url.origin === location.origin) e.respondWith(shell(e));
});

async function tile(request) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'cors') {
    cache.put(request.url, res.clone()).then(() => Math.random() < 0.01 && trim(cache)).catch(() => {});
  }
  return res;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(key);
}

// Réponse immédiate depuis le cache, mise à jour en arrière-plan pour la prochaine ouverture.
async function shell(e) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(e.request, { ignoreSearch: true });
  const fresh = fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) cache.put(e.request, res.clone());
    return res;
  });
  if (!hit) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return hit;
}
