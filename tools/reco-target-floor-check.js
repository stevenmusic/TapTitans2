#!/usr/bin/env node
// Offline regression: no live raid or server writes.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('node:assert/strict');
const html = fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
const between=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j);};
const one=a=>{const m=html.split('\n').find(l=>l.trimStart().startsWith(a));assert(m,a);return m;};
const context = vm.createContext({ console, window:{}, raidMainYield:async()=>{}, raidSimDeckBanned:()=>false, RAID_SIM_EXCLUDE:new Set(), RAID_ATTACKS_PER_CYCLE:6, RAID_MIRROR_CARD:'MirrorForce' });
vm.runInContext([
    between('        const CARD_LIMITS = {','        const byPartCache'),
    between('        const BY_PART_RECO_PART_SETS = {','        // 說服力門檻'),
    between('        function raidTargetAllowed','        const raidSimPickInflight'),
    one('const RAID_RECO_WEAK ='),between('        async function raidRecoBalancedPick','        // 這個人平常每刀傷害'),
    between('        async function raidBestSetLong','        async function raidSimPickPool'),
    'this.t={raidTargetAllowed,raidTargetPlanAllowed,raidSimPartFns,raidBestSet,raidRecoBalancedPick};'
].join('\n'), context);
const t=context.t, deck=['MirrorForce','ExecutionersAxe','InnerTruth'];
const limbs=['ArmUpperLeft','ArmUpperRight','HandLeft','HandRight','LegUpperLeft','LegUpperRight'];
const parts=['Head','ChestUpper',...limbs];
const scene=Object.fromEntries(parts.map(k=>[k,'body']));
const eq=(a,b)=>assert.deepEqual(Array.from(a),b);
eq(t.raidSimPartFns(scene,false).hitParts(deck),['Head','ChestUpper']);
assert(!t.raidTargetPlanAllowed(deck,['Head','ChestUpper',...limbs.slice(0,2)]));
assert(t.raidTargetPlanAllowed(deck,['ChestUpper']));
assert(t.raidTargetPlanAllowed(deck,['Head','ChestUpper']));
eq(t.raidSimPartFns({...scene,Head:'banned',ChestUpper:'skeleton'},false).hitParts(deck),[]);
eq(t.raidSimPartFns(scene,true).hitParts(['MirrorForce','ExecutionersAxe','LimbSupport']),[]);
eq(t.raidSimPartFns(scene,true).hitParts(['MirrorForce','SkullBash','ExecutionersAxe']),['Head']);
eq(t.raidSimPartFns(scene,true).hitParts(['MirrorForce','BurstBoost','AstralEcho']),parts);
const row=(cards,avg,tg=['Head'])=>({cards,avg,tg,final:true});
const a=[row(['a','b','c'],935),row(['d','e','f'],758.8),row(['g','h','i'],744.3),row(['j','k','l'],711.3),row(['MirrorForce','m','n'],378.8),row(['MirrorForce','a','p'],620),row(['q','r','s'],560)];
const pick=(rows,n,minimum=0,hp=null,needM=true)=>t.raidBestSet(rows.slice().sort((a,b)=>b.avg-a.avg),n,o=>({g:o.avg}),()=>{},hp,needM,minimum);
(async()=>{
 const old=await pick(a,5);
 assert.equal(old.length,5);assert.equal(Math.min(...old.map(x=>x.avg)),378.8);
 const balanced=await t.raidRecoBalancedPick(a,5,5,746,0,true,(rows,n,f)=>pick(rows,n,f));
 assert.equal(balanced.length,5);assert(Math.min(...balanced.map(o=>o.avg))>=746*.7);
 assert.equal(balanced.filter(o=>o.cards.includes('MirrorForce')).length,1);
 assert.equal(new Set(balanced.flatMap(o=>o.cards)).size,15);
 // If no complete team reaches 70%, tiered fallback still retains count and MirrorForce.
 const fallback=await t.raidRecoBalancedPick(a.slice(0,5),5,5,746,0,true,(rows,n,f)=>pick(rows,n,f));
 assert.equal(fallback.length,5);assert.equal(fallback.filter(o=>o.cards.includes('MirrorForce')).length,1);
 // Two hits on a 1000-HP target cannot both clear a 500-damage floor, even when each looks strong alone.
 const b=[row(['a','b','c'],650),row(['d','e','f'],640),row(['g','h','i'],550,['ChestUpper'])];
 const hp={Head:1000,ChestUpper:1000},left={...hp};
 const take=o=>{let g=0;const d={};for(const k of o.tg){const x=Math.min(left[k],o.avg/o.tg.length);left[k]-=x;d[k]=x;g+=x;}return {g,d};};
 const undo=x=>{for(const [k,v] of Object.entries(x.d))left[k]+=v;};
 const capped=await t.raidBestSet(b,2,take,undo,left,false,500);
 assert.equal(capped.length,2);assert(capped.some(o=>o.tg.includes('ChestUpper')));
 // Multiple delayed Burst decks compete together; a weaker Void is not reserved.
 const futureDecks=Array.from({length:6},(_,i)=>({...row([i===0?'MirrorForce':'x'+i,'y'+i,'z'+i],1000-i*10),...(i<3?{reserve:'curse:'+i,curseLater:true}:{})}));
 const weakVoid={...row(['CrushingVoid','v1','v2'],500),reserve:'void'};
 const best=await pick(futureDecks.concat(weakVoid),6,0,null,true);
 assert.equal(best.length,6);assert.equal(best.filter(o=>o.curseLater).length,3);assert(!best.some(o=>o.cards.includes('CrushingVoid')));
 const strongVoid={...weakVoid,avg:1200};
 const stronger=await pick(futureDecks.concat(strongVoid),6,0,null,true);
 assert(stronger.some(o=>o.cards.includes('CrushingVoid')));
 console.log('PASS: head/torso-only, incompatible targeting, unrestricted cards, 5-deck minimum, mirror, no duplicates, fallback, residual HP floor');
})().catch(e=>{console.error(e);process.exitCode=1});
