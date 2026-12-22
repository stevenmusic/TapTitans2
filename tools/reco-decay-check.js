// node tools/reco-decay-check.js — 比對預留盤面與實際破甲後的腐敗傷害。
const { chromium } = require('playwright');
const path = require('node:path');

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
      const order = ['ChestUpper','ArmUpperLeft','HandRight','Head','ArmUpperRight'];
      raidBannedParts = ['HandLeft','LegUpperLeft','LegUpperRight'];
      raidState.bossName = 'Sterl';
      [...order,...raidBannedParts].forEach((k,i) => {
        const p = raidState.parts[k];
        p.armor = [5770,1030,1070,1170,712.7,2020,5930,5530][i]*1e6;
        p.body = p.bodyMax = 4e9;
      });
      const deck = ['DecayingAttack','PlagueAttack','CrushingVoid'];
      raw.cards = deck.map(skill_name => ({skill_name,level:50}));
      const P = raidPlayerP(await raidSimLoad(),'Test'), results = [];
      for (const ratio of [1, 0.65]) {
        for (const k of order) {
          const pt = raidState.parts[k];
          pt.armor = pt.armorMax = 1e9;
          pt.body = pt.bodyMax * ratio;
        }
        const env = await raidSimEnv(), me = raidSimPlayerNow(raidClanData.byCode.get('test'),env);
        const [row] = await raidPeakReserves(P,env,me,order,[{cards:deck}],true);   // true＝精算（網頁最後採用的那一次），預設是粗篩
        for (const k of order.slice(0,row.peakCount)) raidState.parts[k].armor = 0;
        const actual = await raidSimEnv();
        const plan = deckDamagePlans(actual,deck).plans.find(p=>p.tg.join()===row.tg.join());
        const ref = await raidSimDeck(P,actual,me,deck,[plan]);
        results.push({ratio, bodies:row.peakCount, recommended:row.avg, reference:ref.avg});
      }
      return results;
    });
    console.log(samples);
    if (samples.some(x=>Math.abs(x.recommended-x.reference)>1)) throw Error('decay mismatch');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
