const test = require('node:test');
const assert = require('node:assert/strict');
const {createClient} = require('@libsql/client');
const {JsonHistory,loadPages} = require('./history-cache');

test('keyset pages handle gaps and exact page multiples', async t => {
  const db=createClient({url:':memory:'});
  t.after(()=>db.close());
  await db.execute('CREATE TABLE attacks (id INTEGER PRIMARY KEY)');
  await db.execute('INSERT INTO attacks VALUES (1),(4),(8),(13)');
  const ids=[];
  await loadPages(db,'SELECT id AS cursor_id, * FROM attacks',r=>ids.push(r.id),2);
  assert.deepEqual(ids,[1,4,8,13]);
});

test('guild histories stay isolated, incremental and full JSON preserve API shape',()=>{
  const a=new JsonHistory(), b=new JsonHistory();
  const key='測試"\\玩家';
  const status={done:1};
  a.set(key,1,{v:5});
  b.set(key,2,{v:8});
  assert.equal(a.get(key).v,5);
  assert.equal(b.get(key).v,8);
  const read=(...args)=>JSON.parse([...a.chunks(...args)].join(''));
  assert.deepEqual(read('ctx',2),{ctx:{},count:0});
  assert.deepEqual(read('sim',1,status),{sim:{[key]:{v:5}},status});
  for(let i=0;i<2000;i++) a.set('id'+i,2,{value:'x'.repeat(60)});
  assert.ok([...a.chunks('ctx',0)].length>1);
  const full=read('ctx',0);
  assert.equal(full.count,2001);
  assert.deepEqual(full.ctx.id1999,{value:'x'.repeat(60)});
});

test('duration bonus affects afflictions only and matches the browser',()=>{
  const server = require('./sim/raidsim');
  const web = require('../raid-sim/raidsim');
  function run(sim, names, affDuration) {
    const opt = {buff:{affDuration},deck:names.map(n=>[n,45]),
      board:{Head:{layer:'armor'}, ChestUpper:{layer:'armor'}},
      targets:['Head','ChestUpper'],taps:400,dur:20,tau:1000,seed:1};
    return sim.simMean(opt,10,sim.P0).total;
  }
  const aff=['PoisonAttack','PlagueAttack','BattleDrums'];
  const burst=['MoonBeam','Fragmentize','SkullBash'];
  assert.equal(run(server,aff,0.5),run(web,aff,0.5));
  assert.ok(run(server,aff,0.5)>run(server,aff,0));
  assert.equal(run(server,burst,0.5),run(server,burst,0));
});
