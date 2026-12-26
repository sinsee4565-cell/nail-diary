// 오프라인 지원: 앱 파일을 휴대폰에 저장해 두어 인터넷이 없어도 열립니다.
// 인터넷이 되면 새 파일을 받고(최대 3초 기다림), 안 되면 저장본을 씁니다.
// 같은 주소에 올린 다른 앱(store-check)의 저장본은 건드리지 않습니다.
// 앱 파일을 추가·삭제했으면 FILES 를 고치고 VERSION 을 올리세요.
const VERSION = 'nail-v3';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'store.js', 'zip.js', 'backup.js', 'year.js', 'sample.js', 'icons.js',
  'fonts/GowunDodum.woff', 'fonts/NanumMyeongjo-Bold.woff', 'fonts/SpaceMono.woff', 'fonts/SpaceMono-Bold.woff',
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
  'apple-touch-icon.png', 'favicon-32.png',
];
const TIMEOUT_MS = 3000;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('nail-') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = () => cache.match(req, { ignoreSearch: true })
      .then(hit => hit || (req.mode === 'navigate' ? cache.match('index.html') : undefined));
    const net = fetch(req).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    net.catch(() => {}); // 늦게 실패해도 오류로 남기지 않음
    try {
      // 신호가 약하면 3초만 기다리고 저장본으로
      const res = await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS))]);
      return res;
    } catch {
      const hit = await cached();
      if (hit) return hit;
      return net; // 저장본도 없으면 끝까지 기다림
    }
  })());
});
