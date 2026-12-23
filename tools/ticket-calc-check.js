// node tools/ticket-calc-check.js — 門票試算：背景算禁打時，關卡選單、正在打字的格子不能被換掉；換關立刻算新關；失敗能重試；關掉視窗就停
// 只讀伺服器資料（寫入一律擋掉）；網路回應暫存在系統暫存資料夾的 tt2-ticket-check/
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');const {chromium}=require('playwright');const ROOT=path.join(__dirname,'..'),NET=path.join(require('os').tmpdir(),'tt2-ticket-check')+'/';
fs.mkdirSync(NET,{recursive:true});
const T={'.html':'text/html','.js':'application/javascript','.json':'application/json'};const N=+process.argv[3]||4,W=+process.argv[4]||4;
(async()=>{const srv=http.createServer((q,r)=>{const p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));if(!p.startsWith(ROOT)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':T[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(r)});await new Promise(r=>srv.listen(0,r));
const b=await chromium.launch(),p=await b.newPage();p.setDefaultTimeout(0);p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,200)));
await p.addInitScript(({W,t})=>{window.RAID_SIM_WORKERS=W;window.RAID_RECO_IDLE_OFF=true;window.RAID_SIM_MEMO_NOIDB=true;const D=Date,off=t-D.now();const n=()=>D.now()+off;window.Date=class extends D{constructor(...a){a.length?super(...a):super(n())}static now(){return n()}};},{W,t:+(fs.existsSync(NET+'t')?fs.readFileSync(NET+'t','utf8'):(fs.writeFileSync(NET+'t',''+Date.now()),Date.now()))});
await p.route('**/*',async r=>{const q=r.request(),u=q.url();if(u.includes('localhost'))return r.continue();if(/cdn|googleapis|gstatic/.test(u))return r.fulfill({body:''});
 const ok=q.method()==='GET'||q.method()==='OPTIONS'||/\/auth\/log(in|out)$/.test(u);if(!ok)return r.abort();if(/kv|events|stream/.test(u)&&!/kv-all/.test(u)&&q.method()==='GET')return r.fulfill({status:404,headers:{'access-control-allow-origin':'*'},body:'{}'});
 const f=NET+crypto.createHash('md5').update(q.method()+u.replace(/([?&])(_|t|ts|z|cb)=\d+/g,'')).digest('hex');
 if(fs.existsSync(f)){const j=JSON.parse(fs.readFileSync(f));return r.fulfill({status:j.s,headers:j.h,body:Buffer.from(j.b,'base64')})}
 if(process.env.STRICT){console.log('沒錄到',u.slice(0,120));return r.abort()}
 try{const x=await r.fetch({timeout:60000});const body=await x.body(),h={'content-type':x.headers()['content-type']||'application/json','access-control-allow-origin':'*','access-control-allow-headers':'*'};fs.writeFileSync(f,JSON.stringify({s:x.status(),h,b:body.toString('base64')}));r.fulfill({status:x.status(),headers:h,body})}catch(e){r.abort()}});
