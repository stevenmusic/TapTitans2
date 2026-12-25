/* 把 TapTitans2 算好的滾動校正、牌組使用次數寫進 relax、beef（那兩站刀數少，直接用這份）。
   用法：三個 repo 並排，node tools/export-shared-cal.js；只寫卡片／牌組／點擊的彙總係數，和打過 3 次以上的牌組次數，不含玩家資料。
   每週上傳新的 seed 之後也要跑：本週和最新的 seed 會寫到兩站的 data/raid-seeds.json（那兩站的伺服器沒有 seed）。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
if (!isMainThread) {   // 重算舊場次的刀（用現在的模擬器）
  const RaidSim = require('../raid-sim/raidsim.js'); RaidSim.init(require('../raid-sim/skills.json'));
  const { P, jobs, runs } = workerData;
  parentPort.postMessage(jobs.map(j => { try { const m = RaidSim.simMean(j.opt, runs, P); return { i: j.i, t: m.tap, by: m.by, exp: m.total }; } catch (e) { return { i: j.i, err: e.message }; } }));
  return;
}
const simAll = async (P, jobs, runs) => { const n = Math.max(1, Math.min(4, os.cpus().length)), parts = Array.from({ length: n }, (_, k) => jobs.filter((_, i) => i % n === k));
  return (await Promise.all(parts.map(x => new Promise((ok, ng) => { const w = new Worker(__filename, { workerData: { P, jobs: x, runs } }); w.on('message', ok); w.on('error', ng); })))).flat(); };
const PER_SESSION = Number(process.env.PER_SESSION) || 500, RUNS = Number(process.env.RUNS) || 30;
/* 八種場次加成各一份校正。hits：[{ ses, buff, k, who, T, D, cd, t, by, noTotem }]（t、by＝現在的模擬器、沒校正的應打）
   配方（13 場、每次留一場當考題，其他場次來校正，差超過 5% 的刀：不修正 31.5%、只用同加成 25.3%、全部場次加權 23～24%）：
   全部場次一起算，同加成權重 2 倍，離現在每 15 天減半；卡片修正每組牌最多 3 票（一組牌打很多次，不會把它的偏差帶給用同一張卡的其他牌組） */
