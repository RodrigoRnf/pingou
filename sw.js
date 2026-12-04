// Pingou — funciona sem internet no navegador do PC: guarda os arquivos do app e busca versões novas quando há conexão
const CACHE = 'pingou-v19';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/data.js', 'js/parsers.js', 'js/sync.js', 'img/icon.svg',
  'lib/capacitor.js', 'lib/chart.umd.min.js', 'lib/pdf.min.mjs', 'lib/pdf.worker.min.mjs', 'lib/xlsx.full.min.js', 'lib/firebase.mjs', 'manifest.webmanifest', 'lib/qrcode.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // rede primeiro (pega a versão nova), cache se estiver sem internet
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});
