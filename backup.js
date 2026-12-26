'use strict';
/* 백업: 기록.json + 사진/<id>.jpg 를 ZIP 하나로. 예시는 넣지 않는다. */
const BACKUP_APP = 'nail-log-backup';

async function makeBackup() {
  const data = {};
  for (const s of ['records', 'colors', 'wishes']) data[s] = (await getAll(s)).filter(x => !x.sample);
  const files = [];
  for (const id of [...data.records, ...data.wishes].flatMap(photoIds)) {
    const p = await getOne('photos', id);
    if (p) files.push({ name: `사진/${id}.jpg`, blob: p.blob });
  }
  const json = JSON.stringify({ app: BACKUP_APP, version: 1, madeAt: nowISO(), ...data }, null, 1);
  return { data, blob: await makeZip([{ name: '기록.json', blob: new Blob([json]) }, ...files]) };
}

/** 백업에서 읽은 값을 앱이 쓰는 모양으로만 골라 담는다. 틀린 값이 있으면 오류를 낸다. */
function cleanBackup(raw, files) {
  const fail = what => { throw new Error(`백업 파일의 ${what}이(가) 올바르지 않습니다`); };
  const list = v => (Array.isArray(v) ? v : fail('내용'));
  const str = v => (v == null ? '' : typeof v === 'string' ? v : fail('글'));
  const id = v => (typeof v === 'string' && /^[a-z0-9]{1,40}$/i.test(v) ? v : fail('번호'));
  const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : fail('날짜'));
  const time = v => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fail('시각'));
  const photos = v => list(v).map(id).map(x => (files.has(`사진/${x}.jpg`) ? x : fail('사진')));
  const color = c => ({ hex: /^#[0-9a-f]{6}$/i.test(c?.hex) ? c.hex.toLowerCase() : fail('색'), name: str(c.name), brand: str(c.brand) });
  const base = x => ({ id: id(x?.id), createdAt: time(x.createdAt), updatedAt: time(x.updatedAt), sample: false });
  if (raw?.app !== BACKUP_APP || raw.version !== 1) fail('종류');
  return {
    records: list(raw.records).map(r => ({
      ...base(r), date: day(r.date), photos: photos(r.photos), refs: photos(r.refs || []),
      colors: list(r.colors).map(c => ({ ...color(c), ...(c.colorId ? { colorId: id(c.colorId) } : {}) })),
      materials: str(r.materials), memo: str(r.memo),
      removedOn: r.removedOn ? day(r.removedOn) : '', issues: list(r.issues || []).filter(x => ISSUES.includes(x)), wearMemo: str(r.wearMemo),
    })),
    colors: list(raw.colors).map(c => ({ ...base(c), ...color(c) })),
    wishes: list(raw.wishes).map(w => ({ ...base(w), photos: photos(w.photos), memo: str(w.memo) })),
  };
}

/** 지금 기록에 합친다. 같은 기록은 나중에 고친 쪽을 남긴다. */
async function restoreBackup(file) {
  const files = await readZip(file);
  if (!files.has('기록.json')) throw new Error('네일 기록 앱의 백업 파일이 아닙니다');
  let raw;
  try { raw = JSON.parse(await files.get('기록.json').text()); } catch { throw new Error('백업 파일의 내용을 읽을 수 없습니다'); }
  const data = cleanBackup(raw, files), now = {};
  for (const s of ['records', 'colors', 'wishes']) now[s] = new Map((await getAll(s)).map(x => [x.id, x]));

  // 이름과 브랜드가 같은 컬러가 이미 있으면 그 컬러로 잇는다
  const byKey = new Map([...now.colors.values()].map(c => [colorKey(c), c.id])), moved = new Map();
  data.colors = data.colors.filter(c => {
    const have = byKey.get(colorKey(c));
    if (have && have !== c.id) { moved.set(c.id, have); return false; }
    return true;
  });
  data.records.forEach(r => r.colors.forEach(c => { if (moved.has(c.colorId)) c.colorId = moved.get(c.colorId); }));

  const count = { records: 0, colors: 0, wishes: 0 };
  await change(s => {
    for (const store of ['records', 'colors', 'wishes']) {
      for (const x of data[store]) {
        const old = now[store].get(x.id);
        if (old && old.updatedAt >= x.updatedAt) continue;
        if (old) photoIds(old).forEach(id => s.photos.delete(id));
        photoIds(x).forEach(id => s.photos.put({ id, blob: files.get(`사진/${id}.jpg`) }));
        s[store].put(x);
        count[store]++;
      }
    }
  });
  return count;
}
