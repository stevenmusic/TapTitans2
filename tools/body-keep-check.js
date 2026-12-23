#!/usr/bin/env node
/* 推薦「給瘋狂無效留 6 肉體：看部位撐不撐得住」規則的檢查（不連外網，用合成盤面）。用法：node tools/body-keep-check.js */
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(); try {
    const p = await b.newPage(), origin = 'http://localhost';
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === origin && /^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(u.pathname) ? r.fulfill({ path: path.join(__dirname, '..', u.pathname) }) : r.abort(); });
    await p.goto(origin + '/index.html');
    const bad = await p.evaluate(async () => {
      const K = RAID_LOCS8, bad = [], mk = (spec, F) => { const board = {}, hp = {}, hpA = {}; K.forEach((k, i) => { const [l, a, h] = spec[i]; board[k] = { layer: l }; hpA[k] = a * 1e9; hp[k] = (a + h) * 1e9; }); return { board, hp, hpA, armorFirst: F === undefined ? { voidLeft: 10, voidDmg: 6e8, bossHp: 1e12 } : F }; };
      window.RAID_CORE_OFF = true;   // 先單測「留 6 肉體」，頭肚那條在下面另外測
      const A = ['armor', 3, 6], X = ['banned', 2, 3], S = ['skeleton', 0, 0], B = h => ['body', 0, h];
      const t = (name, env, want) => { const got = JSON.stringify(raidBodyKeep(env)); if (got !== JSON.stringify(want)) bad.push(`${name}：應該是 ${JSON.stringify(want)}，得到 ${got}`); };
      // 要拆 5 塊甲＝15B，瘋狂無效留 1B
      t('薄：0 組', mk([B(3), A, A, A, A, X, X, A]), { Head: 0 });
      t('還算厚：1 組', mk([B(8), A, A, A, A, X, X, A]), { Head: 1 });
      t('很厚：不限', mk([B(20), A, A, A, A, X, X, A]), {});
      t('禁 1 有 1 個備用：最薄的不保護', mk([B(3), A, A, A, A, X, A, A]), {});
      t('備用是別的部位時照樣保護', mk([B(2.4), B(2), A, A, A, X, A, A]), { Head: 0 });
      t('全盔甲：不限', mk([A, A, A, A, A, X, X, A]), {});
      t('能打的不到 6 個：不限', mk([B(3), A, A, A, A, X, X, X]), {});
      t('骨架太多：不限', mk([S, S, S, A, A, B(3), A, A]), {});
      t('王快死：不限', mk([B(3), A, A, A, A, X, X, A], { voidLeft: 10, voidDmg: 6e8, bossHp: 5e9 }), {});
      t('6 肉體、還有人沒用瘋狂', mk([B(1), B(9), B(3), B(9), B(9), B(9), X, X]), { Head: 0, ArmUpperLeft: 1 });
      t('6 肉體但整隻都薄：不限', mk([B(1), B(3), B(1), B(1), B(1), B(1), X, X]), {});
      t('6 肉體、瘋狂用完：不限', mk([B(1), B(9), B(5), B(5), B(5), B(5), X, X], { voidLeft: 0 }), {});
      t('不是推薦：不限', mk([B(3), A, A, A, A, X, X, A], null), {});
      const E0 = mk([B(3), A, A, A, A, X, X, A]), E1 = mk([B(8), A, A, A, A, X, X, A]), n = (E, tg, cards = ['Fuse']) => raidArmorFirstPlans(E, cards, [{ tg }]).length;
      if (n(E0, ['Head']) || n(E0, ['Head', 'ChestUpper'])) bad.push('0 組的頭不能集中打');
      if (!n(E0, K.slice(0, 5)) || !n(E0, ['ChestUpper'])) bad.push('範圍打法、打盔甲不該擋');
      if (!n(E1, ['Head']) || n(raidHoldEnv(E1, []), ['Head']) || !n(raidHoldEnv(E1, ['Head']), ['Head'])) bad.push('1 組的頭：只有拿到名額的那組能打');
      const E6 = mk([B(1), B(9), B(5), B(5), B(5), B(5), X, X]); if (!n(E6, ['Head'], ['CrushingVoid'])) bad.push('6 肉體時瘋狂無效不該擋');
      // 頭、肚要比四肢晚破（跟瘋狂無效無關；平均每刀 1B）
      window.RAID_CORE_OFF = false; const F1 = { voidLeft: 0, voidDmg: 6e8, avgDmg: 1e9, bossHp: 1e12 };
      t('頭比最厚的四肢薄：0 組', mk([B(3), A, A, A, A, X, X, A], F1), { Head: 0 });
      t('頭比四肢多 3 刀：每人 1 組', mk([B(12), A, A, A, A, X, X, A], F1), { Head: 1 });
      t('頭比四肢多很多：不限', mk([B(16), A, A, A, A, X, X, A], F1), {});
      t('頭還有甲：不限（打甲不會破）', mk([A, A, A, A, A, X, X, A], F1), {});
      t('四肢都破了：不限', mk([B(3), B(9), S, S, S, X, X, S], F1), {});
      t('能打的部位少也一樣要擋', mk([B(1), B(9), B(2), S, S, X, X, S], F1), { Head: 0 });
      t('王會先死，頭破不了：不限', mk([B(3), B(9), B(4), A, A, X, X, A], { ...F1, bossHp: 2.5e9 }), {});
      t('四肢都要留給瘋狂無效時，頭肚照瘋狂無效那條', mk([B(5.5), B(5.5), B(4.9), B(4.9), B(4.9), B(4.9), X, X], { ...F1, voidLeft: 25 }), { Head: 1, ChestUpper: 1, ArmUpperLeft: 0, ArmUpperRight: 0, HandLeft: 0, HandRight: 0 });
      t('只放寬留 6 肉體時頭還是擋著', mk([B(3), A, A, A, A, X, X, A], { voidLeft: 10, voidDmg: 6e8, avgDmg: 1e9, bossHp: 1e12, coreOnly: true }), { Head: 0 });
      // 挑組合：同一個名額最多一組，結果跟全部試過一樣
      let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      for (let q = 0; q < 300; q++) {
        const pool = Array.from({ length: 12 }, () => { const c = new Set(); while (c.size < 3) c.add('c' + Math.floor(rnd() * 12)); const f = rnd(); return { cards: [...c], fk: f < 0.4 ? ['@Head'] : f < 0.5 ? ['@ChestUpper'] : undefined, avg: 1 + rnd() * 9, tg: ['Head'] }; }).sort((a, b) => b.avg - a.avg);
        const take = o => ({ g: o.avg }), got = await raidBestSet(pool, 4, take, () => {}, null); let bn = 0, bs = 0;
        const go = (i, used, k, sum) => { if (k > bn || (k === bn && sum > bs)) { bn = k; bs = sum; } if (k === 4) return; for (let j = i; j < pool.length; j++) { const ks = raidPickKeys(pool[j]); if (ks.some(x => used.has(x))) continue; ks.forEach(x => used.add(x)); go(j + 1, used, k + 1, sum + pool[j].avg); ks.forEach(x => used.delete(x)); } };
        go(0, new Set(), 0, 0); const ks = got.flatMap(raidPickKeys), sum = got.reduce((t, o) => t + o.avg, 0);
        if (new Set(ks).size !== ks.length || got.length !== bn || Math.abs(sum - bs) > 1e-9) { bad.push(`挑組合第 ${q} 題不對：${got.length} 組 ${sum}，應該 ${bn} 組 ${bs}`); break; }
      }
      return bad; });
    bad.forEach(x => console.log('✗ ' + x)); console.log(bad.length ? '✗ 有錯誤' : '✓ 留 6 肉體規則正確'); process.exitCode = bad.length ? 1 : 0;
  } finally { await b.close(); }
})().catch(e => { console.error('✗', e); process.exit(1); });
