#!/usr/bin/env node
/* 推薦「先打甲、肉體留到 6 肉體」規則的檢查（不連外網，用合成盤面）。用法：node tools/armor-first-check.js */
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(); try {
    const p = await b.newPage(), origin = 'http://localhost';
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === origin && /^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(u.pathname) ? r.fulfill({ path: path.join(__dirname, '..', u.pathname) }) : r.abort(); });
    await p.goto(origin + '/index.html');
    const bad = await p.evaluate(() => {
      const K = RAID_LOCS8, bad = [], mk = (spec, F) => { const board = {}, hp = {}, hpA = {}; K.forEach((k, i) => { const [l, a, h] = spec[i]; board[k] = { layer: l }; hpA[k] = a * 1e9; hp[k] = (a + h) * 1e9; }); return { board, hp, hpA, armorFirst: F === undefined ? { voidLeft: 5, voidDmg: 6e8, bossHp: 1e12 } : F }; };
      const A = ['armor', 2, 3], X = ['banned', 2, 3], S = ['skeleton', 0, 0], B = h => ['body', 0, h];
      const t = (name, env, want) => { const got = raidArmorFirstAvoid(env).join(); if (got !== want) bad.push(`${name}：應該是「${want}」，得到「${got}」`); };
      t('頭先破甲：頭留著', mk([B(8), A, A, A, A, X, A, A]), 'Head');
      t('兩個破甲都留著', mk([B(8), B(14), A, A, A, X, A, A]), 'Head,ChestUpper');
      t('肚肉比其他全部加起來多：肚可以打', mk([B(3), B(40), A, A, A, X, A, A]), 'Head');
      t('剛好一樣多不算多', mk([A, B(30), A, A, A, X, A, A]), 'ChestUpper');
      t('全盔甲：不限制', mk([A, A, A, A, A, X, A, A]), '');
      t('能打的部位不到 6 個：不限制', mk([B(8), A, A, A, A, X, X, X]), '');
      t('骨架太多：不限制', mk([S, S, S, A, A, B(3), A, A]), '');
      t('王快死、來不及拆甲：不限制', mk([B(8), A, A, A, A, X, A, A], { voidLeft: 5, voidDmg: 6e8, bossHp: 5e9 }), '');
      t('6 肉體、還有人沒用瘋狂：薄的留著', mk([B(1), B(9), B(5), B(5), B(5), B(5), X, X]), 'Head');
      t('6 肉體、瘋狂都用完：不限制', mk([B(1), B(9), B(5), B(5), B(5), B(5), X, X], { voidLeft: 0 }), '');
      t('不是推薦：不限制', mk([B(8), A, A, A, A, X, A, A], null), '');
      const E = mk([B(8), A, A, A, A, X, A, A]), n = (cards, tg, e = E) => raidArmorFirstPlans(e, cards, [{ tg }]).length;
      if (n(['Fuse'], ['Head'])) bad.push('單打頭肉體應該擋掉'); if (n(['Fuse'], ['Head', 'ChestUpper'])) bad.push('頭肚應該擋掉');
      if (!n(['Fuse'], K.slice(0, 5))) bad.push('範圍打法不該擋'); if (!n(['Fuse'], ['ChestUpper'])) bad.push('打盔甲不該擋');
      const E6 = mk([B(1), B(9), B(5), B(5), B(5), B(5), X, X]); if (!n(['CrushingVoid'], ['Head'], E6)) bad.push('6 肉體時瘋狂無效不該擋');
      return bad; });
    bad.forEach(x => console.log('✗ ' + x)); console.log(bad.length ? '✗ 有錯誤' : '✓ 先打甲規則正確'); process.exitCode = bad.length ? 1 : 0;
  } finally { await b.close(); }
})().catch(e => { console.error('✗', e); process.exit(1); });
