// node tools/reco-damage-check.js — 離線比對推薦顯示與牌組頁，無需公會密碼。
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const origin = 'http://localhost';
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || !/^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(url.pathname)) return route.abort();
      return route.fulfill({ path: path.join(__dirname, '..', url.pathname) });
    });
    await page.goto(origin + '/index.html');
    const samples = await page.evaluate(async () => {
      const startedAt = '2026-12-21T12:00:00Z';
      serverSessionsSummary = [{ startedAt, levelTier: 1 }];
      bossHpSnapshot = { raid: { area_buffs: [{ bonus_type: 'AfflictedDuration' }] } };
      startNewRaidBoss(-1);
      raidState.parts.Head.armor = raidState.parts.Head.armorMax = 1e10;
      raidBannedParts = [];
      deckSimPlayer = 'test';
      deckSimTarget = '';
      deckSimCards = ['FlakShot', 'MirrorForce', 'BurstBoost'];
      const cards = deckSimCards.map(skill_name => ({ skill_name, level: 50 }));
      const raw = { player_code: 'test', name: 'Test', cards, player_raid_level: 600, loyalty_level: 12 };
      raidClanData = { at: Date.now(), byCode: new Map([['test', { raw, tree: {} }]]) };
      raidSimDeckList = [];
      const box = document.createElement('div');
      box.dataset.recoPlayer = 'Test';
      box.innerHTML = '<div class="rl-reco-dmg" data-i="0"></div>';
      document.body.appendChild(box);
      raidLogRecoRows.set('Test', [{
        cards: deckSimCards, targets: [{ part: 'Head' }], simDmg: { avg: 999e6 }
      }]);
      const results = [];
      for (const level of [50, 55]) {
        cards[0].level = level;
        await deckSimRun();
        if (deckSimRes.err) throw Error(deckSimRes.err);
        await raidSimFillRecoDamage('Test', box);
        results.push({ expected: '應打 ' + formatNumAlwaysM(deckSimRes.avg), shown: box.textContent.match(/應打 [^(]+/)[0] });
      }
      // 防空高砲預留三部位，但傷害應與當前「自動」一致。
      raidState.bossName = 'Takedar';
      raw.player_raid_level = 1378;
      deckSimCards = ['FlakShot', 'Swarm', 'TriangleSupport'];
      raw.cards = deckSimCards.map((skill_name, i) => ({ skill_name, level: [50, 50, 60][i] }));
      raidLogRecoRows.set('Test', [{
        cards: deckSimCards, flakLater: true, simDmg: { avg: 633.6e6 },
        targets: ['Head', 'ChestUpper', 'ArmUpperLeft'].map(part => ({ part }))
      }]);
      await deckSimRun();
      if (deckSimRes.err) throw Error(deckSimRes.err);
      await raidSimFillRecoDamage('Test', box);
      if (!box.textContent.includes('目前自動')) throw Error('missing current target');
      if (deckSimRes.info.buff.affDuration !== 0.5) throw Error('missing duration bonus');
      results.push({ expected: '應打 ' + formatNumAlwaysM(deckSimRes.avg), shown: box.textContent.match(/應打 [^(]+/)[0] });
      return results;
    });
    for (const { expected, shown } of samples) assert.equal(shown, expected);
    assert.notEqual(samples[0].shown, samples[1].shown);
    console.log(samples);
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
