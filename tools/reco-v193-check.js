'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path'),{performance}=require('node:perf_hooks');
const html=fs.readFileSync(process.argv[2]||path.join(__dirname,'../index.html'),'utf8');
const cut=(h,a,b)=>{const i=h.indexOf(a),j=h.indexOf(b,i+1);assert(i>=0&&j>i,a);return h.slice(i,j);};
const ctx=vm.createContext({console,window:{},raidMainYield:async()=>{},RAID_ATTACKS_PER_CYCLE:6,RAID_MIRROR_CARD:'MirrorForce',RAID_SIM_DFS_STEPS:300000,
 raidSimDeckList:[{cards:['a','b','c'],uses:1},{cards:['d','e','f'],uses:99},{cards:['x','y','z'],uses:2}],raidDeckRefresh:null,
 serverAttackLogCache:[],serverSessionsSummary:[],sessionAttacksCache:new Map(),BY_PART_GAME_SCENARIOS:[],
 raidSimLoadDeckList:async()=>ctx.raidSimDeckList,raidDeckUsesMap:()=>new Map(ctx.raidSimDeckList.map(d=>[d.cards.join('+'),d.uses])),
 RAID_SIM_PROVEN_USES:30,RAID_SIM_VERIFIED_CARDS:[],RAID_SIM_SCEN_MIN:3,RAID_SIM_FAST_N:100});
