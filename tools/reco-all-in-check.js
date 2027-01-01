'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const html=fs.readFileSync(path.resolve(process.argv[2]||path.join(__dirname,'../index.html')),'utf8');
const between=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j);};
const line=a=>{const l=html.split('\n').find(l=>l.trimStart().startsWith(a));assert(l,a);return l;};
const ctx=vm.createContext({console,window:{},raidMainYield:async()=>{},RAID_ATTACKS_PER_CYCLE:6,RAID_MIRROR_CARD:'MirrorForce'});
vm.runInContext([line('const raidRecoNowOnly ='),between('        async function raidBestSetLong','        async function raidSimPickPool'),'this.t={raidRecoNowOnly,raidBestSet};'].join('\n'),ctx);
const {raidRecoNowOnly,raidBestSet}=ctx.t;
const row=(cards,avg,tg=['Head'])=>({cards,avg,tg,final:true});
const now=[row(['a','b','c'],935),row(['d','e','f'],758.8),row(['g','h','i'],744.3),row(['j','k','l'],711.3),row(['MirrorForce','m','n'],378.8),row(['q','r','s'],560),row(['MirrorForce','a','p'],620),row(['CrushingVoid','x','y'],100)];
const future=['voidLater','msLater','finLater','flakLater','curseLater','nextBoss','reserve'].map((k,i)=>({...row(['F'+i,'G'+i,'H'+i],2000),[k]:true}));
const sort=rows=>Array.from(rows).sort((a,b)=>b.avg-a.avg);
const pick=(rows,n,minimum=0,hp=null)=>{
 const left=hp&&{...hp};const take=o=>{if(!left)return {g:o.avg};const d={};let g=0;for(const k of o.tg){const x=Math.min(left[k]||0,o.avg/o.tg.length);left[k]-=x;d[k]=x;g+=x;}return {g,d};};
 const undo=o=>{if(left)for(const [k,d] of Object.entries(o.d))left[k]+=d;};
 return raidBestSet(sort(rows),n,take,undo,left,true,minimum);
};
(async()=>{
 const eligible=raidRecoNowOnly(now.concat(future));assert.equal(eligible.length,now.length);
 const best=await pick(eligible,6);assert.equal(best.length,6);
 assert.equal(new Set(best.flatMap(o=>o.cards)).size,18);
 assert.equal(best.filter(o=>o.cards.includes('MirrorForce')).length,1);
 assert(!best.some(o=>o.cards.includes('CrushingVoid')));assert.equal(best.reduce((s,o)=>s+o.avg,0),4088.2);
 assert(best.some(o=>o.avg===378.8)); // no arbitrary per-deck floor
 const better=await pick(raidRecoNowOnly(now.concat([{...now[7],avg:1100}])),6);
 assert(better.some(o=>o.cards.includes('CrushingVoid')));
 const hp={Head:2000,ChestUpper:3000};
 const capped=await pick(eligible.concat([row(['u','v','w'],900,['ChestUpper'])]),6,0,hp);
 assert(capped.some(o=>o.tg.includes('ChestUpper')));
 assert(html.includes('allIn ? pickN(candidates,n,0) : raidRecoBalancedPick'));
 assert(html.includes('if (!allIn && raidCurseWaitParts(env).length)'));
 assert(html.includes('if (!allIn && !fast && !info.quick && raidFinCurrentReady(env))'));
 assert(html.includes("peaks.push({...o,reserve:'fin'"));
 assert(!html.includes('raidRecoFinBgRun('));
 // 凱旋組可以在當前盤面競爭；未來凱旋在梭哈仍排除。
 const fin=row(['FinisherAttack','x','y'],1050);
 const finPick=await pick(raidRecoNowOnly(now.concat([fin])),6);
 assert(finPick.some(o=>o.cards.includes('FinisherAttack')));
 const lowFin={...fin,avg:50};
 const noFin=await pick(raidRecoNowOnly(now.concat([lowFin])),6);
 assert(!noFin.some(o=>o.cards.includes('FinisherAttack')));
 assert(!raidRecoNowOnly([ {...fin,finLater:true} ]).length);
 assert(html.includes('allIn: true, armorFirst: null'));
 assert(html.includes("raidNextOn = () => raidSpecialPref !== false"));
 console.log('PASS: current-only six, no reserve, no minimum damage floor, optional Void, MirrorForce, unique cards, remaining HP');
})().catch(e=>{console.error(e);process.exitCode=1});
