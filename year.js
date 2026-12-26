'use strict';
/* 한 해 모아보기: 그 해 기록의 첫 사진을 한 장으로 모은다. */
function topColors(records) {
  const m = new Map();
  for (const r of records) for (const c of r.colors) {
    const k = colorKey(c), x = m.get(k) || { ...c, key: k, n: 0 };
    x.n++;
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

/** 재료마다 평균 며칠 갔는지. 지운 날을 적은 기록만 센다. */
function wearByMaterial(records) {
  const m = new Map();
  for (const r of records) {
    if (wearDays(r) == null) continue;
    const names = new Map(r.materials.split(/[,\n]/).map(t => t.trim()).filter(Boolean).map(t => [norm(t), t]));
    for (const [k, name] of names) {
      const x = m.get(k) || { name, sum: 0, n: 0 };
      x.sum += wearDays(r); x.n++;
      m.set(k, x);
    }
  }
  return [...m.values()].map(x => ({ ...x, avg: Math.round(x.sum / x.n) })).sort((a, b) => b.avg - a.avg || b.n - a.n);
}

async function drawYear(year, records) {
  const W = 1080, gap = 12, side = 48, n = records.length;
  const cols = n === 1 ? 1 : n <= 4 ? 2 : n <= 12 ? 3 : n <= 30 ? 4 : 6;
  const cell = (W - side * 2 - gap * (cols - 1)) / cols, rows = Math.ceil(n / cols), top = 190;
  const colors = topColors(records).slice(0, 5);
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = W; c.height = Math.round(top + rows * (cell + gap) + (colors.length ? 190 : 40));
  const font = '"Gowun Dodum", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  const title = '"Nanum Myeongjo", serif';
  await Promise.all([document.fonts.load(`700 64px ${title}`, '년 네일'), document.fonts.load(`34px ${font}`, '번')]).catch(() => {}); // 글꼴이 준비된 뒤에 그린다
  g.fillStyle = '#fbf9f3'; g.fillRect(0, 0, W, c.height);
  g.fillStyle = '#1b1c19'; g.font = `700 64px ${title}`; g.fillText(`${year}년 네일`, side, 112);
  g.fillStyle = '#564338'; g.font = `34px ${font}`; g.textAlign = 'right'; g.fillText(`${n}번`, W - side, 112); g.textAlign = 'left';
  for (let i = 0; i < n; i++) {
    const x = side + (i % cols) * (cell + gap), y = top + Math.floor(i / cols) * (cell + gap);
    g.save(); g.beginPath(); g.roundRect(x, y, cell, cell, 28); g.clip();
    g.fillStyle = '#f0eee8'; g.fillRect(x, y, cell, cell);
    const p = await getOne('photos', records[i].photos[0]);
    if (p) {
      try {
        const b = await createImageBitmap(p.blob), s = Math.min(b.width, b.height);
        g.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, x, y, cell, cell);
        b.close();
      } catch { /* 열 수 없는 사진은 빈칸으로 둔다 */ }
    }
    g.restore();
  }
  const w = (W - side * 2) / 5, y = c.height - 150;
  colors.forEach((x, i) => {
    g.beginPath(); g.arc(side + i * w + 30, y + 32, 30, 0, 7);
    g.fillStyle = x.hex; g.fill(); g.strokeStyle = 'rgba(86,67,56,.3)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#1b1c19'; g.font = `26px ${font}`;
    let name = x.name || '이름 없음';
    while (name.length > 1 && g.measureText(name).width > w - 16) name = name.replace(/…?$/, '').slice(0, -1) + '…';
    g.fillText(name, side + i * w, y + 104);
  });
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
}
