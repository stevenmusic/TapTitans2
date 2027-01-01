'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{performance}=require('node:perf_hooks');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..')),html=fs.readFileSync(root+'/index.html','utf8');
const cut=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const ctx=vm.createContext({performance,console,raidSimPool:null,raidTargetPlanAllowed:()=>true,raidSimPartFns:()=>({hitParts:()=>parts}),RAID_SIM_SINGLE:new Set(['TotemFairySkill']),raidArmorFirstPlans:(e,c,p)=>p.filter(()=>true),raidKeepPlans:(e,c,p)=>p,raidMorningFull:()=>true});
vm.runInContext(cut('const RAID_PART_ADJ =','// 保留最多原選定部位')+cut('const raidDeckPlanTemplates =','async function deckSimRun()'),ctx);
const parts=Array.from(vm.runInContext('Object.keys(RAID_PART_ADJ)',ctx)),adj=vm.runInContext('RAID_PART_ADJ',ctx);
const original=tg=>{if(tg.length<=1)return true;const p=new Set(tg),q=[tg[0]];p.delete(tg[0]);while(q.length)for(const x of adj[q.pop()]||[])if(p.delete(x))q.push(x);return !p.size;};
for(let m=0;m<256;m++){const tg=parts.filter((_,i)=>m&(1<<i));assert.equal(ctx.raidPartsConnected(tg),original(tg),tg.join());}
const env={hp:Object.fromEntries(parts.map((k,i)=>[k,1e9+i*1e8])),board:Object.fromEntries(parts.map(k=>[k,{layer:'armor'}]))};
const legacy=(hp,single=false)=>{const out=[];for(let mask=1;mask<1<<hp.length;mask++){if(single&&(mask&(mask-1)))continue;const tg=hp.filter((_,i)=>mask&(1<<i));if(!original(tg))continue;const cap=tg.reduce((s,k)=>s+env.hp[k],0);if(cap>0&&tg.every(k=>env.hp[k]>0))out.push({tg,cap,label:''});}return out;};
const plain=x=>JSON.parse(JSON.stringify(x));for(const single of [false,true])assert.deepEqual(plain(ctx.raidDeckDamageTemplates(env,parts,single,'')),legacy(parts,single));
const n=2000;let t=performance.now();for(let i=0;i<n;i++)legacy(parts,i%2===0);const old=performance.now()-t;t=performance.now();for(let i=0;i<n;i++)ctx.raidDeckDamageTemplates(env,parts,i%2===0,'');const speed=performance.now()-t;
const p=ctx.deckDamagePlans(env,['a','b','c']).plans;p[0].tg.push('bogus');assert(!ctx.deckDamagePlans(env,['a','b','c']).plans[0].tg.includes('bogus'));env.hp[parts[0]]=12345;assert.deepEqual(plain(ctx.raidDeckDamageTemplates(env,parts,false,'')),legacy(parts));
vm.runInContext(cut('const raidSimWorkerSlots =','function raidSimPoolGet()')+cut('function raidSplitMaskState(pool)','function raidBossId()'),ctx);
for(const size of [44,72]){
 const pool=Array.from({length:size},(_,i)=>({cards:['c'+i,'c'+((i+1)%size),'c'+((i+2)%size)]})),m=ctx.raidSplitMaskState(pool),used=new Set(),chosen=[];
 for(let i=0;i<pool.length;i++){const o=pool[i];assert.equal(m.free(o),!o.cards.some(c=>used.has(c)));if(m.free(o)){chosen.push(o);m.add(o);o.cards.forEach(c=>used.add(c));}}
 for(const o of pool)assert.equal(m.free(o),!o.cards.some(c=>used.has(c)));
 for(let i=0;i<size;i++)assert.equal(m.has('c'+i),used.has('c'+i));
 for(const o of chosen){m.del(o);o.cards.forEach(c=>used.delete(c));}
 assert.equal(m.free(pool[0]),true);
}

(async()=>{
 const w={},order=[],unlock=await ctx.raidSimWorkerAcquire(w,false);
 const low=ctx.raidSimWorkerAcquire(w,true).then(r=>{order.push('low');r();});
 const high=ctx.raidSimWorkerAcquire(w,false).then(r=>{order.push('high');r();});
 assert.deepEqual(order,[]);unlock();unlock();await Promise.all([low,high]);assert.deepEqual(order,['high','low']);
 let active=0,max=0,complete=0;
 await Promise.all(Array.from({length:12},()=>ctx.raidSimWorkerAcquire(w,false).then(async r=>{active++;max=Math.max(max,active);await new Promise(ok=>setTimeout(ok,1));active--;complete++;r();})));
 assert.equal(max,1);assert.equal(complete,12);
 const fail=[],pool={ws:[{terminate(){fail.push('term')}}],wait:new Map([[1,{ng:e=>fail.push(e.message)}],[2,{ng:e=>fail.push(e.message)}]])};ctx.raidSimPoolFail(pool,'stall');ctx.raidSimPoolFail(pool,'stall');assert.deepEqual(fail,['term','stall','stall']);assert.equal(pool.wait.size,0);
 assert.match(html,/const RAID_SIM_SCREEN_RUNS = 16, RAID_SIM_FINAL_RUNS = 100/);
 console.log(JSON.stringify({connectedMasks:256,templatesEqual:true,isolatedTemplates:true,templateCases:n,oldMs:Math.round(old),newMs:Math.round(speed),workerMaxInFlight:max,priority:'PASS',poolFailure:'PASS',splitMask:'PASS',screenRuns:16,finalMinRuns:100}));
})().catch(e=>{console.error(e);process.exitCode=1});
