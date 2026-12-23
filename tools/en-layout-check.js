#!/usr/bin/env node
/* 突襲頁英文版版面檢查：每個分頁先用中文量每個元素大小，切成英文再量，列出英文變高（多換行）、變寬、文字溢出的地方。
   用法：node tools/en-layout-check.js 1 輸出檔.txt（每行：分頁、高度變化、寬度變化、英文、｜中文） */
/* 推薦牌組回歸檢查：改完推薦（index.html）推上去之前跑一次。
   用法：node tools/reco-check.js [人數上限，預設 15]
   會用本機起一個靜態伺服器開 index.html（資料照樣從 Render 讀，只讀不寫），檢查：
   1. 每個人的推薦：卡片不重複、沒有 0／NaN 傷害、一起打的部位連在一起、組數＋太弱沒列的組＝剩的刀數
   2. 重播最近 20 刀：一刀一刀扣部位血量，看推薦重算幾次（盤面沒破甲時應該接近 0）
   3. 應打校正：這一場前半校正、後半檢查，實際÷應打的誤差
   有 1 的錯誤就以非 0 結束。需要 playwright（雲端環境已裝好）。 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), PORT = 9400 + Math.floor(Math.random() * 400), LIMIT = Number(process.argv[2]) || 15;
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await chromium.launch(), p = await b.newPage(); p.setDefaultTimeout(0);
  await p.addInitScript(() => { window.RAID_SIM_WORKERS = 4; window.RAID_RECO_IDLE_OFF = true; });   // 檢查時關掉閒置輪巡（會跟檢查搶同一個人的推薦）
  await p.route('**/*', r => { if (/cdn|googleapis|gstatic/.test(r.request().url())) return r.fulfill({ body: '' }); if (r.request().method() !== 'GET' && !/\/auth\/log(in|out)$/.test(r.request().url())) return r.abort();   // 登入要放行，不然只看得到登入畫面
     r.continue(); });   // 只讀，不寫伺服器
  await p.setViewportSize({ width: 390, height: 1400 });
  await p.goto(`http://localhost:${PORT}/index.html?z=${Date.now()}`); await p.waitForTimeout(25000);
  await p.evaluate(() => { window.kvSet = async () => null; window.kvGet = async () => null; showView('raidStatus'); }); await p.waitForTimeout(3000);
  if (await p.evaluate(() => document.documentElement.dataset.guild === 'guest' || !raidLogLastRanked?.length)) { console.error('✗ 還停在登入畫面或突襲資料沒讀到，沒有檢查到突襲頁'); process.exit(1); }
  const measure = () => p.evaluate(() => { const els = [...document.querySelectorAll('#view-raidstatus *, body > div:not(.view) *')].filter(e => e.offsetParent !== null && !/SCRIPT|STYLE|svg|path|IMG/i.test(e.tagName));
    return els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' ? 1 : 0]; }); });
  const texts = () => p.evaluate(() => [...document.querySelectorAll('#view-raidstatus *, body > div:not(.view) *')].filter(e => e.offsetParent !== null && !/SCRIPT|STYLE|svg|path|IMG/i.test(e.tagName)).map(e => { const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).join(' ').trim(); return (own || e.innerText || '').replace(/\s+/g, ' ').slice(0, 70) + ' «' + (e.id || e.className || e.tagName) + '»'; }));
  const out = [];
  const check = async (tag) => {
    const left = [];
    const zh = await measure(); const tz = await texts();
    await p.evaluate(() => raidLangToggle()); await p.waitForTimeout(800);
    const en = await measure(); const te = await texts();
    // 英文版還留著中文的字（玩家名字除外）
    left.push(...await p.evaluate(() => { const names = [...raidClanData.byCode.values()].map(v => v.raw.name).concat(serverAttackLogCache.map(a => a.player)).flatMap(n => [n, raidShortName(n)]), o = new Set(), w = document.createTreeWalker(document.body, 4); let n;
      while ((n = w.nextNode())) { const e = n.parentElement; if (!e || e.offsetParent === null || /SCRIPT|STYLE|OPTION/.test(e.tagName) || e.closest('[data-no-tr],#lang-toggle')) continue; let t = n.nodeValue.replace(/\s+/g, ' ').trim(); names.forEach(x => { if (x && t.includes(x)) t = t.split(x).join(''); }); if (/[\u4e00-\u9fff]/.test(t)) o.add(t.slice(0, 120)); } return [...o]; }));
    left.forEach(t => out.push(`${tag}\t沒翻譯\t${t}`));
    await p.evaluate(() => raidLangToggle()); await p.waitForTimeout(500);
    if (zh.length !== en.length) { out.push(tag + ' 元素數不同 ' + zh.length + ' ' + en.length); return; }
    for (let i = 0; i < zh.length; i++) { const [w0, h0, o0] = zh[i], [w1, h1, o1] = en[i];
      if (h1 > h0 + 4 || (o1 && !o0) || w1 > w0 + 6) out.push(`${tag}\tH ${h0}→${h1}\tW ${w0}→${w1}${o1 && !o0 ? ' 溢出' : ''}\t${te[i]}\t｜${tz[i]}`); }
  };
  await check('live');
  for (const k of ['attacklog', 'cardusage', 'missed', 'report']) { await p.evaluate((k) => { try { toggleRaidToolPanel(k); } catch (e) {} }, k); await p.waitForTimeout(9000);
    if (k === 'attacklog') { await p.evaluate(async () => { const ps = raidLogLastRanked.filter(Boolean).slice(0, 4); for (const r of ps) { raidLogRecoOpen.add(r.player); try { await raidLogRenderPlayerReco(r); } catch (e) {} } }); await p.waitForTimeout(2000);
      await p.evaluate(() => { try { toggleRaidLogPlayerGroup(5); toggleRaidLogPlayerGroup(6); } catch (e) {} }); await p.waitForTimeout(3000); }
    await check(k); await p.evaluate((k) => { try { toggleRaidToolPanel(k); } catch (e) {} }, k); }
  await p.evaluate(() => { try { openBossHp(); } catch (e) {} }); await p.waitForTimeout(5000); await check('bosshp');
  await p.evaluate(() => { try { closeBossHp(); toggleRaidSettingsSheet(true); } catch (e) {} }); await p.waitForTimeout(1500); await check('settings');
  await p.evaluate(async () => { try { toggleRaidSettingsSheet(false); } catch (e) {} await openCardLevels(); }); await p.waitForTimeout(6000); await check('cards-guild');
  await p.evaluate(() => { cardLevelsTab('me'); cardLevelsShow(Object.keys(allCardLevels)[0]); }); await p.waitForTimeout(6000); await check('cards-me');
  { const n = out.filter(x => x.includes('\t沒翻譯\t')); n.forEach(x => console.log('✗ ' + x)); console.log(n.length ? `✗ 還有 ${n.length} 句沒翻譯` : '✓ 沒有中文殘留'); if (n.length) process.exitCode = 1; }
  require('fs').writeFileSync(process.argv[3], out.join('\n')); await b.close(); srv.close();
})();
