// node tools/attack-targets-check.js [本機快照 JSON，格式為 [session, attacks, sim]]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {attackTargets,simFresh} = require('../raid-relay/simexp');
const html = fs.readFileSync(__dirname+'/../index.html','utf8');
const start = html.indexOf('const RAID_LOCS8 =');
const end = html.indexOf('\n        }', html.indexOf('function raidTargetMismatch',start));
const [targets,mismatch] = new Function(html.slice(start,end+10)+';return [raidAttackTargets, raidTargetMismatch]')();
const a = {cards:[{name:'FlakShot'}], parts:[
  {part:'Head',damage:100,layer:'armor'}, {part:'Head',damage:4,layer:'body'},
  {part:'HandLeft',damage:1,layer:'body'}, {part:'ChestUpper',damage:0},
  {part:'unknown',damage:200},null
]};
assert.deepEqual(attackTargets(a),['Head','HandLeft']);
assert.deepEqual(targets(a),attackTargets(a));
assert.deepEqual(attackTargets({}),[]);
assert.deepEqual(targets({}, {tg:['Head']}),['Head']);
for (const tg of [['Head'],['Head','HandLeft']]) {
  const sx = {v:17,tg};
  assert.equal(simFresh(sx,a),false);
  assert.equal(mismatch(a,sx),tg.length!==2);
}
if (process.argv[2]) {
  const [,rows,m] = JSON.parse(fs.readFileSync(process.argv[2]));
  let changed=0;
  for (const a of rows) {
    const sx=m[(a.attackDatetime||a.ts)+'_'+a.player];
    const expected = [...new Set(a.parts.filter(p=>p.damage>0).map(p=>p.part))];
    assert.deepEqual(attackTargets(a),expected);
    assert.deepEqual(targets(a,sx),expected);
    if (mismatch(a,sx)) changed++;
  }
  console.log({attacks:rows.length,changed});
}
console.log('Attack targets passed');
const client = require('../raid-sim/raidsim'), relay = require('../raid-relay/sim/raidsim');
const replay = { targets:['Head','ChestUpper'],deck:[],seed:1000,taps:102,dur:5.1,tau:1000,
  board:{Head:{layer:'body'},ChestUpper:{layer:'body'}},
  hp:{Head:[0,1e9],ChestUpper:[0,1e9]},trackPart:true,
  replayParts:[{part:'Head',damage:99},{part:'ChestUpper',damage:1}] };
const result = client.simAttack(replay);
assert.deepEqual(result, relay.simAttack(replay));
assert.ok(result.pd.Head > 40*result.pd.ChestUpper && result.pd.ChestUpper > 0);
const finish = client.simAttack({...replay,hp:{...replay.hp,Head:[0,1]}});
assert.ok(finish.pd.ChestUpper > 40*finish.pd.Head);
assert.equal(simFresh({v:18,tg:replay.targets},{parts:replay.replayParts}),false);
assert.equal(simFresh({v:19,tg:replay.targets},{parts:replay.replayParts}),true);