const BUFFS = ['burstDamage', 'burstChance', 'afflictionDamage', 'afflictionChance', 'afflictionDuration', 'support', 'timeBoost', 'allDamage', 'none'];
function fitAll(hits, tapNow) {
  const med = a => { a = a.slice().sort((x, y) => x - y); return a[a.length >> 1]; }, sum = v => v.reduce((t, x) => t + x[1], 0), r4 = x => Math.round(x * 1e4) / 1e4;
  const wm = v => { v = v.slice().sort((a, b) => a[0] - b[0]); const W = sum(v); let c = 0; for (const x of v) { c += x[1]; if (c >= W / 2) return x[0]; } };
  const mid = v => v.length > 3 ? wm(v) : v.reduce((t, x) => t + x[0] * x[1], 0) / sum(v);
  const post = (v, tau, sig) => { const W = sum(v); return Math.max(-0.2, Math.min(0.2, mid(v) * W / (W + (sig / tau) ** 2))); };
  const by = {}; hits.forEach(h => (by[h.ses] = by[h.ses] || []).push(h));
  for (const R of Object.values(by)) {   // 整場基準＋每個人的整體強度：用點擊量出來先扣掉（場次加成不影響點擊；舊場次的士氣、研究也在這裡對齊）
    const m = med(R.map(h => h.T / h.t)), pp = {}; R.forEach(h => { if (h.noTotem) (pp[h.who] = pp[h.who] || []).push(h.T / h.t / m); });
    R.forEach(h => { const v = pp[h.who]; h.f = m / tapNow * (v ? Math.exp(Math.log(med(v)) * v.length / (v.length + 1)) : 1); });
  }
  const newest = Math.max(...Object.keys(by).map(Date.parse)), out = {};
  for (const B of BUFFS) {
    const w = h => (h.buff === B ? 2 : 1) * 0.5 ** ((newest - Date.parse(h.ses)) / 864e5 / 15), cv = {}, dv = {}, card = {}, deck = {}, C = {}, D = {}, r3 = v => [Math.round(mid(v) * 1e3) / 1e3, Math.round(sum(v) * 100) / 100];
    hits.forEach(h => { for (const c in h.by) { const x = h.by[c] * h.f; if (x > 2e7 && (h.cd || {})[c] > 0) { const q = cv[c] = cv[c] || {}; (q[h.k] = q[h.k] || []).push([Math.log(h.cd[c] / x), w(h)]); } } });
    for (const c in cv) { const v = Object.values(cv[c]).map(v => [mid(v), Math.min(3, sum(v))]); card[c] = post(v, 0.05, 0.08); C[c] = r3(v); }
    hits.forEach(h => { const e = h.f * (h.t * tapNow + Object.entries(h.by).reduce((t, [c, x]) => t + x * Math.exp(card[c] || 0), 0)); (dv[h.k] = dv[h.k] || []).push([Math.log(h.D / e), w(h)]); });
    for (const k in dv) { D[k] = r3(dv[k]); const x = post(dv[k], 0.05, 0.06); if (Math.abs(x) >= 0.005) deck[k] = r4(Math.exp(x)); }
    out[B] = { card: Object.fromEntries(Object.entries(card).map(([c, x]) => [c, r4(Math.exp(x))])), deck, C, D };
  }
  return out;
}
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
    await p.exposeFunction('nodeSimAll', async (P, jobs) => { const t0 = Date.now(), r = await simAll(P, jobs, RUNS); console.log(`重算 ${jobs.length} 刀，${Math.round((Date.now() - t0) / 1000)} 秒，失敗 ${r.filter(x => x.err).length}`, r.find(x => x.err)?.err || ''); return r; });
    const cal = await p.evaluate(async (PER_SESSION) => {
      await raidSimLoad(); await raidSimLoadDeckList(); if (raidDeckRefresh) await raidDeckRefresh;
      const uses = raidDeckUsesMap(); if (uses.size < 50) return null;
      const r = v => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(r) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r(x)])) : v;
      /* 突襲等級 → 整體修正：公式在高等級會多算。這裡每個人有自己的整體強度（ptau）吸收掉，那兩站沒有，所以只匯出等級的趨勢（ln 修正 ＝ a ＋ b × ln(等級/1400)） */
      const lvOf = ptau => {
        const q = Object.entries(ptau || {}).map(([code, f]) => { const v = raidClanData && raidClanData.byCode.get(code); return [v ? Number(v.raw.player_raid_level) || 0 : 0, f]; }).filter(x => x[0] > 0 && x[1] > 0).map(([l, f]) => [Math.log(l / 1400), Math.log(f)]);
        if (q.length < 20) return null;
        const mx = q.reduce((t, x) => t + x[0], 0) / q.length, my = q.reduce((t, x) => t + x[1], 0) / q.length, bb = q.reduce((t, x) => t + (x[0] - mx) * (x[1] - my), 0) / q.reduce((t, x) => t + (x[0] - mx) ** 2, 0);
        return r([my - bb * mx, bb]);
      };
      const pack = c => c && Object.keys(c.card).length ? { card: r(c.card), deck: r(c.deck), tap: r(c.tap), sup: r(c.sup), pair: r(c.pair), spread: r(c.spread), lv: lvOf(c.ptau) } : null;
      const SS = serverSessionsSummary, now = pack(raidDeckCalCompute()); if (!now || !now.lv) return null;
      const picked = SS.filter((x, i) => i > 0 && x.startedAt > '2026-10-28' && (x.attackCount || 0) >= 300).slice(0, 16);   // 10/28 之後才有存出刀前的盤面
      for (let t = 0; t < 4; t++) { const miss = picked.filter(x => !(sessionAttacksCache.get(x.startedAt) || []).length); if (!miss.length) break; for (let i = 0; i < miss.length; i += 4) await Promise.all(miss.slice(i, i + 4).map(x => ensureSessionAttacksLoaded(x.startedAt).catch(() => null))); }
      const lost = picked.filter(x => !(sessionAttacksCache.get(x.startedAt) || []).length); if (lost.length) throw Error('這幾場載不到，沒有更新：' + lost.map(x => x.startedAt.slice(0, 10)).join('、'));
      /* 舊場次的應打是當時的模擬器算的，基準跟現在不同：用伺服器存的「出刀前盤面」拿現在的模擬器重算。
         士氣、研究、突襲等級只有現在的，所以整場再乘一個倍數，讓點擊的實際÷應打跟最近一場一樣（場次加成不影響點擊） */
      const LOCS = ['Head', 'ChestUpper', 'ArmUpperLeft', 'ArmUpperRight', 'HandLeft', 'HandRight', 'LegUpperLeft', 'LegUpperRight'];
      const P0 = await raidSimLoad(), env0 = await raidSimEnv(), ctx = ((await (await fetch(RAID_DEFAULT_RELAY_URL + '/attack-context')).json()).ctx) || {}, jobs = [], meta = [];
      const hitOf = (a, ses) => ({ ses: ses.startedAt, buff: sessionBuffFor(ses) || 'none', k: raidDeckKeyOf(a.cards), who: a.playerCode, ts: Date.parse(a.attackDatetime) || Number(a.ts) || 0, T: a.tapDamage, D: a.totalDamage, cd: a.cardDamage, noTotem: !a.cards.some(c => c.name === 'TotemFairySkill') });
      for (const ses of picked) { let n = 0;
        for (const a of (sessionAttacksCache.get(ses.startedAt) || []).slice().sort((x, y) => (y.attackDatetime || '').localeCompare(x.attackDatetime || ''))) {
          if (n >= PER_SESSION) break; if (!a || a.placeholder || !a.cards || a.cards.length !== 3 || !(a.totalDamage > 0) || !(a.parts || []).length) continue;
          const v = raidClanData.byCode.get(a.playerCode); if (!v) continue;
          const key = raidSimExpKey(a), sx = raidSimExpMap.get(key), cx = ctx[`${a.attackDatetime || a.ts}_${a.player}`], board = {}; let curse = null, hpSim = null, decay, miss = null;
          if (sx && sx.b) {
            LOCS.forEach((l, i) => { const ch = sx.b[i]; board[l] = ch === 'X' || ch === 'x' ? { layer: 'banned', cursed: ch === 'x', under: raidBannedUnder(sx.u, i) } : ch === 'A' || ch === 'a' ? { layer: 'armor', cursed: ch === 'a' } : ch === 'B' ? { layer: 'body' } : { layer: 'skeleton' }; });
            curse = sx.c ? { type: sx.c[0], per: sx.c[1] } : null; miss = raidMissOfAttack(sx.ms); decay = raidDecayHistory(sx.h, sx.ha);
            const arm = {}; a.parts.forEach(q => { if (q.layer === 'armor') arm[q.part] = (arm[q.part] || 0) + (Number(q.damage) || 0); });
            if (sx.h && sx.ha) hpSim = raidHpSimOf(LOCS, k => Math.max((Number(sx.ha[LOCS.indexOf(k)]) || 0) * 1e6, arm[k] || 0), k => Math.max(0, (Number(sx.h[LOCS.indexOf(k)]) || 0) - (Number(sx.ha[LOCS.indexOf(k)]) || 0)) * 1e6, LOCS.filter(k => board[k].layer === 'banned'));
          } else if (cx && cx.layers) {
            const cur = new Set(cx.cursedParts || []); LOCS.forEach(l => { const y = cx.layers[l]; board[l] = y === 'armor' ? { layer: 'armor', cursed: cur.has(l) } : { layer: y || 'skeleton', cursed: false }; });
            const c0 = (cx.curse || [])[0]; curse = c0 && c0.type ? { type: c0.type, per: c0.amount } : null; decay = {};
          } else continue;
          a.parts.forEach(q => { if (q && board[q.part] && q.layer === 'armor' && board[q.part].layer === 'body') board[q.part] = { layer: 'armor', cursed: false }; });
          const env = { ...(await raidSimEnvForAttack(env0, a)), board, curse, mirror: a.cycle >= 2 ? 0.35 : 0, hpSim, decayHistory: decay, miss };
          const me = raidSimPlayer(v, env0.morale, {}, { boss: a.boss, rl: a.raidLevel, realLoyalty: true }); a.cards.forEach(c => { me.lv[c.name] = Number(c.level) || me.lv[c.name] || 1; }); me.fromAttack = true;
          const tg = raidAttackTargets(a, null); if (!tg.length) continue;
          jobs.push({ i: meta.length, opt: { ...raidSimBase(env, me, a.cards.map(c => c.name)), targets: tg, replayParts: a.parts, seed: 0.999 } }); meta.push(hitOf(a, ses)); n++;
        } }
      const res = await window.nodeSimAll({ ...P0, k: raidCardKBase || P0.k, deckK: {}, tapK: 1, bg: undefined }, jobs);
      const hits = res.filter(r => !r.err && r.t > 0).map(r => ({ ...meta[r.i], t: r.t, by: r.by }));
      (serverAttackLogCache || []).forEach(a => { const sx = a && a.raidStartedAt === SS[0].startedAt && a.cards && a.cards.length === 3 && raidSimExpMap.get(raidSimExpKey(a)); if (sx && sx.by && sx.t > 0 && a.totalDamage > 0) hits.push({ ...hitOf(a, SS[0]), t: sx.t, by: sx.by }); });
      const out = { from: SS[0].startedAt.slice(0, 10), tap: now.tap, lv: now.lv, spread: now.spread, hits,
        decks: Object.fromEntries([...uses].filter(([, n]) => n >= RAID_SIM_MIN_USES).sort((a, b) => b[1] - a[1])) };
      out.seeds = [];
      for (const q of ['?at=' + new Date().toISOString(), '']) { const x = await fetch(guildAuth.origin + '/raid-seed' + q), sd = x.ok ? (await x.json()).seed : null; if (sd && !out.seeds.some(y => y.valid_from === sd.valid_from)) out.seeds.push(sd); }
      await fetch(guildAuth.origin + '/auth/logout', { method: 'POST' }).catch(() => {}); return out;
    }, PER_SESSION);
    if (!cal || cal.hits.length < 1000) throw Error('TapTitans2 校正算不出來，沒有更新');
    const hits = cal.hits; delete cal.hits; if (process.env.SKIP_LATEST) { const last = hits.map(h => h.ses).sort().pop(); for (let i = hits.length; i--;) if (hits[i].ses === last) hits.splice(i, 1); }   // 驗證用：底不含最近一場
    cal.by = fitAll(hits, cal.tap);
    /* TapTitans2 自己的底：只存偏差和份量，網頁再跟這場的刀合在一起算 */
    const names = f => [...new Set(Object.values(cal.by).flatMap(c => Object.keys(c[f])))].sort(), cards = names('C'), dk = names('D');
    const own = { at: Math.max(...hits.map(h => h.ts || 0)), cards, decks: dk, by: Object.fromEntries(Object.entries(cal.by).map(([b, c]) => [b, { C: cards.map(x => c.C[x] || [0, 0]), D: dk.map(x => c.D[x] || [0, 0]) }])) };
    Object.values(cal.by).forEach(c => { delete c.C; delete c.D; });
    if (!process.argv[2] || process.env.OWN) { const f = path.join(process.env.OWN || ROOT, 'index.html'), s = fs.readFileSync(f, 'utf8'), re = /const RAID_BUFF_CAL = .*;/g; if ((s.match(re) || []).length !== 1) throw Error('找不到 RAID_BUFF_CAL'); fs.writeFileSync(f, s.replace(re, () => `const RAID_BUFF_CAL = ${JSON.stringify(own)};`)); }
    const seeds = cal.seeds; delete cal.seeds;
    if (!seeds.length) throw Error('TapTitans2 沒有 seed，沒有更新');
    if (process.argv[2]) { fs.writeFileSync(process.argv[2], JSON.stringify(cal)); console.log('只輸出到', process.argv[2]); } else for (const name of ['relax', 'beef']) {
      fs.writeFileSync(path.join(ROOT, '..', name, 'data/raid-seeds.json'), JSON.stringify(seeds));
      const f = path.join(ROOT, '..', name, 'index.html'), s = fs.readFileSync(f, 'utf8'), re = /const RAID_SHARED_CAL = .*;/g;
      if ((s.match(re) || []).length !== 1) throw Error(name + ' 找不到 RAID_SHARED_CAL');
      fs.writeFileSync(f, s.replace(re, () => `const RAID_SHARED_CAL = ${JSON.stringify(cal)};`));
    }
    const perBuff = {}; hits.forEach(h => { perBuff[h.buff] = (perBuff[h.buff] || 0) + 1; });
    console.log(JSON.stringify({ from: cal.from, 刀數: perBuff, 牌組: Object.fromEntries(Object.entries(cal.by).map(([b, c]) => [b, Object.keys(c.deck).length])), decks: Object.keys(cal.decks).length, seeds: seeds.map(x => x.valid_from.slice(0, 10)) }));
  } finally { await b.close(); srv.close(); }
}); process.on('unhandledRejection', e => { console.error(e.message); process.exit(1); });
