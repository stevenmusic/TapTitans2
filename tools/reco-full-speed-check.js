'use strict';
// Real worker and six-set search on deterministic synthetic decks; not a live guild or mobile benchmark.
// Optional old source folder containing index.html, fastsim.js, raidsim.js, simworker.js.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'..'),SK=require('../raid-sim/skills.json'),S=require('../raid-sim/raidsim'),F=require('../raid-sim/fastsim'),P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{},rangeQ:[.95,1.05]};
const html=fs.readFileSync(root+'/index.html','utf8'),oldDir=process.argv[2];
const read=(dir,f)=>fs.readFileSync(path.join(dir,f),'utf8');
function loaded(src){const c=vm.createContext({module:{exports:{}},require:()=>SK});vm.runInContext(src,c);return c.module.exports;}
const oldS=oldDir?loaded(read(oldDir,'raidsim.js')):S,oldF=oldDir?loaded(read(oldDir,'fastsim.js')):F;
function cut(h,a,b){return h.slice(h.indexOf(a),h.indexOf(b,h.indexOf(a)));}
function worker(sim,fast,src){const w=vm.createContext({RaidSim:sim,FastSim:fast,fetch:async()=>({json:async()=>SK}),importScripts(){},console,performance,setTimeout,postMessage(){}});vm.runInContext(src,w);return w;}
const now=worker(loaded(read(root+'/raid-sim','raidsim.js')),loaded(read(root+'/raid-sim','fastsim.js')),read(root+'/raid-sim','simworker.js')),old=worker(oldS,oldF,oldDir?read(oldDir,'simworker.js'):read(root+'/raid-sim','simworker.js'));
const plain=x=>JSON.parse(JSON.stringify(x)),data=x=>plain(Object.fromEntries(['raw','avg','lo','hi','partDamage','samples','se','breakdown','q25','q75','effectiveCap'].map(k=>[k,x[k]])));
async function fin(w,j){vm.runInContext('JM=0;JMP={}',w);const r=await w.final(P,j.base,j.o,j.runs);return {...r,mx:vm.runInContext('JM',w),mxp:vm.runInContext('JMP',w),completeBounds:w===now};}
function memo(h){const c=vm.createContext({RaidSim:S,RAID_SIM_FINAL_RUNS:100,RAID_SIM_SCREEN_RUNS:16,raidSimJobMemo:new Map(),raidSimMemoIdbMark(){},structuredClone,RAID_ATTACKS_PER_CYCLE:6,RAID_MIRROR_CARD:'MirrorForce',raidMainYield:async()=>{}});vm.runInContext(cut(h,'function raidSimClone(','function raidSimMemoScreen(')+cut(h,'async function raidBestSet(pool','async function raidSimPickPool'),c);return c;}
const c=memo(html),oc=memo(oldDir?read(oldDir,'index.html'):html);
const ids=Object.keys(SK).filter(k=>k!=='DecayingAttack'),board=Object.fromEntries(S.LOCS.map((l,i)=>[l,{layer:'body',cursed:false}])),hpLimits=Object.fromEntries(S.LOCS.map(l=>[l,8e9]));
const plans=[['Head'],['ChestUpper'],['ArmUpperLeft','HandLeft'],['LegUpperLeft'],S.LOCS].map(tg=>({tg,cap:tg.length*8e9,label:''}));
const cases=[];for(let i=0;i<96;i++){const cards=[ids[i%ids.length],ids[(i+7+Math.floor(i/ids.length)*3)%ids.length],ids[(i+17)%ids.length]].sort();if(new Set(cards).size!==3)continue;cases.push({cards,plans,base:{deck:cards.map(k=>[k,60]),board,hpLimits,tau:1400,taps:cards.includes('BattleDrums')?400:600,dur:cards.includes('BattleDrums')?20:30,buff:{supportEffect:.15},mirror:.35,necro:{armor:.1,body:.1,head:.1,chest:.1,limb:.1,enemy:.15}}});}
async function run(w,ctx){const start=performance.now(),screen=[];for(const j of cases)screen.push(await w.screen(P,j.base,j.cards,j.plans,false,null,16));const screenMs=performance.now()-start;
 const sorted=screen.map((o,i)=>({o,i})).sort((a,b)=>b.o.avg-a.o.avg),t=performance.now(),jobs=sorted.slice(0,78).map(({o,i})=>({kind:'f',base:cases[i].base,o,runs:100})),pool=[];
 for(const j of jobs){const r=await fin(w,j);pool.push(r);ctx.raidSimMemoAdd(ctx.raidSimMemoKeyU('p',j),j,r);}
 const finalMs=performance.now()-t,sel=await ctx.raidBestSet(pool.sort((a,b)=>b.avg-a.avg),6,o=>({g:o.avg}),()=>{},null,true);
 const projected=Object.fromEntries(S.LOCS.map(l=>[l,[0,7e9]])),next=jobs.map(j=>({...j,base:{...j.base,hpLimits:Object.fromEntries(S.LOCS.map(l=>[l,7e9])),hp:projected},o:{...j.o,cap:j.o.tg.length*7e9}}));let hit=0;const warm=[],t1=performance.now();
 for(const j of next){const e=ctx.raidSimMemoFindU('p',j,P);if(e){hit++;warm.push(ctx.raidSimMemoFinal(P,j,e));}else warm.push(await fin(w,j));}
 return {screen,finals:pool,selected:sel.map(o=>o.cards.join('+')),total:sel.reduce((s,o)=>s+o.avg,0),count:sel.length,screenMs,finalMs,warmMs:performance.now()-t1,hit,warm};}
