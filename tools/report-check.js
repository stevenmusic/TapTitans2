const { chromium } = require('playwright');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const origin = 'http://localhost';
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.includes("html2canvas") || url.origin !== origin || !/^\/(vendor\/)?[\w.-]+\.(html|js|json)$/.test(url.pathname)) return route.abort();
      return route.fulfill({ path: path.join(__dirname, '..', url.pathname) });
    });
    page.on('dialog',d=>d.dismiss());
    await page.goto(origin+'/index.html');
    const sizes = await page.evaluate(async()=>{
      const sizes = [];
      window.html2canvas = () => new Promise(()=>{});
      for (const n of [1,25,26,47,48,50]) {
        const players=Array.from({length:n},(_,i)=>({player:i===17?'《測試》長名字RRRRRRRR':'Steven '+(i+1),count:i?6:1,rate:6,accidentRate:6,total:3e9,accident:18e7,net:2.82e9,avg:4.7e8}));
        const summary=analysisSummary(players);
        raidReportCurrent={session:{startedAt:'2026-06-01T00:00:00Z',levelTier:51},report:{morale:{percent:30},buffType:'burstDamage'},a:{players,summary}};
        if (n===47 || n===48) {
          const wrap = buildRaidReportImageNode(players,summary,[]);
          document.body.appendChild(wrap);
          fitRaidReportImageNode(wrap);
          const cols = wrap.querySelectorAll('table');
          if(cols.length!==2 || cols[0].rows.length!==26 || cols[1].rows.length!==n-23) throw Error('two-column split');
          for (const [i,col] of [...cols].entries()) {
            const cell = col.rows[1].cells[0];
            if (getComputedStyle(cell).fontWeight !== '400') throw Error('report name weight');
            if (getComputedStyle(col.rows[1].cells[1]).fontWeight !== '700') throw Error('report number weight');
            if (cell.offsetWidth !== [205,172][i] || cell.offsetHeight !== 33) throw Error('M-56 layout');
            if (parseFloat(getComputedStyle(cell).fontSize) !== 17.5) throw Error('text shrank');
          }
          const rates = [0, .3, 5, 5.01].map(rate => {
            const w = buildRaidReportImageNode([{player:'a',count:1,rate,total:1e9,accident:0,net:1e9,avg:1e9}],summary,[]);
            document.body.appendChild(w);
            const c = getComputedStyle(w.querySelector('tbody td.rate')).color; w.remove(); return c;
          });
          if (rates.join('|') !== 'rgb(111, 125, 143)|rgb(26, 26, 26)|rgb(26, 26, 26)|rgb(211, 47, 47)') throw Error('rate colors ' + rates.join('|'));
          if ([...wrap.querySelectorAll('.card')].some(c => c.scrollHeight > c.clientHeight)) throw Error('card overflow');
          if([...cols].some(table=>table.scrollWidth>table.parentNode.clientWidth+1)) throw Error('clipping');
          wrap.remove();
        }
        analysisData=players;
        renderAnalysisTable();
        for(const exportFn of [saveRaidReportImage,exportAnalysisImage]) {
          exportFn();
          if(document.querySelector('.rrimg')) throw Error('temporary report left behind');
          const img=document.querySelector('#image-container img');
          if (!img || !currentShareableCanvas || !img.src.startsWith('data:image/png;base64,')) throw Error('missing PNG');
          await img.decode();
          if(img.naturalWidth!==(n>25?1960:1040)) throw Error('incorrect width');
          sizes.push(img.naturalWidth);
          closeModal();
        }
      }
      const toPNG=HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL=function(...args){return this.width>1000?'data:,':toPNG.apply(this,args)};
      saveRaidReportImage();
      if(currentShareableCanvas?.width!==980) throw Error('fallback');
      HTMLCanvasElement.prototype.toDataURL=()=>{throw Error('forced failure')};
      saveRaidReportImage();
      if(currentShareableCanvas || document.getElementById('result-modal').style.display!=='none') throw Error('stuck');
      HTMLCanvasElement.prototype.toDataURL=toPNG;
      saveRaidReportImage();
      if(currentShareableCanvas?.width!==1960) throw Error('retry');
      return sizes;
    });
    console.log(sizes);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
