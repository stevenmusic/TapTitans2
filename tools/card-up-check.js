#!/usr/bin/env node
/* 「建議先升級」的檢查（不連外網，用合成的玩家和場次）。用法：node tools/card-up-check.js */
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(); try {
    const p = await b.newPage(), origin = 'http://localhost';
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === origin && /^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(u.pathname) ? r.fulfill({ path: path.join(__dirname, '..', u.pathname) }) : r.abort(); });
    await p.goto(origin + '/index.html');
    const bad = await p.evaluate(async () => {
      const bad = [], ok = (n, c, x) => { if (!c) bad.push(n + (x === undefined ? '' : '：' + JSON.stringify(x))); };
      crystalSkills = await (await fetch('raid-sim/skills.json')).json();
      const of = (cat) => Object.keys(crystalSkills).filter(id => crystalSkills[id].cat === cat && !CARD_UPGRADE_EXCLUDE.has(id)), B = of('Burst'), A = of('Affliction'), S = of('Support');
      // 爆裂場用前面的爆裂卡、苦痛場用前面的苦痛卡；越前面越常用
      const rec = (buff, day, main) => ({ startedAt: '2026-11-' + day, buffType: buff, attacks: Array.from({ length: 330 }, (_, i) => [0, 'x', 1, 0, [main[Math.floor(i % 66 / 6)], S[i % 11], i % 2 ? 'SandsOfTime' : S[11]]]) });
      attackCacheRecords = [rec('burstDamage', '01', B), rec('afflictionChance', '02', A), rec(null, '03', A)]; attackCacheVersion++;
      const U = cardUpUse(); ok('沒有加成類型的場次不算', Object.keys(U).join() === 'burst,torment', Object.keys(U));
      const mk = (code, lvs, L) => { const cards = Object.keys(crystalSkills).map(id => ({ skill_name: id, level: lvs[id] || 30 })); return { player_code: code, name: code, total_card_level: 1500, equipment_set: Object.keys(CRYSTAL_SLOT_SETS), cards, boosted_cards: ['Burst', 'Affliction', 'Support'].flatMap(c => [0, 1, 2].map(k => ({ category: c, slot_number: k, skill_name: 'x' + c + k, boost_level: 30 }))) }; };
      const run = (lvs, sel) => { const q = mk('P' + Math.random(), lvs || {}); raidClanData = { at: 1, byCode: new Map([[q.player_code, { raw: q }]]) }; return cardUpFor(q, sel); };
      const list = cardUpList(U.burst.use, Object.fromEntries(Object.keys(crystalSkills).map(x => [x, 30])), 'Burst', 3); ok('爆裂場的爆裂卡取 6＋3 張', list.length === 9 && list.every((x, i) => x === B[i]), list);
      const base = run({}, 'burst'); ok('爆裂場不會推薦沒人帶的苦痛卡', !base.some(x => A.includes(x.id))); ok('不推薦時間之沙、強酸侵蝕', !base.some(x => CARD_UPGRADE_EXCLUDE.has(x.id)));
      ok('只推薦 6＋n 裡的卡', base.filter(x => B.includes(x.id)).every(x => list.includes(x.id)));
      ok('目標都是下一個整數等級', base.every(x => x.T % 10 === 0 && x.T > x.L && x.T - x.L <= 10));
      ok('照 C/P 由高到低', base.every((x, i) => !i || base[i - 1].cp >= x.cp));
      // 同一張卡 39 級（差 1 級就到整數）C/P 要比 31 級高
      const cp = (l) => { const x = run(Object.fromEntries([...B.map(id => [id, 60]), [B[0], l]]), 'burst').find(x => x.id === B[0]); return x ? x.cp : 0; };
      const hi = (l) => run({ [B[0]]: l }, 'burst').find(x => x.id === B[0]); ok('39→40 的 C/P 比 31→40 高', hi(39).cp > hi(31).cp, [hi(39).cp, hi(31).cp]);
      ok('整數等級的那一級跳比較多', (() => { const a = crystalSkills[B[0]].a; return a[49] / a[48] > (a[48] / a[47]) * 1.005; })());
      // 水晶已經補到 60 級的常用卡，自己升到 40 沒有用
      ok('水晶已補上的卡不推薦', cp(35) === 0, cp(35));
      // 要放水晶的 n 張完全不列入建議，每類剩 6 張自己升
      for (const sel of ['burst', 'torment', 'all']) for (let q = 0; q < 40; q++) { const r = run(Object.fromEntries(Object.keys(crystalSkills).map((id, i) => [id, 25 + (i * 37 + q * 13) % 40])), sel); ok(sel + ' 放水晶的卡還是被建議', !r.some(x => r.crystal.includes(x.id)), r.crystal); if (sel === 'burst') { ok('水晶張數不對', r.crystal.filter(x => B.includes(x)).length === 3, r.crystal); ok('自己升的超過 6 張', r.filter(x => B.includes(x.id)).length <= 6); } }
      ok('推估費用跟官方資料差 5% 以內', [[20, 28, 2168], [20, 33, 3908], [16, 20, 858]].every(([a, b, t]) => Math.abs(cardUpCost(a, b) / t - 1) < 0.05), [cardUpCost(20, 28), cardUpCost(20, 33), cardUpCost(16, 20)]);
      return bad; });
    bad.forEach(x => console.log('✗ ' + x)); console.log(bad.length ? '✗ 有錯誤' : '✓ 建議先升級規則正確'); process.exitCode = bad.length ? 1 : 0;
  } finally { await b.close(); }
})().catch(e => { console.error('✗', e); process.exit(1); });