await p.goto(`http://localhost:${srv.address().port}/index.html`);await p.waitForFunction(()=>serverSessionsSummary?.length&&raidClanData&&raidState&&raidLogLastRanked?.length,null,{timeout:60000});await p.waitForTimeout(9000);
const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,200)));
const o=await p.evaluate(async()=>{const out=[],ok=(n,c,x='')=>out.push((c?'✓ ':'✗ ')+n+' '+x),W=ms=>new Promise(r=>setTimeout(r,ms));
 const kv={};window.kvGet=async k=>kv[k]??null;window.kvGetMany=async a=>Object.fromEntries(a.filter(k=>kv[k]).map(k=>[k,kv[k]]));window.kvSet=async(k,v)=>{kv[k]=JSON.parse(JSON.stringify(v))};window.banPlanSave=()=>{};
 raidSimPickAuto=async()=>{};while(raidSimPickAutoBusy)await W(200);
 ticketCalc.level=59;ticketCalc.bansByLv={};ticketCalc.manualBans={};
 const real=ticketBanSimAvg;let calls=[];ticketBanSimAvg=async(t,b,P,me,c,r,stop)=>{calls.push(r.l);await W(60);if(stop&&stop())throw new Error('stopped');return [[1e10,3e8-b.length*1e6]]};
 await openTicketCalc();await W(1500);let sel=document.getElementById('tc-level');ok('有關卡選單',!!sel,sel&&sel.value+' 選項'+sel.options.length);
 ok('背景在算',calls.length>3,calls.length+'次');sel.focus();const c0=calls.length;await W(1500);
 ok('算的時候選單沒被換掉、焦點還在',document.getElementById('tc-level')===sel&&document.activeElement===sel&&calls.length>c0);
 const to=sel.value==='60'?61:60;sel.value=String(to);sel.dispatchEvent(new Event('change'));const at=calls.length;await W(1500);
 const after=calls.slice(at);ok('換關後立刻算新關',after.filter(x=>x===to).length>5&&after.filter(x=>x!==to).length<=1,JSON.stringify([...new Set(after)]));
 ok('選單值正確',document.getElementById('tc-level').value===String(to)&&ticketCalc.level===to);
 document.activeElement.blur();const num=[...document.querySelectorAll('#ticket-calc-modal input')].find(x=>x.type!=='file');num.focus();num.value='12';await W(1200);const n2=[...document.querySelectorAll('#ticket-calc-modal input')].find(x=>x.type!=='file');ok('打字中的格子沒被換掉',n2===num&&num.value==='12');num.value='';num.blur();
 await W(5000);const box=document.querySelector('#ticket-calc-modal');box.scrollTop=300;const st=box.scrollTop;renderTicketCalc();ok('捲動位置不變',box.scrollTop===st,st);
 const names=[...new Set(ticketCalc.seed.raids.find(r=>r.t===9999&&r.l===to).seq)];const K=n=>`${ticketCalc.seed.valid_from}|${to}|${n}`;for(let i=0;i<40&&!names.every(n=>ticketBanEvalRes[K(n)]?.rows);i++)await W(300);
 ok('整關算完',names.every(n=>ticketBanEvalRes[K(n)]?.rows));ok('最佳禁打有套用',names.every(n=>ticketCalc.bansByLv[to][n].slice().sort().join()===ticketBanEvalRes[K(n)].best.slice().sort().join()));
 ticketBanSimAvg=async()=>{throw new Error('x')};delete ticketBanEvalRes[K(names[0])];Object.keys(kv).forEach(k=>delete kv[k]);renderTicketCalc();await W(800);ok('失敗顯示再試一次',/再試一次/.test(box.textContent)&&!/undefined|NaN/.test(box.textContent));
 ticketBanSimAvg=async()=>[[1e10,3e8]];ticketBanRetry(names[0]);await W(1500);ok('重試成功',!!ticketBanEvalRes[K(names[0])]?.rows);
 // 關掉就停
 ticketBanSimAvg=async(t,b,P,me,c,r,stop)=>{calls.push(r.l);await W(60);if(stop&&stop())throw new Error('stopped');return [[1e10,3e8]]};ticketCalcSet('level',30);await W(600);document.getElementById('ticket-calc-modal').remove();await W(200);const c1=calls.length;await W(800);ok('關掉視窗就停算',calls.length-c1<=1,calls.length-c1);
 await openTicketCalc();const c2=calls.length;await W(800);ok('再打開接著算',calls.length>c2);
 // 真模擬：對稱盤面、沿用
 ticketCalcSet('level',59);document.getElementById('ticket-calc-modal').remove();ticketBanSimAvg=real;
 const cb=ticketBoardCanon,mk=(o)=>Object.fromEntries(TICKET_LOCS.map(k=>[k,{layer:o[k]||'armor'}]));
 ok('禁左手＝禁右手同代號',cb(mk({HandLeft:'banned'})).sig===cb(mk({HandRight:'banned'})).sig);
 ok('左肩左手≠左肩右手',cb(mk({HandLeft:'banned',ArmUpperLeft:'banned'})).sig!==cb(mk({HandRight:'banned',ArmUpperLeft:'banned'})).sig);
 ok('頭≠肚',cb(mk({Head:'banned'})).sig!==cb(mk({ChestUpper:'banned'})).sig);
 return out});console.log(o.join('\n'));console.log('頁面錯誤',errs);if(errs.length||o.some(x=>x[0]==='✗'))process.exitCode=1;
await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
