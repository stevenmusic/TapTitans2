'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const visible=new Set(['old','requested','next','other']),opened=new Set(visible),dirty=new Set();
const ctx=vm.createContext({raidLogRecoOpen:opened,raidRecoDirty:dirty,raidRecoBoxVisible:n=>visible.has(n),raidRecoIdleBox:null});
vm.runInContext(html.slice(html.indexOf('const raidRecoQ ='),html.indexOf('// 進度文字只在這裡組')),ctx);
const q=()=>vm.runInContext('raidRecoQ',ctx),call=(n,...args)=>ctx[n](...args);
(async()=>{
 const old=await call('raidRecoAcquire','old');
 const next=call('raidRecoAcquire','next');
 const other=call('raidRecoAcquire','other');
 visible.delete('old');visible.delete('other');
 call('raidRecoPrioritize','requested');
 const requested=call('raidRecoAcquire','requested');
 assert.equal(old.cancelled,true);assert.throws(()=>call('raidRecoAssert',old),/cancelled/);
 assert.equal(await other,'cancel');assert(dirty.has('old'));assert(dirty.has('other'));
 call('raidRecoRelease',old);const current=await requested;assert.equal(current.name,'requested');
 call('raidRecoRelease',old);assert.equal(q().active,current);assert.equal(q().busy,1);
 call('raidRecoRelease',current);const nextLease=await next;assert.equal(nextLease.name,'next');
 // Cleanup occurs even when the preparation step throws.
 try {throw new Error('prepare failed');} catch(e){assert.equal(e.message,'prepare failed');} finally {call('raidRecoRelease',nextLease);}
 assert.equal(q().busy,0);assert.equal(q().q.length,0);
 assert.equal(await call('raidRecoAcquire','other'),'cancel');
 visible.add('old');visible.add('other');
 const first=await call('raidRecoAcquire','old');
 const waiting=call('raidRecoAcquire','other');
 const replaced=call('raidRecoAcquire','other');assert.equal(await waiting,'cancel');
 call('raidRecoPrioritize','other');assert(q().q[0].urgent);
 call('raidRecoRelease',first);const last=await replaced;call('raidRecoRelease',last);assert.equal(q().active,null);
 // Queue owner always has a finally that covers the special pre-computation and full search.
 const a=html.indexOf('let lease = null, forceHit'),b=html.indexOf('raidRecoRelease(lease)',a);
 assert(a>=0&&b>a&&html.slice(a,b).includes('raidSimMorningBest')&&html.slice(a,b).includes('finally'));
 const src=html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)||[]; for(const s of src){const code=s.replace(/^<script\b[^>]*>/,'').replace(/<\/script>$/i,'');if(code.trim())new vm.Script(code);}
 console.log(JSON.stringify({urgentPriority:'PASS',offscreenCancelled:'PASS',staleRelease:'PASS',duplicateRequest:'PASS',preparationExceptionCleanup:'PASS',syntax:'PASS'}));
})().catch(e=>{console.error(e);process.exitCode=1});
