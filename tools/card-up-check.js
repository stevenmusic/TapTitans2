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
      const L6 = (lvs, c) => Object.keys(crystalSkills).filter(id => crystalSkills[id].cat === c).map(id => lvs[id] || 30).sort((a, b) => b - a)[5];   // 水晶等級＝同類第 6 高
      const mk = (code, lvs) => { const cards = Object.keys(crystalSkills).map(id => ({ skill_name: id, level: lvs[id] || 30 })); return { player_code: code, name: code, total_card_level: 1500, equipment_set: Object.keys(CRYSTAL_SLOT_SETS), cards, boosted_cards: ['Burst', 'Affliction', 'Support'].flatMap(c => [0, 1, 2].map(k => ({ category: c, slot_number: k, skill_name: 'x' + c + k, boost_level: L6(lvs, c) }))) }; };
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
      // 要放水晶的卡完全不列入建議；等級已經不比水晶低的卡，放了沒用，不能算放水晶
      for (const sel of ['burst', 'torment', 'all']) for (let q = 0; q < 40; q++) { const lv = Object.fromEntries(Object.keys(crystalSkills).map((id, i) => [id, 25 + (i * 37 + q * 13) % 40])), r = run(lv, sel); ok(sel + ' 放水晶的卡還是被建議', !r.some(x => r.crystal.includes(x.id)), r.crystal);
        for (const c of Object.keys(CRYSTAL_CAT)) { const x = r.crystal.filter(id => crystalSkills[id].cat === c); ok('放水晶超過格數', x.length <= 3, x); ok('放水晶的卡等級不比水晶低', x.every(id => lv[id] < L6(lv, c)), x); } }
      // 大機率要放水晶的卡（公會過半的人放）：等級比水晶低的人就算沒排進 n 格也不建議升；等級夠高的人照樣可以建議
      { const lv = (o) => ({ ...Object.fromEntries(B.slice(0, 7).map(id => [id, 60])), ...o }), Z = B[5], P = [0, 1, 2, 3, 4, 5].map(i => { const q = mk('Z' + i, lv({ [Z]: i === 5 ? 60 : 35 })); q.boosted_cards.filter(x => x.skill_name.startsWith('xBurst')).forEach((x, j) => { if (i < 4) x.skill_name = j ? 'y' + j : Z; }); return q; });
        const set = (ps, at) => { cardUpMem.clear(); raidClanData = { at, byCode: new Map(ps.map(q => [q.player_code, { raw: q }])) }; };
        set(P, 'z1'); ok('過半的人放水晶要判成大機率', cardUpLikely().has(Z), [...cardUpLikely()]); ok('大機率放水晶的卡不建議', P.slice(0, 5).every(q => !cardUpFor(q, 'burst').some(x => x.id === Z))); ok('等級已經跟水晶一樣高的人照樣建議', cardUpFor(P[5], 'burst').some(x => x.id === Z));
        set(P.slice(4), 'z2'); ok('樣本太少不判斷', !cardUpLikely().has(Z)); }
      // 水晶到整數：第 6 高 49 級，5 張已經 50 → 升一張就到；只有 4 張 50 → 要兩張一起升，好處分給那兩張，加起來等於水晶真正多的
      { const lv = (n50, l) => ({ ...Object.fromEntries(B.map((id, i) => [id, i < n50 ? 50 : i < 7 ? l : 30])) }), get = (r, id) => r.find(x => x.id === id);
        const one = run(lv(5, 49), 'burst'), a = get(one, B[5]) || get(one, B[6]); ok('升一張水晶就到 50', a && a.cry && a.cry.from === 49 && a.cry.to === 50 && a.cry.m === 1, a);
        const two = run(lv(4, 49), 'burst'), t2 = two.filter(x => x.cry && x.cry.m === 2 && x.cry.to === 50); ok('要兩張一起升', t2.length === 2, two.map(x => [x.id, x.L, x.cry]));
        // 每張分到的水晶好處加起來 ＝ 放水晶的 n 張 49→50 真正多的
        const U1 = U.burst.use, ln = (id, x, y) => Math.log(crystalSkills[id].a[y - 1] / crystalSkills[id].a[x - 1]), kk = (id) => (U1[id] || 0) * (CARD_UP_ALPHA[id] || 0.45), self = (x) => kk(x.id) * ln(x.id, x.L, x.T) * 100, want = two.crystal.filter(id => B.includes(id)).reduce((t, q) => t + kk(q) * ln(q, 49, 50) * 100, 0), got = t2.reduce((t, x) => t + x.gain - self(x), 0);
        ok('兩張分到的水晶好處加起來要對', want > 0 && Math.abs(got / want - 1) < 0.01, [got, want]);
        ok('不會動到水晶的卡不標水晶', one.filter(x => S.includes(x.id) && x.L < 30).every(x => !x.cry)); }
      // 手上已有的卡要扣掉：同一張卡手上越多 C/P 越高，夠了就是還差 0 張
      { const q = mk('H', { [B[0]]: 35 }); raidClanData = { at: 2, byCode: new Map([[q.player_code, { raw: q }]]) }; const get = (h) => { cardUpMem.clear(); Object.assign(q.cards.find(c => c.skill_name === B[0]), { quantity_received: 5000 + h, quantity_spent: 5000 }); return cardUpFor(q, 'burst').find(x => x.id === B[0]); }; const a0 = get(0), a1 = get(1000), a2 = get(9999); ok('扣掉手上的卡', a0.need === a0.cost && a1.need === a0.cost - 1000 && a2.need === 0 && a0.cp < a1.cp && a1.cp < a2.cp, [a0, a1, a2]); }
      ok('推估費用跟官方資料差 5% 以內', [[20, 28, 2168], [20, 33, 3908], [16, 20, 858]].every(([a, b, t]) => Math.abs(cardUpCost(a, b) / t - 1) < 0.05), [cardUpCost(20, 28), cardUpCost(20, 33), cardUpCost(16, 20)]);
      // 放水晶的卡要跟水晶頁挑的完全一樣
      { window.kvGet = async () => null; window.kvSet = async () => {}; serverSessionsSummary = attackCacheRecords.map(r => ({ startedAt: r.startedAt, attackCount: 330 })).reverse();
        attackCacheRecords.forEach(r => sessionAttacksCache.set(r.startedAt, r.attacks.map(a => ({ player: a[1], playerCode: a[1], cards: a[4].map(name => ({ name })) }))));
        ticketSeedFetch = async () => ({ valid_from: 'x', raids: [{ t: 9999, l: 1, buffs: [], seq: [], titans: [] }] }); await raidSimLoad(); const sea = raidSimSeasonBonus() || {};
        for (let q = 0; q < 8; q++) { const P0 = mk(q % 2 ? 'x' : 'P' + q, Object.fromEntries(Object.keys(crystalSkills).map((id, i) => [id, 25 + (i * 37 + q * 13) % 40]))); raidClanData = { at: 'k' + q, byCode: new Map([[P0.player_code, { raw: P0 }]]) };
          Object.keys(crystalUpRes).forEach(k => delete crystalUpRes[k]); await crystalUpcoming(P0, 1, Object.fromEntries(P0.cards.map(c => [c.skill_name, c.level + (sea[c.skill_name] || 0)])), true);
          const r = Object.values(crystalUpRes)[0], page = r && r.picks ? Object.values(r.picks).flat().map(x => x.id).sort().join() : '沒算出來', here = cardUpFor(P0, 'all').crystal.slice().sort().join(); ok('跟水晶頁放的不一樣', page === here, [page, here]); } }
      return bad; });
    bad.forEach(x => console.log('✗ ' + x)); console.log(bad.length ? '✗ 有錯誤' : '✓ 建議先升級規則正確'); process.exitCode = bad.length ? 1 : 0;
  } finally { await b.close(); }
})().catch(e => { console.error('✗', e); process.exit(1); });
