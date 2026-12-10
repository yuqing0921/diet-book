// 離線快取：改了檔案後把版本號加 1，使用者下次開啟就會拿到新版
const VERSION = 'dietbook-v13';
const FILES = [
  './', './index.html', './css/app.css',
  './js/app.js', './js/store.js', './js/gsync.js', './js/foods.js', './js/stores.js', './js/config.js', './js/version.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'
];

// 安裝：整套檔案用 ?v=版本 抓（繞過 GitHub Pages CDN 的 10 分鐘快取），全部成功才啟用
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(FILES.map(async (f) => {
    const res = await fetch(f + '?v=' + VERSION, { cache: 'reload' });
    if (!res.ok) throw new Error('抓不到 ' + f);
    await c.put(new URL(f, self.registration.scope).href, res);
  }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dietbook-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 開啟：先用快取。網址上的 ?v=版本 只是用來繞過 CDN，查快取時不看它。
// 快取沒有的檔案也用 ?v=版本 去抓，才不會把 CDN 上的舊檔存進新版快取。
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return; // 同網域的其他 App（例如 Money Book）不歸這裡管
  const nav = e.request.mode === 'navigate';
  if (url.search && !nav && !url.searchParams.has('v')) return;
  const indexKey = new URL('./index.html', self.registration.scope).href;
  const key = nav ? indexKey : url.origin + url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(key, { ignoreVary: true });
    if (hit) return hit;
    try {
      const res = await fetch(nav ? url.href : key + '?v=' + VERSION, { cache: 'no-cache' });
      if (res.ok && !nav) cache.put(key, res.clone());
      return res;
    } catch (err) {
      return (await cache.match(indexKey, { ignoreVary: true })) || Response.error();
    }
  })());
});
