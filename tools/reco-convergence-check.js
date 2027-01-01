'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..')),html=fs.readFileSync(root+'/index.html','utf8');
const cut=(h,a,b)=>h.slice(h.indexOf(a),h.indexOf(b,h.indexOf(a)));
const ctx=vm.createContext({RAID_ATTACKS_PER_CYCLE:6,RAID_MIRROR_CARD:'MirrorForce',raidMainYield:async()=>{}});
vm.runInContext(cut(html,'async function raidBestSet(pool','async function raidSimPickPool'),ctx);
let old=null;if(process.argv[3]){old=vm.createContext({RAID_ATTACKS_PER_CYCLE:6,RAID_MIRROR_CARD:'MirrorForce',raidMainYield:async()=>{}});vm.runInContext(cut(fs.readFileSync(process.argv[3],'utf8'),'async function raidBestSet(pool','async function raidSimPickPool'),old);}
const M='MirrorForce',score=o=>o.avg,keys=o=>o.cards.concat(o.fk||[]);
const hpScore=hp=>o=>o.reserve||o.flakLater?o.avg:o.tg.reduce((s,k)=>s+Math.min(o.avg/o.tg.length,hp[k]||0),0);
let rng=9027;const rand=()=>((rng=Math.imul(1664525,rng)+1013904223|0)>>>0)/4294967296;
function make(n,size,shape=0){const deck=[];for(let i=0;i<n;i++){const k=new Set();while(k.size<3){const x=Math.floor(rand()*size);k.add(x===0?M:'c'+x);}if(shape===1&&i%4===0){k.delete(k.values().next().value);k.add('Morning');}const avg=shape===2?1000-i/10:Math.round(1500*Math.pow(rand(),1.5)+150);const o={id:i,cards:[...k],avg,tg:['p'+i%8]};if(i%13===0)o.fk=['@'+i%3];if(i%17===0)o.reserve='void';deck.push(o);}return deck.sort((a,b)=>b.avg-a.avg);}
function setup(hp){const left={...hp};return {left,take(o){if(o.reserve)return {g:o.avg};const k=o.tg[0],g=Math.min(o.avg,left[k]||0);left[k]-=g;return {k,g};},untake(x){if(x.k)left[x.k]+=x.g;}};}
function feasible(rows,quotas,lists,mirror,hp,floor=0){if(rows.length!==quotas.reduce((a,b)=>a+b,0))return -Infinity;const used=new Set(),count=lists.map(()=>0),s=setup(hp);let sum=0;for(const o of rows){const i=lists.findIndex(L=>L.includes(o));if(i<0||keys(o).some(k=>used.has(k)))return -Infinity;keys(o).forEach(k=>used.add(k));count[i]++;const t=s.take(o);if(t.g<floor)return -Infinity;sum+=t.g;}if(count.some((x,i)=>x!==quotas[i])||mirror!==null&&rows.some(o=>o.cards.includes(M))!==mirror)return -Infinity;return sum;}
function brute(lists,quotas,mirror,hp,floor=0){let max=-Infinity,pick=[];function side(s,start,need){if(s===lists.length){max=Math.max(max,feasible(pick,quotas,lists,mirror,hp,floor));return;}if(!need){side(s+1,0,quotas[s+1]||0);return;}for(let i=start;i<=lists[s].length-need;i++){const o=lists[s][i];if(pick.some(x=>keys(x).some(k=>keys(o).includes(k))))continue;pick.push(o);side(s,i+1,need-1);pick.pop();}}side(0,0,quotas[0]);return max;}
(async()=>{
 const report=[];let removed=0,total=0,exact=0,full=0,oldMs=0,newMs=0;
 for(let i=0;i<36;i++){
  const L=make(32,i%3===0?70:26,i%3),N=make(32,26,i%3).map(o=>({...o,id:o.id+100})),lists=i%2?[L,N]:[L],quotas=i%2?[1,2]:[3],mirror=i%4===0?false:i%4===1?true:null,hp=Object.fromEntries(Array.from({length:8},(_,j)=>['p'+j,i%3===0?650:5000])),floor=i%5===0?300:0;
  const f=rows=>feasible(rows,quotas,lists,mirror,hp,floor),r=ctx.raidConvergePools(lists,quotas,hpScore(hp),keys,mirror,f);
  assert.equal(brute(lists,quotas,mirror,hp,floor),brute(r.lists,quotas,mirror,hp,floor),'brute parity '+i);exact++;removed+=r.removed;total+=lists.flat().length;if(r.seed)assert(r.score===f(r.seed));
 }
 for(let i=0;i<12;i++){
  const L=make(240,44,i%3),hp=Object.fromEntries(Array.from({length:8},(_,j)=>['p'+j,i%3===0?750:5000])),mirror=true,floor=i%2===0?400:0;
  const run=async c=>{let s=setup(hp),t=performance.now();let result=await c.raidBestSet(L,6,s.take,s.untake,s.left,mirror,floor);for(const k of Object.keys(hp))assert(Math.abs(s.left[k]-hp[k])<1e-7);return {result,ms:performance.now()-t,value:feasible(result,[result.length],[L],mirror,hp,floor)};};
  const r=ctx.raidConvergePools([L],[6],hpScore(hp),keys,true,rows=>feasible(rows,[6],[L],true,hp,floor));const b=await run(ctx);newMs+=b.ms; if(b.result.length===6)full++;let a;if(old){a=await run(old);oldMs+=a.ms;assert(b.result.length>=a.result.length);if(b.result.length===a.result.length)assert(b.value+1e-6>=a.value,JSON.stringify({i,old:a.value,new:b.value}));}report.push({i,initial:L.length,remaining:r.lists[0].length,removed:r.removed,oldMs:a?Math.round(a.ms):null,newMs:Math.round(b.ms),oldTotal:a?.value,newTotal:b.value});removed+=r.removed;total+=L.length;
 }
 // Use the real simulator's cap calculation; deterministic workers isolate dispatch pruning.
 const RaidSim=require(root+'/raid-sim/raidsim.js'), hp={Head:1000,ChestUpper:900,ArmUpperLeft:20,ArmUpperRight:30,ArmLowerLeft:40,ArmLowerRight:50,LegLeft:60,LegRight:70};
 const board=Object.fromEntries(Object.keys(hp).map(k=>[k,{layer:'body'}])),env={hp,board},plans=[];
 for(const a of Object.keys(hp))for(const b of Object.keys(hp))if(a!==b)plans.push({tg:[a,b],cap:hp[a]+hp[b]});
 let jobsRun=0;
 const body=vm.createContext({RaidSim,raidTargetPlanAllowed:()=>true,raidSimBase:()=>({board,hpLimits:hp,deck:[['Dummy',60]]}),raidSimParallel:async(P,jobs)=>jobs.map(j=>{jobsRun++;return {...j.o,avg:Math.min(930,RaidSim.attackCap(j.base,j.o.tg,j.o.cap)),final:true};}),RAID_SIM_FINAL_RUNS:100});
 vm.runInContext(cut(html,'function raidAllBody(','function raidSimProjectedEnv(')+cut(html,'async function raidSimDeck(','// 挑出 n 組'),body);
 const best=await body.raidSimDeck({},env,{},['a','b','c'],plans),prunedJobs=jobsRun;jobsRun=0;
 const entire=await body.raidSimDeck({},env,{},['a','b','c'],plans,true);
 assert.equal(entire.length,plans.length);assert.equal(jobsRun,plans.length);assert.equal(best.avg,entire[0].avg);assert.deepEqual(JSON.stringify(best.tg),JSON.stringify(entire[0].tg));assert(prunedJobs<jobsRun);
 // No feasible seed must not prune any candidates.
 const blocked=make(32,44);const noSeed=ctx.raidConvergePools([blocked],[6],score,keys,true,()=>-Infinity);assert.equal(noSeed.removed,0);
 console.log(JSON.stringify({targetPlans:{full:jobsRun,pruned:prunedJobs,unchanged:true},bruteCases:exact,fullSix:full,candidates:total,removed,removedPct:+(100*removed/total).toFixed(1),oldMs:Math.round(oldMs),newMs:Math.round(newMs),cases:report},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
