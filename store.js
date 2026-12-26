'use strict';
/* ===== 저장소 (IndexedDB: 이 기기의 브라우저 안에만 저장) =====
 * records 네일 기록 · colors 내 컬러함 · wishes 해보고 싶은 디자인 · photos 사진(위 셋이 id로 가리킴)
 */
const DB_NAME = 'nail-log';
const STORES = ['records', 'photos', 'colors', 'wishes'];
let dbp;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' });
      };
      req.onblocked = () => {
        document.getElementById('app').innerHTML = '<div class="page empty"><h2>다른 탭을 닫아 주세요</h2><p class="muted">손끝일기가 열린 다른 탭을 모두 닫으면 이 화면이 이어집니다.</p></div>';
      };
      req.onsuccess = () => {
        // 다른 탭에서 새 버전이 열리면 길을 비켜 준다
        req.result.onversionchange = () => { req.result.close(); dbp = null; };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}
const read = async (store, fn) => {
  const r = fn((await db()).transaction(store).objectStore(store));
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
};
const getOne = (store, id) => read(store, s => s.get(id));
const getAll = store => read(store, s => s.getAll());

/** 여러 저장소를 한 번에 바꾼다. 중간에 실패하면 전부 없던 일이 된다. */
async function change(fn) {
  const t = (await db()).transaction(STORES, 'readwrite');
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error || new Error('저장 실패'));
    try {
      fn(Object.fromEntries(STORES.map(s => [s, t.objectStore(s)])));
    } catch (e) { t.abort(); reject(e); }
  });
}
const photoIds = x => [...(x.photos || []), ...(x.refs || [])];
const removeItems = (s, store, list) => list.forEach(x => {
  photoIds(x).forEach(id => s.photos.delete(id));
  s[store].delete(x.id);
});

/* ===== 도우미 ===== */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const showDate = s => { const [y, m, d] = s.split('-').map(Number); return `${y}년 ${m}월 ${d}일`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = s => String(s ?? '').normalize('NFC').replace(/\s/g, '').toLowerCase();
const nowISO = () => new Date().toISOString();

/** 같은 컬러인지 비교하는 값. 이름이 있으면 이름+브랜드, 없으면 색 */
const colorKey = c => (c.name ? `${norm(c.name)}|${norm(c.brand)}` : c.hex);
const colorLabel = c => (c.name ? c.name + (c.brand ? ` (${c.brand})` : '') : '이름 없음');

/** 네일을 유지한 날수. 지운 날이 없으면 null */
const wearDays = r => (r.removedOn ? Math.round((Date.parse(r.removedOn) - Date.parse(r.date)) / 86400000) : null);

/** 눈에 보이는 색 차이(CIE Lab 거리). 작을수록 비슷하다 */
function colorGap(a, b) {
  const lab = hex => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl), z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
