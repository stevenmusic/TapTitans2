#!/usr/bin/env node
/* 配卡%：改版後舊結果沿用的檢查（不連外網，用合成的刀）。用法：node tools/pick-reuse-check.js */
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(); try {
    const p = await b.newPage(), origin = 'http://localhost';
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === origin && /^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(u.pathname) ? r.fulfill({ path: path.join(__dirname, '..', u.pathname) }) : r.abort(); });
    await p.goto(origin + '/index.html');
    const bad = await p.evaluate(async () => {
      const bad = [], ok = (n, c, x) => { if (!c) bad.push(n + (x === undefined ? '' : '：' + JSON.stringify(x))); }, V = RAID_SIM_PICK_VER, O = RAID_SIM_PICK_PREV;
      let n = 0; const sa = '2026-12-01T00:00:00Z', mk = (who, simB, simH, simHA) => ({ ts: 1e12 + ++n, raidStartedAt: sa, player: who, playerCode: who, cycle: 1, simB, simH, simHA, parts: [], cards: [{ name: 'Fuse' }] });
      // 全盔甲：新規則沒作用 → 直接升版；頭只剩 2B 肉、四肢甲肉 6B → 有作用，留著舊的
      const same = mk('A', 'AAAAAAXX', [9000, 9000, 6000, 6000, 6000, 6000, 0, 0], [5000, 5000, 3000, 3000, 3000, 3000, 0, 0]), diff = mk('B', 'BASSAAXX', [2000, 9000, 0, 0, 6000, 6000, 0, 0], [0, 5000, 0, 0, 3000, 3000, 0, 0]), miss = mk('C', 'AAAAAAXX', same.simH, same.simHA), v15 = mk('D', 'AAAAAAXX', same.simH, same.simHA);
      serverAttackLogCache = [same, diff, miss, v15]; serverSessionsSummary = [{ startedAt: sa }]; raidSimPickStore = {};
      const put = (a, ver) => { raidSimPickStore[raidSimExpKey(a)] = { v: 100, o: 90, x: 80, t: 1, ver }; }; put(same, O); put(diff, O); put(v15, O - 1);
      ok('沒影響的升成新版', raidPickStored(same).ver === V); ok('有影響的留舊版', raidPickStored(diff).ver === O && raidPickUsable(raidPickStored(diff))); ok('更舊的不能用', !raidPickUsable(raidPickStored(v15))); ok('沒算過', raidPickStored(miss) === null);
      // 背景順序：先只補缺的（C、D），補完才重算舊的（B）；A 不用算
      const row = (a) => ({ identity: a.player, player: a.player, playRatio: 1, attacks: [a] }); raidLogLastRanked = [row(diff), row(same), row(miss), row(v15)];
      document.body.insertAdjacentHTML('afterbegin', '<div id="t-vis">x</div>'); document.getElementById('raid-log-query-result').remove(); const e = document.getElementById('t-vis'); e.id = 'raid-log-query-result'; e.style.display = 'block'; e.style.position = 'fixed'; Object.defineProperty(e, 'offsetParent', { value: document.body });
      const calls = [], posted = {}; kvGet = async () => null; kvSet = async (k, v) => { Object.assign(posted, v); }; window.setTimeout = ((f) => (g, ms, ...a) => f(g, Math.min(ms || 0, 5), ...a))(window.setTimeout);
      const real = raidSimPickRun; raidSimPickRun = async (id, auto, only) => { calls.push(id + (only ? '補' : '全')); const a = serverAttackLogCache.find(x => x.player === id); if (id !== 'D') put(a, V); };   // D 假裝算不出來
      raidLogDemoActive = false; raidSimPickAutoBusy = false; for (let i = 0; i < 4; i++) { raidSimPickAutoAt = 0; await raidSimPickAuto(); await new Promise(r => setTimeout(r, 60)); while (raidSimPickAutoBusy) await new Promise(r => setTimeout(r, 5)); }
      const cp = calls.slice(0, 2).sort().join(), iB = calls.indexOf('B全'); ok('先補沒數字的', cp === 'C補,D補', calls); ok('算不出來的人不會卡住舊的重算', iB >= 2, calls); ok('沒影響的人不重算', !calls.some(x => x[0] === 'A'), calls);
      ok('升版的也存回伺服器', posted[raidSimExpKey(same)] && posted[raidSimExpKey(same)].ver === V, Object.keys(posted));
      // 舊網頁用舊版整批覆蓋同名的刀：新版那份（p|）還在，讀回來要是新版；自己也不能蓋掉更新版的
      { const k = raidSimExpKey(same), srv = JSON.parse(JSON.stringify(posted)); srv[k] = { v: 1, o: 1, x: 1, ver: 14 }; const got = new Map(raidPickRemoteList(srv, new Set([k]))).get(k); ok('被舊網頁覆蓋後還讀得到新版', got && got.ver === V && got.v === 100, got);
        const hi = { v: 7, o: 7, x: 7, ver: V + 1 }, saved = {}; kvGet = async () => ({ [k]: { ...hi }, ['p|' + k]: { ...hi } }); kvSet = async (q, v) => { Object.assign(saved, v); }; put(diff, O); raidLogLastRanked = [row(diff)]; raidSimPickRemoteAt = Date.now(); raidSimPickAutoAt = 0; await raidSimPickAuto();
        ok('不能蓋掉更新版的', saved['p|' + k] && saved['p|' + k].ver === V + 1 && saved[k].ver === V + 1, saved); }
      raidSimPickRun = real; return bad; });
    bad.forEach(x => console.log('✗ ' + x)); console.log(bad.length ? '✗ 有錯誤' : '✓ 配卡舊結果沿用正確'); process.exitCode = bad.length ? 1 : 0;
  } finally { await b.close(); }
})().catch(e => { console.error('✗', e); process.exit(1); });
