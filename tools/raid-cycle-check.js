#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const s = require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const line = prefix => s.split('\n').find(l=>l.trim().startsWith(prefix));
const plan = new Function('info0','predicted','env','RAID_ATTACKS_PER_CYCLE', [
  line('function raidCycleEnv('), line('const nextRound = predicted || info0.remaining'),
  line('const info = nextRound ?'), 'return [raidCycleEnv(env,info).mirror,info.remaining,info.used.size]'
].join('\n'));
for (const [remaining,predicted,mirror,expected] of [
  [0,false,0,[.35,6,0]], [0,true,.35,[0,6,0]], [2,false,0,[0,2,1]],
  [3,false,.35,[.35,3,1]], [1,true,.35,[0,6,0]]
]) {
  const env={mirror};
  assert.deepEqual(plan({remaining,used:new Set(['A'])},predicted,env,6),expected);
  assert.equal(env.mirror,mirror);
}
const same=new Function(line('function raidRecoSameTurn(')+'\nreturn raidRecoSameTurn')();
const sig='s2|off||boss|1|0|A|Fa|support|lv60';
assert(same(sig,sig));
for(const changed of [sig.replace('||','|next|'),sig.replace('|1|','|2|'),sig.replace('lv60','lv61')]) assert(!same(sig,changed));
const events={};
let calls=0;
const start=s.indexOf('// 切回前景只');
assert(start>=0);
new Function('window','syncHeaderHeight',s.slice(start,s.indexOf('/* ── Swiper',start)))(
  {addEventListener:(key,f)=>events[key]=f},()=>calls++);
events.pageshow({persisted:true});
assert.equal(calls,1);
assert(!s.includes('檢查新版'));
console.log('PASS: cycle preview, new raid, stale signatures, page restore');