(async()=>{
 await Promise.all([vm.runInContext('ready',now),vm.runInContext('ready',old)]);for(const w of [now,old])vm.runInContext('BUSY_MS=1e9',w);
 const a=await run(old,oc),b=await run(now,c);
 assert.equal(b.count,6);assert.deepEqual(plain(a.selected),plain(b.selected));assert.equal(a.total,b.total);assert.deepEqual(a.screen.map(x=>x.avg),b.screen.map(x=>x.avg));assert.deepEqual(a.finals.map(data),b.finals.map(data));assert.deepEqual(a.warm.map(data),b.warm.map(data));assert.equal(b.hit,78);
 // The physical bound must reject a new HP so low that a part can break.
 const j=cases[0],job={kind:'f',base:j.base,o:{tg:['Head'],cap:8e9},runs:100},r=await fin(now,job);
 c.raidSimMemoAdd(c.raidSimMemoKeyU('p',job),job,r);
 assert.equal(c.raidSimMemoFindU('p',{...job,base:{...job.base,hp:{Head:[0,1]}}},P),null);
 // Check the complete physical damage trace against both engines, including the slow fallback path.
 for(const j of cases){const opt={...j.base,targets:['Head','ChestUpper'],trackPart:true,trackBounds:true,trackDamage:true};const fast=F.compile(opt,P,SK);assert(fast);const a=plain(fast(1000)),b=plain(S.simAttack({...opt,seed:1000},P));assert.equal(a.total,b.total);assert.deepEqual(a.by,b.by);assert.deepEqual(a.pd,b.pd);for(const k of S.LOCS)assert(Math.abs((a.partDamage[k]||0)-(b.partDamage[k]||0))<=1e-9*Math.max(1,b.total));}
 console.log(JSON.stringify({candidates:cases.length,finalists:78,selected:b.count,total:b.total,identical:true,screenMs:[Math.round(a.screenMs),Math.round(b.screenMs)],finalMs:[Math.round(a.finalMs),Math.round(b.finalMs)],projectedMs:[Math.round(a.warmMs),Math.round(b.warmMs)],projectedHits:[a.hit,b.hit],boundsParity:cases.length},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
