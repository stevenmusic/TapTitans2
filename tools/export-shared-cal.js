/* 把 TapTitans2 算好的滾動校正、牌組使用次數寫進 relax、beef（那兩站刀數少，直接用這份）。
   用法：三個 repo 並排，node tools/export-shared-cal.js；只寫卡片／牌組／點擊的彙總係數，和打過 3 次以上的牌組次數，不含玩家資料。
   每週上傳新的 seed 之後也要跑：本週和最新的 seed 會寫到兩站的 data/raid-seeds.json（那兩站的伺服器沒有 seed）。 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json' };
const srv = http.createServer((q, s) => {
  const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(s);
});
srv.listen(0, async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    await p.route('**/*', r => { const q = r.request(), u = q.url(); if (/cdn|googleapis|gstatic/.test(u)) return r.fulfill({ body: '' }); if (q.method() !== 'GET' && !/\/auth\/log(in|out)$/.test(u) && !u.includes('socket.io')) return r.abort(); return r.continue(); });
    await p.goto(`http://localhost:${srv.address().port}/index.html`);
    await p.waitForFunction(() => serverSessionsSummary.length && raidSimExpFullAt > 0 && serverSessionsSummary.slice(0, 2).every(s => sessionAttacksCache.has(s.startedAt)), null, { timeout: 45000 });
    const cal = await p.evaluate(async () => {
      await raidSimLoad(); await raidSimLoadDeckList(); if (raidDeckRefresh) await raidDeckRefresh;
      const uses = raidDeckUsesMap(); if (uses.size < 50) return null;
      const c = raidDeckCalCompute(); if (!c) return null;
      const r = v => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(r) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r(x)])) : v;
      const out = { from: serverSessionsSummary[0].startedAt.slice(0, 10), buff: serverSessionsSummary[0].buffType || null, card: r(c.card), deck: r(c.deck), tap: r(c.tap), sup: r(c.sup), pair: r(c.pair), spread: r(c.spread),
        decks: Object.fromEntries([...uses].filter(([, n]) => n >= RAID_SIM_MIN_USES).sort((a, b) => b[1] - a[1])) };
      /* 突襲等級 → 整體修正：公式在高等級會多算。這裡每個人有自己的整體強度（ptau）吸收掉，那兩站沒有，所以只匯出等級的趨勢（ln 修正 ＝ a ＋ b × ln(等級/1400)） */
      const q = Object.entries(c.ptau || {}).map(([code, f]) => { const v = raidClanData && raidClanData.byCode.get(code); return [v ? Number(v.raw.player_raid_level) || 0 : 0, f]; }).filter(x => x[0] > 0 && x[1] > 0).map(([l, f]) => [Math.log(l / 1400), Math.log(f)]);
      if (q.length < 20) return null;
      const mx = q.reduce((t, x) => t + x[0], 0) / q.length, my = q.reduce((t, x) => t + x[1], 0) / q.length, bb = q.reduce((t, x) => t + (x[0] - mx) * (x[1] - my), 0) / q.reduce((t, x) => t + (x[0] - mx) ** 2, 0);
      out.lv = r([my - bb * mx, bb]);
      out.seeds = [];
      for (const q of ['?at=' + new Date().toISOString(), '']) { const x = await fetch(guildAuth.origin + '/raid-seed' + q), sd = x.ok ? (await x.json()).seed : null; if (sd && !out.seeds.some(y => y.valid_from === sd.valid_from)) out.seeds.push(sd); }
      await fetch(guildAuth.origin + '/auth/logout', { method: 'POST' }).catch(() => {}); return out;
    });
    if (!cal || !Object.keys(cal.card).length) throw Error('TapTitans2 校正算不出來，沒有更新');
    const seeds = cal.seeds; delete cal.seeds;
    if (!seeds.length) throw Error('TapTitans2 沒有 seed，沒有更新');
    for (const name of ['relax', 'beef']) {
      fs.writeFileSync(path.join(ROOT, '..', name, 'data/raid-seeds.json'), JSON.stringify(seeds));
      const f = path.join(ROOT, '..', name, 'index.html'), s = fs.readFileSync(f, 'utf8'), re = /const RAID_SHARED_CAL = .*;/g;
      if ((s.match(re) || []).length !== 1) throw Error(name + ' 找不到 RAID_SHARED_CAL');
      fs.writeFileSync(f, s.replace(re, () => `const RAID_SHARED_CAL = ${JSON.stringify(cal)};`));
    }
    console.log(JSON.stringify({ ...cal, decks: Object.keys(cal.decks).length, seeds: seeds.map(x => x.valid_from.slice(0, 10)) }));
  } finally { await b.close(); srv.close(); }
}); process.on('unhandledRejection', e => { console.error(e.message); process.exit(1); });