vm.runInContext([
cut(html,'function raidProjectedHits(','async function raidSimFillRecoDamageInner('),
cut(html,'async function raidBestSetLong(','async function raidSimPickPool('),
cut(html,'async function raidSimCandidateDecks(','async function raidSimProvenSet('),
cut(html,'function raidUseW(','/* 常打程度分數'),
cut(html,'function raidPopChoose(','let RAID_SIM_COMMON_USES'),
].join('\n'),ctx);
let seed=123456;const rand=n=>(seed=(Math.imul(1664525,seed)+1013904223)>>>0)%n;
const part=['Head','ChestUpper','HandLeft','HandRight','LegUpperLeft','LegUpperRight'];
const row=(d,i=0)=>({id:i,tg:Object.keys(d),partDamage:d,avg:Object.values(d).reduce((a,b)=>a+b,0),lo:0,hi:1e9});
const score=rows=>rows.reduce((s,x)=>s+x.avg,0);
function brute(groups,hp){const left={...hp};let best=-1;function dfs(i,tot){if(i===groups.length){best=Math.max(best,tot);return;}for(const o of groups[i]){const hits=ctx.raidProjectedHits(o,hp),d=[];let g=0;for(const [k,v] of hits){const u=Math.min(left[k],v);left[k]-=u;g+=u;d.push([k,u]);}dfs(i+1,tot+g);for(const [k,u] of d)left[k]+=u;}}dfs(0,0);return best;}
(async()=>{
 const candidates=await ctx.raidSimCandidateDecks(null,false);
 assert.equal(candidates.length,3);assert(candidates.some(x=>x.uses===1));assert(candidates.some(x=>x.uses===2));
 assert.equal(ctx.raidUseW(['a','b','c'],new Map(),.5),1);
 assert.equal(ctx.raidPopChoose([{sm:100,decks:[]},{sm:99.9,decks:[]}]).sm,100);
 for(let i=0;i<80;i++){
 const hp=Object.fromEntries(part.map(k=>[k,50+rand(200)])),groups=Array.from({length:3+rand(3)},()=>Array.from({length:3+rand(5)},(_,j)=>row(Object.fromEntries(part.filter(()=>rand(3)>0).map(k=>[k,1+rand(120)])),j)));
 const a=score(ctx.raidJointTargets(groups,hp)),b=brute(groups,hp);assert(Math.abs(a-b)<1e-6,'joint '+i+': '+a+' vs '+b);
 }
 // Real component damage beats a uniform-tap approximation, including damage outside tapped parts.
 const r=(cards,avg,tg,pd)=>({cards,avg,tg,partDamage:pd,final:true});
 const rows=[r(['MirrorForce','a','b'],150,['Head'],{Head:10,ChestUpper:140}),r(['c','d','e'],140,['Head'],{Head:140}),r(['c','f','g'],120,['ChestUpper'],{ChestUpper:120})];
 const h={Head:140,ChestUpper:150},left={...h},vector=o=>Object.entries(o.partDamage);
 const take=o=>{let g=0,d={};for(const [k,x] of vector(o)){const hit=Math.min(left[k],x);left[k]-=hit;d[k]=hit;g+=hit;}return {g,d};};
 const untake=o=>{for(const [k,v] of Object.entries(o.d))left[k]+=v;};
 const pick=await ctx.raidBestSet(rows,2,take,untake,left,true,0,null,vector);
 assert.equal(pick[1].cards[1],'d');assert.equal(Object.values(left).reduce((a,b)=>a+b),290);
 // Compare exact card search using uneven damage distribution with independent brute force.
 for(let q=0;q<32;q++){
   const cap=Object.fromEntries(part.map(k=>[k,100+rand(400)])), hp2={...cap};
   const deckList=Array.from({length:38},(_,i)=>{
      const names=new Set([i%7===0?'MirrorForce':'c'+rand(19)]);while(names.size<3)names.add('c'+rand(19));
      const d=Object.fromEntries(part.filter(()=>rand(2)).map(k=>[k,10+rand(130)]));
      if(!Object.keys(d).length)d[part[0]]=1;
      return r([...names],Object.values(d).reduce((s,x)=>s+x,0),[Object.keys(d)[0]],d);
   }).sort((a,b)=>b.avg-a.avg);
   let best=-1,count=0;
   const used=new Set(), sums=Object.fromEntries(part.map(k=>[k,0]));
   const visit=(i,n,mirror)=>{if(mirror&&n>=count){const v=part.reduce((s,k)=>s+Math.min(sums[k],cap[k]),0);if(n>count){count=n;best=v;}else best=Math.max(v,best);}if(n===4)return;for(let j=i;j<deckList.length;j++){const o=deckList[j];if(o.cards.some(c=>used.has(c)))continue;o.cards.forEach(c=>used.add(c));for(const[k,d]of vector(o))sums[k]+=d;visit(j+1,n+1,mirror||o.cards.includes('MirrorForce'));for(const[k,d]of vector(o))sums[k]-=d;o.cards.forEach(c=>used.delete(c));}};
   visit(0,0,false);
   const pay=o=>{let g=0,d={};for(const [k,x] of vector(o)){let hit=Math.min(hp2[k],x);d[k]=hit;hp2[k]-=hit;g+=hit;}return {g,d};};
   const back=o=>{for(const[k,d]of Object.entries(o.d))hp2[k]+=d;};
   const answer=await ctx.raidBestSet(deckList,4,pay,back,hp2,true,0,null,vector);
   const tx=answer.map(pay), value=tx.reduce((s,x)=>s+x.g,0);
   assert.equal(answer.length,count);assert.equal(value,best,'card vector brute '+q);
   tx.reverse().forEach(back);
 }
 // Stress: many plans use the same thin or saturated body parts. Exact upper bounds prune the combinations.
 const hp=Object.fromEntries(part.map(k=>[k,200])),groups=Array.from({length:6},(_,i)=>Array.from({length:60},(_,j)=>row({[part[(i+j)%6]]:160+((j*7)%39),[part[(i+j+1)%6]]:50+((j*3)%20)},j)));
 let t=performance.now();const now=ctx.raidJointTargets(groups,hp),ms=performance.now()-t;
 const report={jointBruteCases:80,candidatesWithOneUse:true,usageWeight:1,asymmetricExact:true,cardBruteCases:32,groups:6,plansPerGroup:60,newMs:+ms.toFixed(2),newTotal:score(now)};
 if(process.argv[3]){
 const old=vm.createContext({RAID_SIM_DFS_STEPS:300000});
 vm.runInContext(cut(fs.readFileSync(process.argv[3],'utf8'),'function raidProjectedHits(','async function raidSimFillRecoDamageInner('),old);
 t=performance.now();const prev=old.raidJointTargets(groups,hp),oldMs=performance.now()-t;report.oldMs=+oldMs.toFixed(2);report.oldTotal=score(prev);assert(report.newTotal>=report.oldTotal-1e-6);
 }
 const thin=Object.fromEntries(part.map((k,i)=>[k,i<3?150:1e6])), thinGroups=Array.from({length:6},(_,i)=>Array.from({length:60},(_,j)=>row({[part[(i+j)%3]]:100+j%33,[part[(i+j+1)%3]]:40+j%13},j)));
 t=performance.now(); const thinResult=ctx.raidJointTargets(thinGroups,thin);report.thinNewMs=+(performance.now()-t).toFixed(2);report.thinTotal=score(thinResult);assert.equal(report.thinTotal,450);
 if(process.argv[3]){const old=vm.createContext({RAID_SIM_DFS_STEPS:300000});vm.runInContext(cut(fs.readFileSync(process.argv[3],'utf8'),'function raidProjectedHits(','async function raidSimFillRecoDamageInner('),old);t=performance.now();const prev=old.raidJointTargets(thinGroups,thin);report.thinOldMs=+(performance.now()-t).toFixed(2);assert.equal(score(prev),report.thinTotal);}
 // Hard six-deck case: known global HP ceiling proves the adaptive result is within 1%.
 let rng=123;const random=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return Math.floor(rng/4294967296*n);};
 const names=Array.from({length:30},(_,i)=>i?'c'+i:'MirrorForce'), hard=[], seen=new Set(), cap={A:950,B:960,C:930,D:940,E:1e6};
 while(hard.length<300){const cs=[...new Set(Array.from({length:3},()=>names[random(names.length)]))].sort(), key=cs.join('+');if(cs.length!==3||seen.has(key))continue;seen.add(key);const p=['A','B','C','D'][random(4)],q=['A','B','C','D'][random(4)],avg=560+random(120),d={};d[p]=Math.round(avg*.7);d[q]=(d[q]||0)+avg-d[p];hard.push(r(cs,avg,[p],d));}
 hard.sort((a,b)=>b.avg-a.avg);
 const hl={...cap},ht=o=>{let g=0,d={};for(const[k,x]of vector(o)){d[k]=Math.min(hl[k],x);hl[k]-=d[k];g+=d[k];}return {g,d};},hu=o=>{for(const[k,x]of Object.entries(o.d))hl[k]+=x;};
 t=performance.now();const adaptive=await ctx.raidBestSet(hard,6,ht,hu,hl,true,0,null,vector,.01);report.adaptiveMs=+(performance.now()-t).toFixed(2);report.adaptiveTotal=adaptive.map(ht).reduce((s,x)=>s+x.g,0);report.adaptiveUpper=3780;
 assert.equal(adaptive.length,6);assert.equal(new Set(adaptive.flatMap(o=>o.cards)).size,18);assert(report.adaptiveTotal>=report.adaptiveUpper*.99);
 console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
