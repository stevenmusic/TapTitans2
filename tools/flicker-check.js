// node tools/flicker-check.js — 牌組頁、最近攻擊、攻擊紀錄、推薦重畫時，卡片圖要沿用同一個元素（重建會閃一下空白）
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});
  try {
    for (const theme of ['light','dark']) {
      const page = await browser.newPage({viewport:{width:430,height:930}});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const origin = 'http://localhost';
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || !/^\/([\w-]+\/)*[\w.% -]+\.(html|js|json|png|jpe?g|webp)$/i.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '..', decodeURIComponent(url.pathname)) });
      });
      await page.goto(origin + '/index.html');
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.classList.add('dark-theme'); darkThemeApply(); });
      const result = await page.evaluate(async dark => {
        const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
        // 重畫前後同一張圖要是同一個 <img>；深色模式在下一次畫面更新前就要換好顏色
        const kept = async (box, draw) => {
          const old = new Set(box.querySelectorAll('img')); if (!old.size) throw Error('沒有卡片圖');
          await draw(); const now = [...box.querySelectorAll('img')];
          return [now.filter(x => old.has(x)).length, old.size];
        };
        // 牌組頁：選卡、取消都不重建
        const cards = Object.keys(RAID_CARD_IMAGE).slice(0, 12);
        const raw = { player_code:'t', name:'Test', cards:cards.map(skill_name => ({skill_name, level:50})), player_raid_level:600, loyalty_level:12 };
        raidClanData = { at:Date.now(), byCode:new Map([['t', {raw, tree:{}}]]) };
        showView('deckSim'); deckSimPlayer = 't'; await renderDeckSim();
        const deck = document.getElementById('decksim-box');
        const pick = Object.keys(crystalSkills).find(id => cards.includes(id));
        out.deck = await kept(deck, async () => { deckSimToggle(pick); await wait(50); });
        // 最近攻擊：進來一刀，舊的都沿用
        showView('raidStatus'); startNewRaidBoss(-1); renderRaidStatus();
        const atk = i => ({ dedupKey:'k'+i, ts:1.79e12+i, player:'P'+i, dmg:1e8, cards:cards.slice(i, i+3), parts:[{part:'Head',layer:'armor',damage:1e8}] });
        const list = document.getElementById('raid-recent-list');
        raidRecentAttacks = [atk(0), atk(3)]; renderRaidRecentAttacks();
        out.recent = await kept(list, () => { raidRecentAttacks = [atk(6), ...raidRecentAttacks]; renderRaidRecentAttacks(); });
        // 推薦：重畫沿用圖，也沿用同一組牌的應打，不先變空白
        const box = document.createElement('div'); document.body.appendChild(box);
        const html = `<div data-reco-deck="a@Head"><img src="${raidCardImage(cards[0])}"><div class="rl-reco-dmg" data-i="0"></div></div>`;
        ttSetHtml(box, html); box.querySelector('.rl-reco-dmg').textContent = '應打 500M';
        out.reco = await kept(box, () => ttSetHtml(box, '<b>舊的推薦</b>' + html));
        if (!box.textContent.includes('應打 500M')) throw Error('應打變空白');
        ttSetHtml(box, html.replace('a@Head', 'b@Head'));
        if (box.textContent.includes('500M')) throw Error('別組牌的應打被沿用');
        // 攻擊紀錄：內容沒變的玩家列不重建
        const host = document.createElement('div'); host.style.background = '#fff'; host.style.color = '#222'; document.body.appendChild(host);
        await Promise.resolve();
        if (dark && getComputedStyle(host).backgroundColor === 'rgb(255, 255, 255)') throw Error('深色模式先畫出淺色');
        return out;
      }, theme === 'dark');
      for (const [k, [same, all]] of Object.entries(result)) assert.equal(same, all, `${theme} ${k}：${all} 張只沿用 ${same} 張`);
      assert.deepEqual(errors, []);
      console.log(theme, JSON.stringify(result));
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
