#!/usr/bin/env node
// Offline regression: node tools/performance-check.js [path/to/index.html]
const assert = require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const html=fs.readFileSync(process.argv[2]||path.resolve(__dirname,'../index.html'),'utf8');
const between=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)};
const line=a=>{const l=html.split('\n').find(l=>l.trimStart().startsWith(a));assert(l,a);return l};
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))if(m[1].trim())new vm.Script(m[1]);
const sa = ['2026-12-30T14:30:15Z','2026-12-27T14:30:14Z','2026-12-22T14:30:58Z','2026-12-17T15:35:09Z','2026-12-01T00:00:00Z'], starts=sa.map(x=>Date.parse(x)-1);
const data=Object.fromEntries(sa.map((a,i)=>['k'+i,{ts:Date.parse(a)+1000,v:22,exp:1e6,t:1000,by:{A:999000},tg:['Head']}]));
const ss=sa.map((startedAt,i)=>({startedAt,buffType:i===0||i===3?'support':'burstDamage',attackCount:600}));
function setup(cacheValue=null){
 let requests=[], writes=[], pending=[], delayFetch=null, renders=0, cacheReads=0;
 const c=vm.createContext({console,URL,RAID_RECO_VER:170,serverSessionsSummary:ss,raidSessionFilter:null,serverAttackLogCache:[],raidLogDemoActive:false,RAID_DEFAULT_RELAY_URL:'https://example.invalid',raidLogPanelShown:()=>true,raidLogScheduleRender(){renders++},raidReplayStale:()=>false,
 document:{visibilityState:'visible',hidden:false},ncGet:async()=>{cacheReads++;return cacheValue},ncPut:async(k,v)=>writes.push([k,v]),
 raidCsExpBy:new Map(),raidCsExpMem:new Map(),raidDeckCalAt:123,setTimeout:(fn,ms)=>{let obj={fn,ms,active:true};pending.push(obj);return obj},clearTimeout:t=>{if(t)t.active=false},
 fetch:async url=>{const t=Number(new URL(url).searchParams.get('since'));requests.push(t); if(delayFetch)await delayFetch;return {ok:true,json:async()=>({sim:Object.fromEntries(Object.entries(data).filter(([,v])=>v.ts>=t)),status:{ver:22,done:19996,queue:0,busy:false}})}}});
 vm.runInContext([line('const raidSimExpMap ='),line('let raidSimExpAt ='),line('const raidSimExpKey ='),
 between('        let raidSimExpFullAt =','        /* 省 Render 流量：'),
 between('        let raidSimExpSaveT =','        // 攻擊紀錄面板真的出現在畫面上'),
 'this.t={raidSimExpScopeStart,raidSimExpBaseStart,raidSimExpLoad,raidSimExpMap,get since(){return raidSimExpLoadedSince},get needs(){return raidSimExpNeedFull},force(){raidSimExpAt=0},get busy(){return raidSimExpLoading}};'].join('\n'),c);
 return {c,api:c.t,requests,writes,pending,get cacheReads(){return cacheReads},get renders(){return renders},delay(p){delayFetch=p}};
}
(async()=>{
 const h=setup(); assert.equal(h.api.raidSimExpScopeStart(),starts[3]);
 await h.api.raidSimExpLoad(); assert.deepEqual(h.requests,[starts[3]]);assert.equal(h.api.raidSimExpMap.size,4);assert(h.renders>0);assert.equal(h.c.raidDeckCalAt,0);assert.equal(h.cacheReads,1);
 h.api.force(); await h.api.raidSimExpLoad(); assert.equal(h.requests.length,2);assert(h.requests[1]>starts[0]-60*60*1000);assert(!h.api.needs,'overall server record count must not trigger full reload');
 // Older history bypasses one-minute throttle; all-history analysis remains explicit.
 h.c.raidSessionFilter={startedAt:sa[4]};await h.api.raidSimExpLoad();assert.equal(h.requests.at(-1),starts[4]);assert.equal(h.api.raidSimExpMap.size,5);
 await h.api.raidSimExpLoad(true);assert.equal(h.requests.at(-1),0);
 for(const timer of h.pending)if(timer.active&&timer.ms===5000)await timer.fn();
 assert.equal(h.writes.at(-1)[0],'attack-sim-scoped-v1');assert.equal(Object.keys(h.writes.at(-1)[1].sim).length,4);
 // Cache restore must repaint even if no changed incremental records.
 const c=setup(h.writes.at(-1)[1]); await c.api.raidSimExpLoad();assert.equal(c.api.raidSimExpMap.size,4);assert(c.renders>0);assert(c.requests[0]>starts[3]);
 // Concurrent same-range requests coalesce, older requests queue exactly once.
 const q=setup();let release; q.delay(new Promise(r=>release=r));const a=q.api.raidSimExpLoad();const b=q.api.raidSimExpLoad();q.c.raidSessionFilter={startedAt:sa[4]};const older=q.api.raidSimExpLoad();release();await Promise.all([a,b,older]);assert.deepEqual(q.requests,[starts[3],starts[4]]);
 assert(!q.api.busy);
 // Failed response doesn't mark scope as loaded; later explicit call can retry.
 const f=setup(); f.c.fetch=async()=>({ok:false});await f.api.raidSimExpLoad();assert.equal(f.api.since,Infinity);assert(!f.api.busy);
 // Local recommendation cache still uses versioned keys, no network fetch, parse reused across repeated lookups.
 const storage=new Map();let parseN=0;
 const j=vm.createContext({localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},JSON:{parse(s){parseN++;return JSON.parse(s)},stringify:JSON.stringify},Date});
 vm.runInContext(between("        const RECO_LOCAL_KV =", "        async function kvGetMany")+'\nthis.api={recoLocalGet,recoLocalSet,recoLocalKey};',j);
 assert(j.api.recoLocalKey('recorun_v170_abc'));j.api.recoLocalSet('recorun_v170_abc',{n:6});let n=parseN;for(let i=0;i<20;i++)assert.equal(j.api.recoLocalGet('recorun_v170_abc').n,6);assert.equal(parseN,n);
 storage.set('tt2_reco_local_kv_v1',JSON.stringify({recorun_v170_abc:{at:Date.now(),data:{n:4}}}));assert.equal(j.api.recoLocalGet('recorun_v170_abc').n,4);assert.equal(parseN,n+1);
 // Header numbers/row index change without detaching the existing recommendation button.
 function node(tag,attrs={},children=[],data='') {
  return {nodeName:tag,nodeType:tag==='#text'?3:1,childNodes:children,data,attrs:{...attrs},
   getAttributeNames(){return Object.keys(this.attrs)},getAttribute(k){return this.attrs[k]??null},
   hasAttribute(k){return Object.hasOwn(this.attrs,k)},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
   isEqualNode(o){return this.nodeName===o.nodeName&&this.data===o.data&&JSON.stringify(this.attrs)===JSON.stringify(o.attrs)&&this.childNodes.length===o.childNodes.length&&this.childNodes.every((c,i)=>c.isEqualNode(o.childNodes[i]))}};
 }
 const header=(idx,dmg)=>node('DIV',{'data-ridx':String(idx)},[node('BUTTON',{onclick:'recommend('+idx+')'},[node('#text',{},[],'推薦')]),node('SPAN',{},[node('#text',{},[],dmg)])]);
 const previous=header(1,'200M'),active=header(1,'200M'),incoming=header(2,'300M'),button=active.childNodes[0];
 const dom=vm.createContext({document:{createElement:()=>({content:{firstElementChild:previous}})}});
 vm.runInContext(between('        function raidLogPatchHeader','        let raidLogRenderTimer')+'\nthis.patch=raidLogPatchHeader;',dom);
 assert(dom.patch(active,incoming,'<div>old</div>'));assert.equal(active.childNodes[0],button);assert.equal(button.getAttribute('onclick'),'recommend(2)');assert.equal(active.childNodes[1].childNodes[0].data,'300M');
 // Batch frequent background UI updates until input stops.
 let quiet=false,draws=0,queue=[];
 const ui=vm.createContext({document:{hidden:false,addEventListener(){}},raidLogPanelShown:()=>true,raidUiInteracting:()=>!quiet,renderRaidLogQueryResult(){draws++},setTimeout(fn){queue.push(fn);return queue.length},clearTimeout(){}});
 vm.runInContext(between('        let raidLogRenderTimer','        // 使用者自己的搜尋')+'\nthis.schedule=raidLogScheduleRender;',ui);
 ui.schedule();ui.schedule();ui.schedule();assert.equal(queue.length,1);queue.shift()();assert.equal(draws,0);assert.equal(queue.length,1);quiet=true;queue.shift()();assert.equal(draws,1);
 assert(html.includes("const RAID_RECO_VER = 170;"),'performance-only must preserve recommendation cache');
 assert(!html.includes("let raidRecoMineBusy ="),'background prewarm removed');
 assert(html.includes("await raidSimExpLoad(true)"),'explicit historical analytics can read all history');
 assert(html.includes("raidUiInteracting() || raidRecoActive()"),'background work yields to interaction');
 console.log('PASS: syntax, scoped first load, historical expansion, simultaneous request coalescing, failed response, cache restore/reuse, stable recommendation button, batched background paint, existing recommendation version');
})().catch(e=>{console.error(e);process.exitCode=1});
