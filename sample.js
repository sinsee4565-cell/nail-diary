'use strict';
/* 지어낸 예시. 사진 대신 직접 그린 그림을 쓴다. sample: true 가 붙고 한 번에 지울 수 있다. */
const SAMPLE_COLORS = {
  nude: { hex: '#f1d3cb', name: '예시 누드핑크', brand: '연습젤' }, wine: { hex: '#9c2f4e', name: '예시 체리와인', brand: '연습젤' },
  green: { hex: '#2f5d50', name: '예시 딥그린', brand: '샘플네일' }, cream: { hex: '#f7efe0', name: '예시 크림', brand: '샘플네일' },
  night: { hex: '#33466e', name: '예시 미드나잇', brand: '연습젤' }, gold: { hex: '#d9c48f', name: '예시 골드펄', brand: '샘플네일' },
};
const SAMPLES = [
  { daysAgo: 4, bg: '#dfe6dc', style: 'french', colors: ['nude', 'wine'],
    materials: '베이스젤, 탑젤, 라이너 브러시', memo: '와인색 프렌치. 끝선을 얇게 그리니 손톱이 길어 보임' },
  { daysAgo: 13, wore: 9, issues: ['깨짐'], bg: '#eadfce', style: 'dots', colors: ['green', 'cream'],
    materials: '베이스젤, 무광 탑젤, 도트봉', memo: '초록 바탕에 크림 도트. 도트는 큰 것부터 찍기' },
  { daysAgo: 27, wore: 14, issues: ['들뜸'], bg: '#e4dcea', style: 'glitter', colors: ['night', 'gold'],
    materials: '베이스젤, 글리터젤, 탑젤', memo: '밤하늘 느낌. 글리터는 끝에서 안쪽으로 톡톡 올리기' },
];
const SAMPLE_WISH = { bg: '#e8dcd6', style: 'french', colors: ['cream', 'green'], memo: '크림 바탕에 초록 프렌치. 봄에 해보기' };

function drawSample(s) {
  const c = document.createElement('canvas');
  c.width = c.height = 800;
  const g = c.getContext('2d');
  g.fillStyle = s.bg; g.fillRect(0, 0, 800, 800);
  const [base, point] = s.colors.map(x => SAMPLE_COLORS[x].hex);
  [[60, 330, 270], [200, 235, 330], [340, 190, 360], [480, 235, 330], [620, 350, 240]].forEach(([x, y, h], n) => {
    const w = 120;
    g.save();
    g.beginPath(); g.roundRect(x, y, w, h, [60, 60, 34, 34]); g.clip();
    g.fillStyle = base; g.fillRect(x, y, w, h);
    g.fillStyle = point;
    if (s.style === 'french') { g.beginPath(); g.ellipse(x + 60, y + 8, 80, 62, 0, 0, 7); g.fill(); }
    if (s.style === 'dots') for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(x + 25 + (i % 3) * 35, y + 60 + Math.floor(i / 3) * 70 + (i % 2) * 18, 6 + (i + n) % 3 * 4, 0, 7); g.fill(); }
    if (s.style === 'glitter') for (let i = 0; i < 90; i++) { const t = (i * 37 % 100) / 100; g.beginPath(); g.arc(x + (i * 53 + n * 17) % w, y + t * t * h * .75, 2 + i % 4, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.32)'; g.beginPath(); g.roundRect(x + 18, y + 80, 13, h - 130, 7); g.fill();
    g.restore();
  });
  g.fillStyle = '#2b2327'; g.font = '26px sans-serif'; g.textAlign = 'center'; g.fillText('예시 그림', 400, 735);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
}

async function addSamples() {
  const at = nowISO(), stamp = { sample: true, createdAt: at, updatedAt: at };
  const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const box = Object.fromEntries(Object.entries(SAMPLE_COLORS).map(([k, c]) => [k, { id: uid(), ...c, ...stamp }]));
  const photos = [], records = [];
  for (const s of SAMPLES) {
    const pid = uid();
    photos.push({ id: pid, blob: await drawSample(s) });
    records.push({
      id: uid(), date: ago(s.daysAgo), photos: [pid], refs: [], materials: s.materials, memo: s.memo,
      colors: s.colors.map(k => ({ colorId: box[k].id, ...SAMPLE_COLORS[k] })),
      removedOn: s.wore ? ago(s.daysAgo - s.wore) : '', issues: s.issues || [], wearMemo: '', ...stamp,
    });
  }
  const wid = uid();
  photos.push({ id: wid, blob: await drawSample(SAMPLE_WISH) });
  await change(s => {
    photos.forEach(p => s.photos.put(p));
    records.forEach(r => s.records.put(r));
    Object.values(box).forEach(c => s.colors.put(c));
    s.wishes.put({ id: uid(), photos: [wid], memo: SAMPLE_WISH.memo, ...stamp });
  });
}

/** 처음이면 예시를 넣고, 1판에서 올라왔으면 손대지 않은 예시만 새 예시로 바꾼다. */
async function setupSamples() {
  const seen = localStorage.getItem('samplesAdded');
  if (seen === '2') return;
  localStorage.setItem('samplesAdded', '2');
  if (!seen) return addSamples();
  const old = (await getAll('records')).filter(r => r.sample);
  const edited = old.filter(r => r.updatedAt !== r.createdAt), untouched = old.filter(r => !edited.includes(r));
  await change(s => {
    edited.forEach(r => s.records.put({ ...r, sample: false }));
    removeItems(s, 'records', untouched);
  });
  if (untouched.length) await addSamples();
}
