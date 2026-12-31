'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const extract=(h,a,b)=>h.slice(h.indexOf(a),h.indexOf(b,h.indexOf(a)));
const newSrc=extract(html,'async function raidBestSet(pool','async function raidSimPickPool');
const ctx=(src)=>{const c=vm.createContext({RAID_ATTACKS_PER_CYCLE:6,RAID_MIRROR_CARD:'MirrorForce',raidMainYield:async()=>{}});vm.runInContext(src,c);return c;};
const now=ctx(newSrc);
const old=ctx(process.argv[2]?extract(fs.readFileSync(process.argv[2],'utf8'),'async function raidBestSet(pool','async function raidSimPickPool'):newSrc.replace('const useMask = ids.size <= 64','const useMask = false'));
const body=vm.createContext({raidTargetPlanAllowed:()=>true,raidSimBase:()=>({}),raidSimParallel:async(P,jobs)=>jobs.map(j=>({...j.o,avg:P.values[j.o.tg[0]],final:true})),RAID_SIM_FINAL_RUNS:100});
vm.runInContext(extract(html,'function raidAllBody(','function raidSimProjectedEnv(')+extract(html,'async function raidSimDeck(','// 挑出 n 組'),body);
const plain=x=>JSON.parse(JSON.stringify(x));
let seed=42;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
async function run(){
 const hp={Head:300,ChestUpper:1000,ArmUpperLeft:500,ArmUpperRight:800};
 const env={hp,board:Object.fromEntries(Object.keys(hp).map(k=>[k,{layer:'body'}]))};
 const plans=Object.keys(hp).map(k=>({tg:[k],cap:hp[k]}));
 const best=await body.raidSimDeck({values:{Head:200,ChestUpper:190,ArmUpperLeft:220,ArmUpperRight:220}},env,{},['x','y','z'],plans);
 assert.equal(best.tg[0],'ArmUpperRight');assert.equal(best.avg,220);
 const best2=await body.raidSimDeck({values:{Head:200,ChestUpper:230,ArmUpperLeft:220,ArmUpperRight:220}},env,{},['x','y','z'],plans);
 assert.equal(best2.tg[0],'ChestUpper');
 const mixed={...env,board:{...env.board,Head:{layer:'armor'}}};assert.equal(body.raidAllBody(mixed),false);
 const report=[];for(const size of [44,56,72]){
 const pool=[];for(let i=0;i<100;i++){let cs=new Set();while(cs.size<3){const x=Math.floor(rnd()*size);cs.add(x===0?'MirrorForce':'c'+x);}const o={cards:[...cs],avg:Math.floor((.4+rnd())*1000),tg:[Object.keys(hp)[i%4]],id:i};if(i%8===0)o.fk=['@'+i%3];pool.push(o);}
 pool.sort((a,b)=>b.avg-a.avg);
 const get=async (c)=>{const left={Head:6000,ChestUpper:6000,ArmUpperLeft:6000,ArmUpperRight:6000};const take=o=>{const k=o.tg[0],g=Math.min(left[k],o.avg);left[k]-=g;return {g,k};};const untake=t=>{left[t.k]+=t.g;};const t=performance.now();const out=await c.raidBestSet(pool,6,take,untake,left,true);return {ids:plain(out.map(o=>o.id)),ms:performance.now()-t};};
 const a=await get(old),b=await get(now);assert.deepEqual(a.ids,b.ids);assert.equal(b.ids.length,6);report.push({keys:size,oldMs:Math.round(a.ms),newMs:Math.round(b.ms),same:true});
 }
 console.log(JSON.stringify({bodyPriority:'PASS',bitmask:report},null,2));
}
run().catch(e=>{console.error(e);process.exitCode=1});
