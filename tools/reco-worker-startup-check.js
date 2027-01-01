'use strict';
// Browser classic workers share one global lexical environment with importScripts.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path'), {performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'../raid-sim'), read=f=>fs.readFileSync(path.join(root,f),'utf8'), skills=JSON.parse(read('skills.json'));
const messages=[], errors=[], ctx=vm.createContext({console:{...console,error:(...a)=>errors.push(a)},performance,setTimeout,clearTimeout,fetch:async()=>({json:async()=>skills}),postMessage:m=>messages.push(m),onmessage:null});
ctx.self=ctx;
ctx.importScripts=(...urls)=>urls.forEach(url=>vm.runInContext(read(url.split('?')[0]),ctx,{filename:url}));
(async()=>{
 vm.runInContext(read('simworker.js'),ctx,{filename:'simworker.js'});
 await vm.runInContext('ready',ctx);
 assert.equal(vm.runInContext('fastOn',ctx),true);
 const S=ctx.RaidSim,P={...S.P0,...JSON.parse(read('calibration.json')),deckK:{},rangeQ:[.95,1.05]};
 const cards=Object.keys(skills).slice(0,3),tg=['Head'],cap=1e10;
 const base={deck:cards.map(k=>[k,60]),board:Object.fromEntries(S.LOCS.map(k=>[k,{layer:'body',cursed:false}])),hpLimits:Object.fromEntries(S.LOCS.map(k=>[k,cap])),tau:1450,taps:600,dur:30};
 const o={cards,tg,cap},jobs=[{kind:'s',base,cards,plans:[{tg,cap,label:''}]},{kind:'f',base,o}];
 const t=performance.now();
 await ctx.onmessage({data:{id:1,P,pk:'test',busy:1e9,rest:1,jobs}});
 assert.equal(messages[0]?.error,undefined);
 const [screen,final]=messages[0].out;
 assert(Number.isFinite(screen.avg)&&screen.avg>0);
 assert(Number.isFinite(final.avg)&&final.avg>0);
 assert(final.samples>=100&&final.samples<=400);
 const expected=S.finalEstimate(o,S.simFinal({...base,targets:tg,trackPart:true,trackDamage:true},P,100,cap),P.rangeQ);
 assert.equal(final.avg,expected.avg);assert.equal(final.samples,expected.samples);
 await ctx.onmessage({data:{id:2,pk:'test',jobs:[jobs[0]]}});
 assert.equal(messages[1].out[0].avg,screen.avg);
 assert.equal(vm.runInContext('fastOn',ctx),true);assert.equal(errors.length,0);
 console.log(JSON.stringify({classicWorkerImports:'PASS',fastEngine:'PASS',screenRuns:16,finalSamples:final.samples,sameDamage:true,paramReuse:true,ms:Math.round(performance.now()-t)}));
})().catch(e=>{console.error(e);process.exitCode=1;});
