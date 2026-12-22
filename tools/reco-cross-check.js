#!/usr/bin/env node
/* 交叉檢查所有場次：同一刀（同樣的牌、等級、部位、層別、剩血），攻擊紀錄的應打 vs 推薦／牌組頁那套算法，要一樣。
   用法：node tools/reco-cross-check.js [每場抽幾刀，預設 60]（只登入和讀取，不寫伺服器）
   每場照「點擊部位數 × 打盔甲／肉體／混合」平均抽樣。另外列出有幾刀的應打有進校正（推薦用的就是這份校正）。
   帳號資料是現在的（突襲等級、研究會變），所以每刀先除以點擊傷害的比值，只比算法。中位差超過 3% 就失敗。 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), PER = Number(process.argv[2]) || 60;
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
(async () => {
  await new Promise(r => srv.listen(0, r));
  const b = await chromium.launch(), p = await b.newPage(); p.setDefaultTimeout(0);
  await p.addInitScript(() => { window.RAID_SIM_WORKERS = 4; });
  await p.route('**/*', r => { const u = r.request().url(); if (/cdn|googleapis|gstatic/.test(u)) return r.fulfill({ body: '' });
    if (r.request().method() !== 'GET' && !/^https:\/\/taptitans2\.onrender\.com\/auth\/log(in|out)$/.test(u)) return r.abort(); r.continue(); });
  await p.goto(`http://localhost:${srv.address().port}/index.html`);
  await p.waitForFunction(() => serverSessionsSummary?.length && raidClanData && serverAttackLogCache?.length, null, { timeout: 60000 });
  const out = await p.evaluate(async PER => {
    const med = x => { x = x.slice().sort((a, b) => a - b); return x[x.length >> 1]; };
    raidSimExpAt = 0; await raidSimExpLoad(); for (let i = 0; i < 40 && raidSimExpMap.size < 1000; i++) await new Promise(r => setTimeout(r, 500));
    const P = await raidSimLoad(), LOCS = RAID_LOCS8;
    const snaps = new Map((await (await fetch(RAID_DEFAULT_RELAY_URL + '/raid-raw-snapshots?limit=20')).json()).snapshots.map(s => [s.startedAt, s.data]));
    const env0 = await raidSimEnv(), rows = [], groups = {}, worst = [];
    const sess = serverSessionsSummary.filter(s => snaps.has(s.startedAt));
    const logs = await Promise.all(sess.map(s => ensureSessionAttacksLoaded(s.startedAt)));
    raidDeckCalAt = 0; refreshRaidLogCalibration(); raidDeckCalApply(P);
    for (const [si, s] of sess.entries()) {
      const c = { n: 0, noSim: 0, stale: 0, use: 0 }, buckets = {};
      for (const a of logs[si]) {
        if (!a || a.placeholder || a.cards?.length !== 3) continue; c.n++;
        const sx = raidSimExpMap.get(raidSimExpKey(a));
        if (!sx?.by || !sx.ha) { c.noSim++; continue; }
        if (raidTargetMismatch(a, sx) || raidFuseStale(a, sx)) { c.stale++; continue; }
        c.use++;
        if (!raidClanData.byCode.get(a.playerCode)) continue;
        const lay = [...new Set(sx.tg.map(l => sx.b[LOCS.indexOf(l)].toUpperCase()))].join(''), kind = lay === 'A' ? '盔甲' : lay === 'B' ? '肉體' : '混合';
        const key = raidClickCount(a, sx) + '部位 ' + kind; (buckets[key] ||= []).push([a, sx, key]);
      }
      const bs = Object.values(buckets), pick = [];
      for (let i = 0; pick.length < PER && bs.some(x => x.length > i); i++) for (const x of bs) if (x[i] && pick.length < PER) pick.push(x[Math.floor(i * 7919) % x.length] || x[i]);
      const jobs = [], meta = [], data = snaps.get(s.startedAt);
      for (const [a, sx, key] of new Set(pick)) {
        const board = {}; LOCS.forEach((l, i) => { const ch = sx.b[i], up = ch.toUpperCase(); board[l] = up === 'X' ? { layer: 'banned', cursed: ch === 'x', under: raidBannedUnder(sx.u, i) } : up === 'A' ? { layer: 'armor', cursed: ch === 'a' } : { layer: up === 'B' ? 'body' : 'skeleton' }; });
        const hpAB = raidDecayHistory(sx.h, sx.ha), morale = Number(data.morale?.bonus_amount) || 0.3;
        // 推薦／牌組頁那一套：raidSimBase（含 logCal 校正）＋ raidSimDeck 用的 'f' 精算；只給點擊部位，沒有攻擊紀錄的重播資訊
        const env = { ...(await raidSimEnvForAttack(env0, a)), board, curse: sx.c ? { type: sx.c[0], per: sx.c[1] } : null, mirror: a.cycle >= 2 ? 0.35 : 0, hpSim: hpAB, decayHistory: hpAB, miss: raidMissOfAttack(sx.ms) };
        const v = raidClanData.byCode.get(a.playerCode), me = raidSimPlayer(v, morale, {}, { boss: a.boss, rl: a.raidLevel, realLoyalty: true });
        me.logWho = a.playerCode; me.baseTau = me.tau; const names = a.cards.map(x => x.name);
        a.cards.forEach(x => { me.lv[x.name] = Number(x.level) || 1; });
        const base = raidSimBase(env, me, names);
        base.deck = a.cards.map(x => [x.name, Number(x.level) || 1]);   // 紀錄的等級已含放大加成
        const dmg = {}; a.parts.forEach(q => { dmg[q.part] = (dmg[q.part] || 0) + q.damage; });
        const tgAll = raidAttackTargets(a, sx), top = Math.max(...tgAll.map(l => dmg[l] || 0)), tg = tgAll.filter(l => dmg[l] >= top * 0.25);
        const eb = raidCsExpBy.get(raidSimExpKey(a)); raidCsExpBy.set(raidSimExpKey(a), { t: sx.t || 0, b: sx.by });
        const log = raidExpAdjusted(a, sx.exp); if (!eb) raidCsExpBy.delete(raidSimExpKey(a));
        // 同一個人的點擊：紀錄當時 vs 現在帳號資料
        const raw = RaidSim.simMean({ ...base, logCal: undefined, targets: tg, seed: 0.999 }, 12, { ...P, k: raidCardKBase, tapK: 1, deckK: {} });
        jobs.push({ kind: 'f', base, o: { cards: names, tg, cap: sx.cap || 0 }, runs: 100 }); meta.push({ s: s.levelTier, key, log, drift: sx.t > 0 && raw.tap > 0 ? raw.tap / sx.t : 1, d: names.join('+'), who: a.player });
      }
      const res = await raidSimParallel({ ...P, fg: true }, jobs); const rs = [];
      (res || []).forEach((o, i) => { const m = meta[i], r = Math.min(o.raw / m.drift, o.cap || Infinity) / m.log; if (!Number.isFinite(r)) return; rs.push(r); (groups[m.key] ||= []).push(r); if (Math.abs(r - 1) > 0.12) worst.push([r, m.s, m.key, m.d]); });
      rows.push({ level: s.levelTier, buff: sessionBuffFor(s), ...c, compared: rs.length, med: rs.length ? med(rs) : null, err: rs.length ? med(rs.map(x => Math.abs(x - 1))) : null });
    }
    return { rows, groups: Object.entries(groups).sort().map(([k, x]) => [k, x.length, med(x), med(x.map(y => Math.abs(y - 1)))]), worst: worst.sort((x, y) => Math.abs(y[0] - 1) - Math.abs(x[0] - 1)).slice(0, 15), nWorst: worst.length };
  }, PER);
  const pc = x => x == null ? '—' : (x * 100).toFixed(1) + '%';
  console.log('場次（推薦算法 ÷ 攻擊紀錄應打）');
  out.rows.forEach(r => console.log(`  M-${r.level} ${r.buff || ''}：${r.n} 刀，應打可用 ${r.use}、待重算 ${r.stale}、沒有模擬 ${r.noSim}｜比對 ${r.compared} 刀 中位 ${pc(r.med)}、誤差中位 ${pc(r.err)}`));
  console.log('部位數 × 狀態'); out.groups.forEach(([k, n, m, e]) => console.log(`  ${k}：${n} 刀 中位 ${pc(m)}、誤差中位 ${pc(e)}`));
  console.log(`差 12% 以上 ${out.nWorst} 刀`); out.worst.forEach(x => console.log('  ' + pc(x[0]), 'M-' + x[1], x[2], x[3]));
  const bad = out.groups.filter(([, n, m]) => n >= 10 && Math.abs(m - 1) > 0.03);
  await p.evaluate(() => fetch(guildAuth.origin + '/auth/logout', { method: 'POST' }).catch(() => {}));
  await b.close(); srv.close(); if (bad.length) { console.log('✗ 不一致：' + bad.map(x => x[0]).join('、')); process.exitCode = 1; } else console.log('✓ 一致');
})().catch(e => { console.error(e); process.exit(2); });
