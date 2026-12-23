// node tools/reco-progress-check.js
const { chromium } = require('playwright');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch( );
  try {
    const page = await browser.newPage();
    const origin = 'http://localhost';
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || !/^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(url.pathname)) return route.abort();
      return route.fulfill({ path: path.join(__dirname, '..', url.pathname) });
    });
    await page.goto(origin + '/index.html');
    await page.evaluate(async () => {
      const name = 'Test', box = document.createElement('div');
      box.dataset.recoPlayer = name;
      document.body.appendChild(box);
      raidLogRecoOpen.add(name);
      raidLogRecoHtml.set(name, 'cached');
      raidRecoProgSet(name, '計算中 82%');
      raidRecoProg.get(name).shown = 82;
      box.innerHTML = '<b>cached</b>';
      await new Promise(resolve => setTimeout(resolve, 450));
      if (!box.textContent.includes('82%') || !box.querySelector('b')) throw Error('progress lost after redraw');
      raidRecoProgDone(name);

      serverSessionsSummary = [{startedAt:1234}];
      serverAttackLogCache = [{raidStartedAt:1234, ts:123, player:name}];
      let reads = 0;
      window.kvGet = async key => {
        if (key !== 'sim_pick_v10_1234') throw Error(key);
        reads++;
        const value = {v:1, o:1, x:1, ver:RAID_SIM_PICK_VER};
        return {'123_Test':value, wrong:value};
      };
      for (let i = 0; i < 2; i++) {
        raidSimPickAutoAt = 0;
        await raidSimPickAuto();
      }
      if (reads !== 1 || !raidSimPickStore['123_Test'] || raidSimPickStore.wrong) throw Error('session cache');
    });
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
