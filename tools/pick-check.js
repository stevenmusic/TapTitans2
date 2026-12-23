#!/usr/bin/env node
/* 配卡% 準不準的檢查：假設每個人「完全照推薦打」，配卡% 應該接近 100%。改推薦、校正、模擬器、配卡之後跑一次。
   用法：node tools/pick-check.js [人數，預設 8] [從第幾名開始，預設 0]
   拿真實攻擊紀錄最近打滿的一輪，每刀照當時的盤面、還沒用過的卡重新推薦，照著打（先打強的、先打弱的各一次），用網頁同一套算法算配卡%。
   全部人平均要在 97～103%、每個人兩種打法的平均要在 95～105%，部位% 不能超過 100%；實際部位的應打也要跟攻擊紀錄的應打一致；超出就以非 0 結束。 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), PORT = 9850 + Math.floor(Math.random() * 400), LIMIT = Number(process.argv[2]) || 8, FROM = Number(process.argv[3]) || 0;
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await chromium.launch(), p = await b.newPage(); p.setDefaultTimeout(0);
  await p.addInitScript((tauOff) => { window.RAID_SIM_WORKERS = 2; window.RAID_RECO_IDLE_OFF = true; if (tauOff) window.RAID_PLAYER_TAU_OFF = true; }, !!process.env.TAU_OFF);   // TAU_OFF=1：關掉個人整體強度比較   // 檢查時關掉閒置輪巡（會跟檢查搶同一個人的推薦）
  await p.route('**/*', r => { if (/cdn|googleapis|gstatic/.test(r.request().url())) return r.fulfill({ body: '' }); if (r.request().method() !== 'GET' && !['https://taptitans2.onrender.com/auth/login','https://taptitans2.onrender.com/auth/logout'].includes(r.request().url())) return r.abort(); r.continue(); });   // 只允許登入及讀取，不寫伺服器
  await p.goto(`http://localhost:${PORT}/index.html?z=${Date.now()}`); await p.waitForTimeout(25000);
  const out = await p.evaluate(async ({ LIMIT, FROM }) => {
    window.kvGet = async () => null; window.kvSet = async () => null; raidSimPickAuto = async () => {}; while (raidSimPickAutoBusy) await new Promise(r => setTimeout(r, 200));
    await raidSimExpLoad(); renderRaidLogQueryResult(); const ranked = raidLogLastRanked.slice(); renderRaidLogQueryResult = () => {}; renderRaidRecentAttacks = () => {};
    const pp = raidSimPickPool, own0 = raidPickOwn, res = []; let cap = null, call = null;
    raidSimPickPool = async (...a) => { const pool = a[3].map(o => ({ ...o })); const r = await pp(...a); cap = { P: a[0], env: a[1], me: a[2], pool }; return r; };
    raidPickOwn = async (...a) => { call = a; return own0(...a); };
    for (const r of ranked.filter(r => r && r.identity)) { if (res.length >= LIMIT) break;
      const by = new Map(); r.attacks.forEach(a => { if (!a.placeholder && a.simB) { const c = a.cycle || 0; by.has(c) || by.set(c, []); by.get(c).push(a); } });
      const cyc = [...by.entries()].filter(([, L]) => L.length === RAID_ATTACKS_PER_CYCLE).sort((x, y) => y[0] - x[0])[0]; if (!cyc) continue; if (FROM > 0) { FROM--; continue; }
      const L = cyc[1].slice().sort((a, b) => a.ts - b.ts), S = [], all = r.attacks, t0 = performance.now(), real = raidSimPlayer;
      // 一刀一刀算，等級仍照整場的紀錄
      const lv = new Map(); all.forEach(a => { if (!a.cards || a.cards.some(x => x.name === 'MagicPotion')) return; a.cards.forEach(c => lv.set(c.name, Math.max(lv.get(c.name) || 0, Number(c.level) || 0))); });
      raidSimPlayer = (...a) => { const m = real(...a); lv.forEach((l, c) => { if (m.lv[c]) m.lv[c] = l; }); return m; };
      for (const a of L) { const k = raidSimExpKey(a); delete raidSimPickStore[k]; cap = call = null; r.attacks = [a]; raidLogLastRanked = [r]; await raidSimPickRun(r.identity, true); const st = raidSimPickStore[k];
        if (cap && call && st && st.o > 0) S.push({ st, e: a.simExp, cap, plansOf: call[5], capOf: call[6] }); }
      r.attacks = all; raidSimPlayer = real; if (S.length < L.length) { res.push({ name: r.player, skip: L.length - S.length }); continue; }
      const sum = f => S.reduce((t, x) => t + f(x), 0), v = sum(x => x.st.v), follow = async (weak) => { const used = new Set(); let t = 0;
        for (let i = 0; i < S.length; i++) { const { cap: c, plansOf, capOf } = S[i], pk = (await pp(c.P, c.env, c.me, c.pool.filter(o => !o.cards.some(x => used.has(x))).map(o => ({ ...o })), S.length - i)).sort((x, y) => y.avg - x.avg), o = pk[weak ? pk.length - 1 : 0];
          if (!o) return NaN; o.cards.forEach(x => used.add(x)); t += (await own0(c.P, c.env, c.me, o.cards, o.tg, plansOf, capOf)).o; } return t / v; };
      res.push({ name: r.player, pick: sum(x => x.st.o) / v, part: sum(x => x.st.x) / sum(x => x.st.o), minPart: Math.min(...S.map(x => x.st.x / x.st.o)), rel: S.filter(x => x.e > 0).map(x => x.st.x / x.e), strong: await follow(false), weak: await follow(true), ms: performance.now() - t0 }); }
    return res;
  }, { LIMIT, FROM });
  await b.close(); srv.close();
  const pc = x => (x * 100).toFixed(1) + '%', ok = out.filter(x => !x.skip), bad = [];
  ok.forEach(x => { const m = (x.strong + x.weak) / 2; console.log(`${x.name}：配卡 ${pc(x.pick)}、部位 ${pc(x.part)}（最差一刀 ${pc(x.minPart)}）｜照推薦打：先強 ${pc(x.strong)}、先弱 ${pc(x.weak)}｜${(x.ms / 1000).toFixed(1)} 秒`);
    if (!(m >= 0.95 && m <= 1.05)) bad.push(`${x.name} 照推薦打卻是 ${pc(m)}`); if (!(x.part <= 1.0001)) bad.push(`${x.name} 部位% 超過 100%`); });
  out.filter(x => x.skip).forEach(x => console.log(`${x.name}：有 ${x.skip} 刀比不了，略過`));
  const avg = ok.reduce((t, x) => t + x.strong + x.weak, 0) / ok.length / 2; if (!(avg >= 0.97 && avg <= 1.03)) bad.push('照推薦打的平均是 ' + pc(avg));
  const rel = ok.flatMap(x => x.rel).sort((x, y) => x - y), md = rel[Math.floor(rel.length / 2)], off = rel.filter(x => Math.abs(x - 1) > 0.1).length;
  console.log(`實際部位的應打 ÷ 攻擊紀錄的應打：中位 ${pc(md)}，差 10% 以上 ${off}/${rel.length} 刀`); if (!(Math.abs(md - 1) <= 0.03 && off <= rel.length * 0.1)) bad.push('跟攻擊紀錄的應打對不上');
  bad.forEach(x => console.log('✗ ' + x)); console.log(bad.length ? '✗ 配卡% 不準' : `✓ 照推薦打平均 ${pc(avg)}（${ok.length} 人）`); process.exitCode = bad.length ? 1 : 0;
})().catch(e => { console.error('✗', e); process.exit(1); });
