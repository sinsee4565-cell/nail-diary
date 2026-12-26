'use strict';

const PHOTO_MAX_SIDE = 1600;   // 사진 긴 변(px). 저장 공간을 아끼려고 줄여서 저장
const PHOTO_QUALITY = 0.85;
const ISSUES = ['들뜸', '깨짐', '벗겨짐', '광 사라짐'];
const SIMILAR_GAP = 10;        // 이 값보다 가까우면 비슷한 컬러라고 알려 준다
const TITLE_MAX = 24;          // 메모 첫 문장이 이보다 짧으면 제목으로 쓴다

const $app = document.getElementById('app');
const $ = id => document.getElementById(id);
const dot = c => `<span class="dot" style="background:${esc(c.hex)}"></span>`;
const byNewest = (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ===== 사진 ===== */
let urls = [];
function urlOf(blob) {
  const u = URL.createObjectURL(blob);
  urls.push(u);
  return u;
}
// 화면에 들어올 때 불러온다. 기록이 많아도 한꺼번에 열지 않는다
const seen = new IntersectionObserver(list => list.forEach(async ({ isIntersecting, target }) => {
  if (!isIntersecting) return;
  seen.unobserve(target);
  const p = await getOne('photos', target.dataset.photo);
  if (p && target.isConnected) target.src = urlOf(p.blob);
}), { rootMargin: '400px' });

/** 사진을 줄인다. 브라우저가 열지 못하는 형식이면 null */
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', PHOTO_QUALITY));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function download(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ===== 화면 이동 (주소 # 로 관리 → 휴대폰 뒤로가기 버튼이 동작) =====
 * 화면 함수는 { html, nav, after } 를 돌려준다. 돌려줄 것이 없으면 다른 화면으로 보낸다.
 */
const VIEWS = {
  '': viewHome, r: viewRecord, new: id => viewRecordForm(null, id), edit: id => viewRecordForm(id), wear: viewWear,
  colors: viewColors, color: viewColorForm, wishes: viewWishes, wish: viewWish, wishform: viewWishForm,
  gallery: viewGallery, year: viewYear, backup: viewBackup,
};
const TABS = [['', '기록', 'log'], ['colors', '컬러함', 'colors'], ['wishes', '해볼 것', 'wishes'], ['gallery', '모아보기', 'gallery']];
const go = hash => { location.hash = hash; };
let routeNo = 0;
let form = null; // 입력 화면일 때만 있다. { dirty, back, ... }

async function route() {
  const no = ++routeNo;
  const [view = '', id] = location.hash.replace(/^#\/?/, '').split('/');
  form = null;
  try {
    const v = await (VIEWS[view] || viewHome)(id);
    if (no !== routeNo) return; // 그 사이 다른 화면으로 넘어감
    if (!v) return go('#/');
    urls.forEach(u => URL.revokeObjectURL(u));
    urls = [];
    seen.disconnect();
    $app.innerHTML = v.html + (v.nav == null ? '' : `<nav class="tabs" aria-label="메뉴"><div>${TABS.map(([k, t, i]) => `<a href="#/${k}" ${k === v.nav ? 'aria-current="page"' : ''}>${icon(k === v.nav ? `${i}On` : i)}${t}</a>`).join('')}</div></nav>`);
    window.scrollTo(0, 0);
    v.after?.();
    $app.querySelectorAll('img[data-photo]').forEach(i => seen.observe(i));
  } catch (e) {
    console.error(e);
    if (no === routeNo) $app.innerHTML = `<div class="page"><p class="error">기록을 불러오지 못했습니다: ${esc(e.message)}</p></div>`;
  }
}
window.addEventListener('hashchange', route);

const header = (title, right = '') => `<header class="topbar"><div><span class="eyebrow">손끝일기</span><h1>${esc(title)}</h1></div>${right}</header>`;
const round = (name, label, to) => `<button class="round" data-action="go" data-to="${esc(to)}" aria-label="${esc(label)}">${icon(name)}</button>`;
const topBack = (title, hash) => `<header class="topbar sub">${round('back', '뒤로', hash)}<div><h1>${esc(title)}</h1></div></header>`;
const topForm = title => `<header class="topbar sub"><button class="round" data-action="leave" aria-label="뒤로">${icon('back')}</button><div><h1>${esc(title)}</h1></div></header>`;
const sampleNote = list => (list.some(x => x.sample) ? '<div class="note-row"><span>«예시»는 지어낸 내용이에요.</span><button class="text-btn" data-action="clear-samples">예시 지우기</button></div>' : '');
const empty = (title, text) => `<div class="empty"><h2>${title}</h2><p class="muted">${text}</p></div>`;

/** 메모의 첫 문장을 제목으로 쓴다. 너무 길거나 없으면 컬러 이름으로 대신한다 */
function titleOf(x, fallback) {
  const memo = (x.memo || '').trim(), [first] = memo.match(/^.*?[.!?](?=\s)|^.*/);
  if (first && first.length <= TITLE_MAX) return { title: first.replace(/\.$/, ''), note: memo.slice(first.length).trim() };
  return { title: (x.colors || []).map(c => c.name).filter(Boolean).slice(0, 2).join(' · ') || fallback, note: memo };
}
/** 지운 날이 있으면 며칠 갔는지, 없으면 가장 최근 네일만 오늘까지 며칠째인지 */
function wearText(r, newest) {
  const days = wearDays(r);
  if (days != null) return { text: `${days}일`, on: false };
  const n = Math.round((Date.parse(ymd()) - Date.parse(r.date)) / 86400000);
  return r.id === newest?.id && n >= 0 ? { text: `D+${n}`, on: true } : null;
}

/* ===== 기록 (달력) ===== */
const cal = { month: '', date: '' }; // 보고 있는 달(2026-12)과 고른 날. 상세를 보고 돌아와도 남는다
let homeList = [];

async function viewHome() {
  homeList = (await getAll('records')).sort(byNewest);
  if (!cal.month) cal.month = ymd().slice(0, 7);
  return {
    nav: '',
    html: `${header(`${Number(cal.month.slice(5))}월의 기록`, round('backup', '백업과 불러오기', '#/backup') + round('add', '새 기록', '#/new'))}
    <div class="page stack">
      ${sampleNote(homeList)}
      <section class="card" id="calendar" aria-label="네일 달력"></section>
      <div id="dayLogs" class="stack"></div>
      <button class="btn primary" data-action="go" data-to="#/new">${icon('camera')}네일 기록하기</button>
    </div>`,
    after: drawMonth,
  };
}
function drawMonth() {
  const [y, m] = cal.month.split('-').map(Number), inMonth = homeList.filter(r => r.date.startsWith(cal.month));
  if (!inMonth.some(r => r.date === cal.date)) cal.date = inMonth[0]?.date || ''; // 그 달의 가장 최근 기록
  const cells = Array.from({ length: new Date(y, m - 1, 1).getDay() }, () => '<span></span>');
  for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
    const date = `${cal.month}-${pad(d)}`, logs = inMonth.filter(r => r.date === date), today = date === ymd() ? ' today' : '';
    cells.push(logs.length
      ? `<button class="day${today}" data-action="cal-day" data-key="${date}" aria-pressed="${date === cal.date}" aria-label="${m}월 ${d}일, 기록 ${logs.length}개">${d}<span>${logs.slice(0, 3).map(r => dot(r.colors[0] || { hex: '#903f00' })).join('')}</span></button>`
      : `<span class="day${today}">${d}</span>`);
  }
  $app.querySelector('h1').textContent = `${m}월의 기록`;
  $('calendar').innerHTML = `<div class="cal-head"><span class="num">${y}.${pad(m)}</span><span class="pill cool">${cal.month === ymd().slice(0, 7) ? '이번 달 ' : ''}${inMonth.length}회</span>
      <button class="round small" data-action="cal-move" data-key="-1" aria-label="이전 달">${icon('left')}</button><button class="round small" data-action="cal-move" data-key="1" aria-label="다음 달">${icon('right')}</button></div>
    <div class="cal">${[...'일월화수목금토'].map(x => `<small>${x}</small>`).join('')}${cells.join('')}</div>`;
  $('dayLogs').innerHTML = inMonth.length ? inMonth.filter(r => r.date === cal.date).map(logCard).join('')
    : `<div class="panel muted">${homeList.length ? '이 달에는 기록이 없어요.' : '아직 기록이 없어요. 완성한 네일 사진으로 첫 기록을 남겨 보세요.'}</div>`;
  $('dayLogs').querySelectorAll('img[data-photo]').forEach(i => seen.observe(i));
}
function logCard(r) {
  const { title, note } = titleOf(r, '네일 기록'), wear = wearText(r, homeList[0]);
  return `<a class="card log" href="#/r/${esc(r.id)}">
    <header><div><span class="num muted">${esc(r.date.replaceAll('-', '.'))}${r.sample ? ' 예시' : ''}</span><h2>${esc(title)}</h2></div>${wear ? `<span class="pill num ${wear.on ? 'warm' : 'cool'}">${wear.text} 유지</span>` : ''}</header>
    <img data-photo="${esc(r.photos[0])}" alt="${esc(showDate(r.date))} 네일 사진">
    ${r.colors.length ? `<div class="pills">${r.colors.map(c => `<span class="pill">${dot(c)}${esc(c.name || '이름 없음')}</span>`).join('')}</div>` : ''}
    ${note ? `<p>${esc(note)}</p>` : ''}</a>`;
}

/* ===== 모아보기 · 찾기 ===== */
const find = { q: '', color: null }; // 상세를 보고 돌아와도 찾던 조건이 남는다

async function viewGallery() {
  homeList = (await getAll('records')).sort(byNewest);
  if (!homeList.length) return { nav: 'gallery', html: `${header('네일 모아보기')}<div class="page">${empty('아직 모을 기록이 없어요', '기록을 남기면 사진을 한눈에 모아 드려요.')}</div>` };
  const colors = topColors(homeList), worn = homeList.map(wearDays).filter(d => d != null);
  if (!colors.some(c => c.key === find.color)) find.color = null;
  return {
    nav: 'gallery',
    html: `${header('네일 모아보기')}
    <div class="page">
      ${sampleNote(homeList)}
      <section class="stats" aria-label="네일 통계">
        <div><small>총 기록</small><b>${homeList.length}회</b></div>
        <div><small>평균 유지</small><b class="warm">${worn.length ? `${Math.round(worn.reduce((a, b) => a + b, 0) / worn.length)}일` : '-'}</b></div>
        <div><small>최애 컬러</small><b class="name">${esc(colors[0]?.name || '-')}</b></div>
      </section>
      <button class="btn" data-action="go" data-to="#/year">한 해 네일을 한 장으로 모으기</button>
      <div class="search" style="margin-top:14px">${icon('search')}<input class="input" type="search" id="q" placeholder="메모, 컬러, 재료, 날짜로 찾기" aria-label="기록 찾기" value="${esc(find.q)}"></div>
      ${colors.length ? `<div class="chips scroll" role="group" aria-label="컬러로 찾기"><button class="chip" data-action="find-color" data-key="">전체</button>${colors.map(c => `<button class="chip" data-action="find-color" data-key="${esc(c.key)}">${dot(c)}${esc(c.name || '이름 없음')}</button>`).join('')}</div>` : ''}
      <div class="note-row" id="found" hidden></div>
      <ul class="grid" id="cards">${homeList.map(tile).join('')}</ul>
    </div>`,
    after: applyFind,
  };
}
function tile(r) {
  const wear = wearText(r, homeList[0]);
  return `<li><a class="tile" href="#/r/${esc(r.id)}">
    <img data-photo="${esc(r.photos[0])}" alt="${esc(showDate(r.date))} 네일 사진">
    <div class="tile-body"><div class="tile-line num"><span>${esc(r.date.slice(2).replaceAll('-', '.'))}</span>${wear ? `<b class="${wear.on ? 'on' : ''}">${wear.text}</b>` : ''}</div>
    <h2>${esc(titleOf(r, '네일 기록').title)}</h2>${r.sample ? '<p>예시</p>' : ''}</div></a></li>`;
}

function applyFind() {
  const words = find.q.trim().split(/\s+/).filter(Boolean).map(norm);
  let n = 0;
  homeList.forEach((r, i) => {
    const text = norm([r.memo, r.materials, r.date, showDate(r.date), r.wearMemo, ...(r.issues || []), ...r.colors.map(c => `${c.name} ${c.brand || ''}`)].join(' '));
    const ok = words.every(w => text.includes(w)) && (!find.color || r.colors.some(c => colorKey(c) === find.color));
    $('cards').children[i].hidden = !ok;
    n += ok;
  });
  $app.querySelectorAll('[data-action=find-color]').forEach(b => b.setAttribute('aria-pressed', b.dataset.key === (find.color || '')));
  $('found').hidden = !words.length && !find.color;
  $('found').innerHTML = `<span role="status">${n ? `${n}개 찾았어요` : '맞는 기록이 없어요'}</span><button class="text-btn" data-action="find-clear">전체 보기</button>`;
}

/* ===== 기록 상세 ===== */
async function viewRecord(id) {
  const r = await getOne('records', id);
  if (!r) return null;
  const days = wearDays(r);
  return {
    html: `${topBack(showDate(r.date), '#/')}
    <div class="page">
      ${r.photos.map((p, i) => `<img class="photo-full" data-photo="${esc(p)}" alt="네일 사진 ${i + 1}">`).join('')}
      <section class="sec"><h2>유지 기간</h2>
        ${days == null ? '<p class="muted">지운 날을 적으면 며칠 갔는지 보여 드려요.</p>'
    : `<p><b class="big">${days}일</b> ${esc(showDate(r.removedOn))}에 지움</p><p>${r.issues?.length ? esc(r.issues.join(', ')) : '들뜸이나 깨짐 없음'}</p>${r.wearMemo ? `<p>${esc(r.wearMemo)}</p>` : ''}`}
        <button class="btn" data-action="go" data-to="#/wear/${esc(r.id)}">${days == null ? '지운 날 적기' : '유지 기간 고치기'}</button></section>
      ${r.colors.length ? `<section class="sec"><h2>사용한 컬러</h2><div>${r.colors.map(c => `<button class="row" data-action="see-color" data-key="${esc(colorKey(c))}">${dot(c)}<span>${esc(colorLabel(c))}</span><small>같은 컬러 보기</small></button>`).join('')}</div></section>` : ''}
      ${r.materials ? `<section class="sec"><h2>재료</h2><p>${esc(r.materials)}</p></section>` : ''}
      ${r.memo ? `<section class="sec"><h2>디자인 메모</h2><p>${esc(r.memo)}</p></section>` : ''}
      ${r.refs?.length ? `<section class="sec"><h2>참고한 디자인</h2><div class="photos">${r.refs.map((p, i) => `<div class="thumb"><img data-photo="${esc(p)}" alt="참고 사진 ${i + 1}"></div>`).join('')}</div></section>` : ''}
      <div class="two">
        <button class="btn" data-action="go" data-to="#/edit/${esc(r.id)}">수정</button>
        <button class="btn danger" data-action="delete" data-store="records" data-id="${esc(r.id)}">삭제</button>
      </div>
    </div>`,
  };
}

/* ===== 유지 기간 ===== */
async function viewWear(id) {
  const rec = await getOne('records', id);
  if (!rec) return null;
  return {
    html: `${topForm('유지 기간')}
    <form class="page" data-submit="wear">
      <p class="muted field">${esc(showDate(rec.date))}에 한 네일</p>
      <div class="field"><label class="label" for="removedOn">지운 날</label><input class="input" type="date" id="removedOn" required min="${esc(rec.date)}" value="${esc(rec.removedOn || (ymd() >= rec.date ? ymd() : rec.date))}"></div>
      <fieldset class="field"><legend class="label">지울 때 상태</legend><div class="chips">${ISSUES.map(x => `<label class="chip"><input type="checkbox" name="issue" value="${x}" ${rec.issues?.includes(x) ? 'checked' : ''}>${x}</label>`).join('')}</div><p class="muted hint">문제가 없었으면 비워 두세요.</p></fieldset>
      <div class="field"><label class="label" for="wearMemo">메모</label><textarea class="input" id="wearMemo" placeholder="예: 엄지만 5일째부터 들뜸">${esc(rec.wearMemo)}</textarea></div>
      ${rec.removedOn ? '<button type="button" class="btn danger" data-action="wear-clear">지운 날 없애기</button>' : ''}
      <div class="bottom"><button class="btn primary" id="save">저장</button></div>
    </form>`,
    after: () => { form = { rec, dirty: false, back: `#/r/${rec.id}` }; },
  };
}
async function saveWear(clear) {
  const { rec } = form;
  const next = {
    ...rec, sample: false, updatedAt: nowISO(),
    removedOn: clear ? '' : $('removedOn').value,
    issues: clear ? [] : [...document.querySelectorAll('[name=issue]:checked')].map(x => x.value),
    wearMemo: clear ? '' : $('wearMemo').value.trim(),
  };
  await commit(s => s.records.put(next), `#/r/${rec.id}`);
}

/* ===== 입력 화면 공통 ===== */
/** 저장하고 다음 화면으로 간다. 실패하면 입력한 내용을 그대로 둔다. */
async function commit(fn, next, msg = '저장했어요') {
  const btn = $('save');
  if (btn) btn.disabled = true;
  try {
    await change(fn);
  } catch (e) {
    console.error(e);
    if (btn) btn.disabled = false;
    return toast('저장하지 못했어요. 기기의 저장 공간을 확인해 주세요.');
  }
  if (form) form.dirty = false;
  if (location.hash === next) route();
  else location.replace(next); // 뒤로가기로 입력 화면에 돌아오지 않게
  toast(msg);
}
async function loadPhotos(ids) {
  const out = [];
  for (const id of ids || []) {
    const p = await getOne('photos', id);
    if (p) out.push({ id, blob: p.blob });
  }
  return out;
}
function drawPhotos() {
  const box = $('photos');
  box.className = `photos ${form.photos.length ? '' : 'none'}`;
  box.innerHTML = form.photos.map((p, i) => `<div class="thumb"><img src="${urlOf(p.blob)}" alt="고른 사진 ${i + 1}"><button type="button" data-action="remove-photo" data-id="${esc(p.id)}" aria-label="사진 ${i + 1} 빼기">×</button></div>`).join('')
    + `<label class="add-photo"><input type="file" id="file" accept="image/*" multiple aria-label="사진 고르기">${icon('camera')}<span>사진 고르기</span></label>`;
}
async function addFiles(files) {
  const target = form;
  let failed = 0;
  toast('사진을 불러오는 중이에요');
  for (const f of files) {
    const blob = await shrinkImage(f);
    if (blob) target.photos.push({ id: uid(), blob, isNew: true });
    else failed++;
  }
  if (form !== target) return; // 그 사이 다른 화면으로 나감
  form.dirty = true;
  drawPhotos();
  toast(failed ? `사진 ${failed}장은 열 수 없는 형식이에요. JPG나 PNG로 골라 주세요.` : '사진을 넣었어요');
}
function needPhoto() {
  if (form.photos.length) return false;
  toast('사진을 한 장 이상 골라 주세요');
  $('photos').scrollIntoView({ block: 'center' });
  return true;
}
function putPhotos(s, { photos, removed }) {
  photos.filter(p => p.isNew).forEach(({ id, blob }) => s.photos.put({ id, blob }));
  removed.forEach(id => s.photos.delete(id));
}

/* ===== 새 기록 · 수정 ===== */
async function viewRecordForm(id, wishId) {
  const rec = id ? await getOne('records', id) : null;
  if (id && !rec) return null;
  const wish = wishId ? await getOne('wishes', wishId) : null;
  if (wishId && !wish) return null;
  const photos = await loadPhotos(rec?.photos), box = (await getAll('colors')).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const inBox = c => box.find(b => b.id === c.colorId);
  const picked = new Set((rec?.colors || []).filter(inBox).map(c => c.colorId));
  return {
    html: `${topForm(rec ? '기록 수정' : '새 기록')}
    <form class="page" data-submit="record" autocomplete="off">
      ${wish ? '<p class="muted field">저장하면 «해볼 것»에서 빠지고, 참고 사진은 이 기록에 함께 남아요.</p>' : ''}
      <div class="field"><div class="label">완성 사진</div><div id="photos"></div></div>
      <div class="field"><label class="label" for="date">날짜</label><input class="input" type="date" id="date" required value="${esc(rec?.date || ymd())}"></div>
      <div class="field"><div class="label">사용한 컬러</div>
        ${box.length ? `<div class="chips box" role="group" aria-label="내 컬러함에서 고르기">${box.map(c => `<button type="button" class="chip" data-action="pick-color" data-id="${esc(c.id)}" aria-pressed="${picked.has(c.id)}">${dot(c)}${esc(colorLabel(c))}</button>`).join('')}</div>` : ''}
        <div id="colors"></div>
        <button type="button" class="btn" data-action="add-color">${box.length ? '컬러함에 없는 컬러 적기' : '컬러 적기'}</button>
        <label class="check" id="toBoxRow" hidden><input type="checkbox" id="toBox" checked>새로 적은 컬러를 컬러함에도 담기</label>
      </div>
      <div class="field"><label class="label" for="materials">재료</label><input class="input" id="materials" placeholder="예: 베이스젤, 탑젤, 파츠" value="${esc(rec?.materials)}"><p class="muted hint">쉼표로 나눠 적으면 재료마다 며칠 갔는지 비교할 수 있어요.</p></div>
      <div class="field"><label class="label" for="memo">디자인 메모</label><textarea class="input" id="memo" placeholder="예: 다음에는 끝선을 더 얇게">${esc(rec?.memo ?? wish?.memo)}</textarea></div>
      <div class="bottom"><button class="btn primary" id="save">저장</button></div>
    </form>`,
    after: () => {
      form = { rec, wish, box, picked, photos, removed: [], dirty: false, back: rec ? `#/r/${rec.id}` : wish ? `#/wish/${wish.id}` : '#/' };
      drawPhotos();
      (rec?.colors || []).filter(c => !inBox(c)).forEach(c => addColorRow(c));
    },
  };
}

function addColorRow(c) {
  const row = document.createElement('div');
  row.className = 'color-row';
  row.innerHTML = `<input type="color" value="${esc(c?.hex || '#e8b4b8')}" aria-label="색 고르기"><input class="input" placeholder="컬러 이름이나 번호" aria-label="컬러 이름" value="${esc(c?.name)}"><button type="button" class="remove" data-action="remove-color" aria-label="이 컬러 빼기">×</button>`;
  row.old = c; // 전에 저장한 줄. 새로 적은 줄이면 없다
  row.used = !!c;
  row.querySelector('[type=color]').addEventListener('input', () => { row.used = true; });
  $('colors').append(row);
  if (!c) $('toBoxRow').hidden = false;
  return row;
}

async function saveRecordForm() {
  if (needPhoto()) return;
  const { rec, wish, box, picked } = form, now = nowISO(), added = [], colors = [];
  const date = $('date').value;
  if (rec?.removedOn && rec.removedOn < date) return toast('날짜가 지운 날보다 늦어요. 날짜를 확인해 주세요.');
  const use = c => { if (!colors.some(x => colorKey(x) === colorKey(c))) colors.push(c); };
  const link = ({ id, hex, name, brand }) => use({ colorId: id, hex, name, brand });
  picked.forEach(id => link(box.find(c => c.id === id))); // 고른 순서대로
  for (const row of document.querySelectorAll('.color-row')) {
    const hex = row.querySelector('[type=color]').value, name = row.querySelector('.input').value.trim();
    if (!name && !row.used) continue; // 손대지 않은 빈 줄
    const same = name && !row.old ? box.concat(added).filter(b => norm(b.name) === norm(name)) : [];
    if (same.length === 1) link(same[0]); // 이미 컬러함에 있는 이름
    else if (name && !row.old && !same.length && $('toBox').checked) {
      const c = { id: uid(), hex, name, brand: '', sample: false, createdAt: now, updatedAt: now };
      added.push(c);
      link(c);
    } else use({ hex, name, brand: row.old?.brand || '' });
  }
  const next = {
    removedOn: '', issues: [], wearMemo: '', refs: wish?.photos || [], ...rec,
    id: rec?.id || uid(), date, photos: form.photos.map(p => p.id), colors,
    materials: $('materials').value.trim(), memo: $('memo').value.trim(),
    sample: false, createdAt: rec?.createdAt || now, updatedAt: now, // 예시를 고치면 내 기록이 된다
  };
  const f = form;
  Object.assign(cal, { month: date.slice(0, 7), date }); // 달력으로 돌아가면 방금 남긴 날이 보이게
  await commit(s => {
    putPhotos(s, f);
    added.forEach(c => s.colors.put(c));
    s.records.put(next);
    if (wish) s.wishes.delete(wish.id); // 참고 사진은 기록이 이어받는다
  }, `#/r/${next.id}`);
}

/* ===== 내 컬러함 ===== */
let boxBrand = ''; // 컬러함에서 고른 브랜드
async function viewColors() {
  const box = (await getAll('colors')).sort((a, b) => a.name.localeCompare(b.name, 'ko')), records = (await getAll('records')).sort(byNewest);
  const extra = unboxed(records, box), brands = [...new Set(box.map(c => c.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const usedBy = new Map(box.map(c => [c, records.filter(r => r.colors.some(x => colorKey(x) === colorKey(c)))]));
  const top = [...box].sort((a, b) => usedBy.get(b).length - usedBy.get(a).length)[0];
  if (!brands.includes(boxBrand)) boxBrand = '';
  return {
    nav: 'colors',
    html: `${header('나의 컬러함', round('add', '컬러 추가', '#/color/new'))}
    <div class="page">
      ${sampleNote(box)}
      ${extra.length ? `<div class="note-row"><span>기록에만 있는 컬러가 ${extra.length}개 있어요.</span><button class="text-btn" data-action="box-import">컬러함에 담기</button></div>` : ''}
      ${box.length ? `<section class="panel sum"><div><small>보유 중인 컬러</small><h2>총 ${box.length}개</h2></div>${usedBy.get(top).length ? `<div><small>가장 많이 쓴 컬러</small><span class="pill cool">${esc(top.name)} · ${usedBy.get(top).length}번</span></div>` : ''}</section>
      ${brands.length > 1 ? `<div class="chips scroll" role="group" aria-label="브랜드로 보기">${['', ...brands].map(b => `<button class="chip" data-action="box-brand" data-key="${esc(b)}">${esc(b || '전체')}</button>`).join('')}</div>` : ''}
      <ul class="grid" id="box">${box.map(c => {
    const used = usedBy.get(c);
    return `<li data-brand="${esc(c.brand)}"><a class="tile" href="#/color/${esc(c.id)}"><div class="swatch" style="background:linear-gradient(135deg, ${esc(c.hex)} 40%, color-mix(in srgb, ${esc(c.hex)} 84%, #000))"><span class="pill num">${used.length ? `${used.length}번 사용` : '아직 안 씀'}</span></div>
      <div class="tile-body"><h2>${esc(c.name)}</h2><p>${esc([c.brand, used.length ? `최근 ${used[0].date.slice(2).replaceAll('-', '.')}` : ''].filter(Boolean).join(' · '))}</p></div></a></li>`;
  }).join('')}</ul>` : empty('컬러함이 비어 있어요', '가진 젤을 등록해 두면 기록할 때 골라 넣을 수 있어요.')}
    </div>`,
    after: applyBrand,
  };
}
function applyBrand() {
  $app.querySelectorAll('#box > li').forEach(li => { li.hidden = !!boxBrand && li.dataset.brand !== boxBrand; });
  $app.querySelectorAll('[data-action=box-brand]').forEach(b => b.setAttribute('aria-pressed', b.dataset.key === boxBrand));
}
/** 기록에는 있는데 컬러함에는 없는 컬러 */
function unboxed(records, box) {
  const have = new Set(box.map(colorKey));
  return topColors(records.filter(r => !r.sample)).filter(c => c.name && !have.has(c.key));
}
async function importColors() {
  const records = await getAll('records'), box = await getAll('colors'), now = nowISO();
  const made = new Map(unboxed(records, box).map(c => [c.key, { id: uid(), hex: c.hex, name: c.name, brand: c.brand || '', sample: false, createdAt: now, updatedAt: now }]));
  await change(s => {
    made.forEach(c => s.colors.put(c));
    records.filter(r => r.colors.some(c => made.has(colorKey(c)))).forEach(r => s.records.put({
      ...r, updatedAt: now,
      colors: r.colors.map(c => { const m = made.get(colorKey(c)); return m ? { colorId: m.id, hex: m.hex, name: m.name, brand: m.brand } : c; }),
    }));
  });
  toast(`컬러 ${made.size}개를 담았어요`);
  route();
}

async function viewColorForm(id) {
  const color = id === 'new' ? null : await getOne('colors', id);
  if (id !== 'new' && !color) return null;
  const others = (await getAll('colors')).filter(c => c.id !== color?.id);
  const brands = [...new Set(others.map(c => c.brand).filter(Boolean))];
  return {
    html: `${topForm(color ? '컬러 수정' : '컬러 추가')}
    <form class="page" data-submit="color" autocomplete="off">
      <div class="field color-row"><input type="color" id="hex" value="${esc(color?.hex || '#e8b4b8')}" aria-label="색 고르기"><span class="muted">동그라미를 눌러 색을 골라 주세요.</span></div>
      <div id="similar" role="status"></div>
      <div class="field"><label class="label" for="name">이름이나 번호</label><input class="input" id="name" required maxlength="60" value="${esc(color?.name)}"></div>
      <div class="field"><label class="label" for="brand">브랜드</label><input class="input" id="brand" maxlength="60" list="brands" value="${esc(color?.brand)}"><datalist id="brands">${brands.map(b => `<option value="${esc(b)}">`).join('')}</datalist></div>
      ${color ? `<div class="two"><button type="button" class="btn" data-action="see-color" data-key="${esc(colorKey(color))}">쓴 기록 보기</button><button type="button" class="btn danger" data-action="delete" data-store="colors" data-id="${esc(color.id)}">컬러함에서 빼기</button></div>` : ''}
      <div class="bottom"><button class="btn primary" id="save">저장</button></div>
    </form>`,
    after: () => {
      form = { color, others, dirty: false, back: '#/colors' };
      $('hex').addEventListener('input', showSimilar);
      if (color) showSimilar();
    },
  };
}
function showSimilar() {
  const near = form.others.map(c => ({ c, gap: colorGap(c.hex, $('hex').value) })).filter(x => x.gap < SIMILAR_GAP).sort((a, b) => a.gap - b.gap).slice(0, 3);
  $('similar').innerHTML = near.length ? `<div class="field"><p class="hint">비슷한 컬러를 이미 갖고 있어요.</p><div class="chips">${near.map(x => `<span class="chip still">${dot(x.c)}${esc(colorLabel(x.c))}</span>`).join('')}</div></div>` : '';
}
async function saveColorForm() {
  const { color, others } = form, now = nowISO();
  const next = { ...color, id: color?.id || uid(), hex: $('hex').value, name: $('name').value.trim(), brand: $('brand').value.trim(), sample: false, createdAt: color?.createdAt || now, updatedAt: now };
  if (!next.name) return toast('이름이나 번호를 적어 주세요');
  if (others.some(c => colorKey(c) === colorKey(next))) return toast('같은 이름과 브랜드의 컬러가 이미 있어요');
  // 이 컬러를 쓴 기록에도 바뀐 이름과 색을 반영한다
  const { hex, name, brand } = next;
  const linked = (await getAll('records')).filter(r => r.colors.some(c => c.colorId === next.id));
  await commit(s => {
    s.colors.put(next);
    linked.forEach(r => s.records.put({ ...r, updatedAt: now, colors: r.colors.map(c => (c.colorId === next.id ? { colorId: next.id, hex, name, brand } : c)) }));
  }, '#/colors');
}

/* ===== 해보고 싶은 디자인 ===== */
async function viewWishes() {
  const list = (await getAll('wishes')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    nav: 'wishes',
    html: `${header('해보고 싶은 디자인', round('add', '디자인 추가', '#/wishform/new'))}
    <div class="page">${sampleNote(list)}
      ${list.length ? list.map(w => {
    const { title, note } = titleOf(w, '해보고 싶은 디자인');
    return `<article class="card"><a class="wish-main" href="#/wish/${esc(w.id)}"><img data-photo="${esc(w.photos[0])}" alt="참고 사진"><div>${w.sample ? '<span class="pill cool">예시</span>' : ''}<h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ''}</div></a>
      <footer><button class="btn primary slim" data-action="go" data-to="#/new/${esc(w.id)}">완성했어요</button></footer></article>`;
  }).join('')
    : empty('모아 둔 디자인이 없어요', '마음에 드는 디자인 사진을 넣어 두고, 완성하면 기록으로 옮겨 보세요.')}
    </div>`,
  };
}
async function viewWish(id) {
  const w = await getOne('wishes', id);
  if (!w) return null;
  return {
    html: `${topBack('해보고 싶은 디자인', '#/wishes')}
    <div class="page">
      ${w.photos.map((p, i) => `<img class="photo-full" data-photo="${esc(p)}" alt="참고 사진 ${i + 1}">`).join('')}
      ${w.memo ? `<section class="sec"><h2>메모</h2><p>${esc(w.memo)}</p></section>` : ''}
      <div class="two">
        <button class="btn" data-action="go" data-to="#/wishform/${esc(w.id)}">수정</button>
        <button class="btn danger" data-action="delete" data-store="wishes" data-id="${esc(w.id)}">삭제</button>
      </div>
      <div class="bottom"><button class="btn primary" data-action="go" data-to="#/new/${esc(w.id)}">완성했어요, 기록 남기기</button></div>
    </div>`,
  };
}
async function viewWishForm(id) {
  const wish = id === 'new' ? null : await getOne('wishes', id);
  if (id !== 'new' && !wish) return null;
  const photos = await loadPhotos(wish?.photos);
  return {
    html: `${topForm(wish ? '디자인 수정' : '디자인 추가')}
    <form class="page" data-submit="wish">
      <div class="field"><div class="label">참고 사진</div><div id="photos"></div></div>
      <div class="field"><label class="label" for="memo">메모</label><textarea class="input" id="memo" placeholder="예: 크림색 바탕에 초록 프렌치">${esc(wish?.memo)}</textarea></div>
      <div class="bottom"><button class="btn primary" id="save">저장</button></div>
    </form>`,
    after: () => {
      form = { wish, photos, removed: [], dirty: false, back: wish ? `#/wish/${wish.id}` : '#/wishes' };
      drawPhotos();
    },
  };
}
async function saveWishForm() {
  if (needPhoto()) return;
  const f = form, now = nowISO();
  const next = { id: f.wish?.id || uid(), photos: f.photos.map(p => p.id), memo: $('memo').value.trim(), sample: false, createdAt: f.wish?.createdAt || now, updatedAt: now };
  await commit(s => { putPhotos(s, f); s.wishes.put(next); }, `#/wish/${next.id}`);
}

/* ===== 한 해 모아보기 ===== */
let yearImage = null;
async function viewYear(pick) {
  const all = await getAll('records'), mine = all.filter(r => !r.sample);
  const list = (mine.length ? mine : all).sort((a, b) => byNewest(b, a)); // 내 기록이 있으면 예시는 세지 않는다
  if (!list.length) return { html: `${topBack('한 해 모아보기', '#/gallery')}<div class="page">${empty('아직 모을 기록이 없어요', '기록을 남기면 한 해의 네일을 한 장으로 모아 드려요.')}</div>` };
  const years = [...new Set(list.map(r => r.date.slice(0, 4)))].sort().reverse();
  const year = years.includes(pick) ? pick : years[0];
  const rs = list.filter(r => r.date.startsWith(year)), worn = rs.filter(r => wearDays(r) != null);
  const colors = topColors(rs).slice(0, 5), mats = wearByMaterial(list);
  yearImage = null;
  return {
    html: `${topBack('한 해 모아보기', '#/gallery')}
    <div class="page">
      ${mine.length ? '' : '<p class="muted field">지금은 예시로 보여 드려요. 내 기록을 남기면 내 기록만 모아요.</p>'}
      <div class="chips scroll" role="group" aria-label="연도">${years.map(y => `<button class="chip" data-action="go" data-to="#/year/${y}" aria-pressed="${y === year}">${y}년</button>`).join('')}</div>
      <section class="stats" aria-label="${year}년 통계"><div><small>네일</small><b>${rs.length}번</b></div><div><small>평균 유지</small><b class="warm">${worn.length ? `${Math.round(worn.reduce((s, r) => s + wearDays(r), 0) / worn.length)}일` : '-'}</b></div><div><small>최애 컬러</small><b class="name">${esc(colors[0]?.name || '-')}</b></div></section>
      <div id="yearPic"><p class="muted">사진을 모으는 중이에요…</p></div>
      <button class="btn primary" id="yearSave" data-action="year-save" data-year="${year}" disabled>이미지로 저장</button>
      ${colors.length ? `<section class="sec"><h2>${year}년에 많이 쓴 컬러</h2><div>${colors.map(c => `<div class="row">${dot(c)}<span>${esc(colorLabel(c))}</span><small>${c.n}번</small></div>`).join('')}</div></section>` : ''}
      <section class="sec"><h2>재료별 평균 유지 기간 (모든 해)</h2>${mats.length ? `<div>${mats.map(m => `<div class="row"><span>${esc(m.name)}</span><small>${m.n}번 기록</small><b>${m.avg}일</b></div>`).join('')}</div>` : '<p class="muted">기록에 지운 날과 재료를 적으면 비교해 드려요.</p>'}</section>
    </div>`,
    after: async () => {
      const no = routeNo;
      try {
        const blob = await drawYear(year, rs);
        if (no !== routeNo) return;
        yearImage = blob;
        $('yearPic').innerHTML = `<img class="photo-full" src="${urlOf(blob)}" alt="${year}년 네일 사진 모음">`;
        $('yearSave').disabled = false;
      } catch (e) {
        console.error(e);
        if (no === routeNo) $('yearPic').innerHTML = '<p class="error">이미지를 만들지 못했어요.</p>';
      }
    },
  };
}

/* ===== 백업 ===== */
async function viewBackup() {
  const last = localStorage.getItem('lastBackup');
  const n = Object.fromEntries(await Promise.all(['records', 'colors', 'wishes'].map(async s => [s, (await getAll(s)).filter(x => !x.sample).length])));
  const none = !n.records && !n.colors && !n.wishes;
  return {
    html: `${topBack('백업과 불러오기', '#/')}
    <div class="page">
      <section class="sec"><h2>백업 파일 만들기</h2>
        <p>기록 ${n.records}개, 컬러 ${n.colors}개, 해볼 것 ${n.wishes}개와 사진을 파일 하나로 받아요. 예시는 빠져요.</p>
        <p class="muted">${last ? `마지막으로 만든 날: ${esc(showDate(last))}` : '아직 백업한 적이 없어요.'}</p>
        <button class="btn primary" id="backup" data-action="backup" ${none ? 'disabled' : ''}>${none ? '백업할 내용이 아직 없어요' : '백업 파일 받기'}</button></section>
      <section class="sec"><h2>백업 파일 불러오기</h2>
        <p>지금 있는 내용은 그대로 두고 합쳐요. 같은 기록이 있으면 나중에 고친 쪽을 남겨요.</p>
        <p class="muted">백업한 뒤에 지운 기록은 다시 나타나요.</p>
        <label class="btn file-btn"><input type="file" id="restore" accept=".zip,application/zip"><span>백업 파일 고르기</span></label></section>
    </div>`,
  };
}
async function doBackup(btn) {
  btn.disabled = true;
  btn.textContent = '만드는 중이에요…';
  try {
    const { blob } = await makeBackup();
    download(blob, `네일기록_백업_${ymd().replaceAll('-', '')}.zip`);
    localStorage.setItem('lastBackup', ymd());
    toast('백업 파일을 만들었어요. 다운로드 폴더를 확인해 주세요.');
  } catch (e) {
    console.error(e);
    toast(`백업하지 못했어요. ${e.message}`);
  }
  if (location.hash === '#/backup') route();
}
async function doRestore(file) {
  toast('불러오는 중이에요');
  try {
    const n = await restoreBackup(file);
    toast(n.records + n.colors + n.wishes ? `기록 ${n.records}개, 컬러 ${n.colors}개, 해볼 것 ${n.wishes}개를 불러왔어요` : '새로 불러올 내용이 없어요. 이미 모두 있어요.');
  } catch (e) {
    console.warn(e);
    toast(`불러오지 못했어요. ${e.message}. 지금 기록은 그대로예요.`);
  }
  if (location.hash === '#/backup') route();
}

/* ===== 버튼 처리 ===== */
const DELETE_TEXT = {
  records: ['이 기록과 사진을 지울까요? 되돌릴 수 없어요.', '#/'],
  colors: ['컬러함에서 뺄까요? 이 컬러를 쓴 기록은 그대로 남아요.', '#/colors'],
  wishes: ['이 디자인을 지울까요? 되돌릴 수 없어요.', '#/wishes'],
};
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id, to, key, store } = el.dataset;
  switch (action) {
    case 'go': return go(to);
    case 'leave':
      if (form?.dirty && !confirm('저장하지 않은 내용이 있어요. 나갈까요?')) return;
      return go(form?.back || '#/');
    case 'delete': {
      const [text, next] = DELETE_TEXT[store];
      if (!confirm(text)) return;
      const x = await getOne(store, id);
      return commit(s => removeItems(s, store, x ? [x] : []), next, store === 'colors' ? '컬러함에서 뺐어요' : '지웠어요');
    }
    case 'clear-samples': {
      if (!confirm('예시 기록과 컬러, 디자인을 모두 지울까요? 직접 남긴 것은 그대로 있어요.')) return;
      const all = await Promise.all(['records', 'colors', 'wishes'].map(async s => [s, (await getAll(s)).filter(x => x.sample)]));
      await change(s => all.forEach(([name, list]) => removeItems(s, name, list)));
      return route();
    }
    case 'cal-day': cal.date = key; return drawMonth();
    case 'cal-move': {
      const [y, m] = cal.month.split('-').map(Number);
      cal.month = ymd(new Date(y, m - 1 + Number(key), 1)).slice(0, 7);
      drawMonth();
      return $app.querySelector(`[data-action=cal-move][data-key="${key}"]`).focus();
    }
    case 'box-brand': boxBrand = key; return applyBrand();
    case 'find-color': find.color = find.color === key ? null : key || null; return applyFind();
    case 'find-clear': find.q = ''; find.color = null; $('q').value = ''; return applyFind();
    case 'see-color':
      if (form?.dirty && !confirm('저장하지 않은 내용이 있어요. 나갈까요?')) return;
      find.q = ''; find.color = key;
      return go('#/gallery');
    case 'pick-color': {
      form.dirty = true;
      if (!form.picked.delete(id)) form.picked.add(id);
      return el.setAttribute('aria-pressed', form.picked.has(id));
    }
    case 'add-color': form.dirty = true; return addColorRow().querySelector('.input').focus();
    case 'remove-color': form.dirty = true; return el.closest('.color-row').remove();
    case 'remove-photo': {
      const p = form.photos.find(x => x.id === id);
      form.photos = form.photos.filter(x => x !== p);
      if (!p.isNew) form.removed.push(id);
      form.dirty = true;
      return drawPhotos();
    }
    case 'wear-clear': return saveWear(true);
    case 'box-import': return importColors();
    case 'year-save': return yearImage && download(yearImage, `네일_${el.dataset.year}.jpg`);
    case 'backup': return doBackup(el);
  }
});
document.addEventListener('change', e => {
  const files = [...(e.target.files || [])];
  if (!files.length) return;
  if (e.target.id === 'file') addFiles(files);
  if (e.target.id === 'restore') { e.target.value = ''; doRestore(files[0]); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { find.q = e.target.value; applyFind(); }
  if (form) form.dirty = true;
});
const SUBMIT = { record: saveRecordForm, wear: () => saveWear(false), color: saveColorForm, wish: saveWishForm };
document.addEventListener('submit', e => { e.preventDefault(); SUBMIT[e.target.dataset.submit]?.(); });
window.addEventListener('beforeunload', e => { if (form?.dirty) e.preventDefault(); });

/* ===== 시작 ===== */
(async () => {
  if (navigator.storage?.persist) navigator.storage.persist(); // 브라우저가 임의로 지우지 않도록 요청
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  try { await setupSamples(); } catch (e) { console.error(e); }
  route();
})();
