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
// 防空高砲：彈射到的肉體不是點擊目標；沒帶這張卡就全部受傷部位都算
assert.deepEqual(attackTargets(a),['Head']);
assert.deepEqual(targets(a),attackTargets(a));
const plain = {...a,cards:[{name:'MoonBeam'}]};
assert.deepEqual(attackTargets(plain),['Head','HandLeft']);
assert.deepEqual(targets(plain),attackTargets(plain));
// 真的在點肉體、只有零星打到盔甲
const bodyTap = {...a,parts:[{part:'LegUpperRight',damage:394,layer:'body'},{part:'LegUpperLeft',damage:20,layer:'armor'}]};
assert.deepEqual(attackTargets(bodyTap),['LegUpperRight','LegUpperLeft']);
assert.deepEqual(targets(bodyTap),attackTargets(bodyTap));
assert.deepEqual(attackTargets({}),[]);
assert.deepEqual(targets({}, {tg:['Head']}),['Head']);
for (const tg of [['Head'],['Head','HandLeft']]) {
  assert.equal(simFresh({v:20,tg},a),tg.length===1);   // 把彈射當點擊的舊結果要重算
  assert.equal(mismatch(a,{v:20,tg}),tg.length!==1);
  assert.equal(mismatch(plain,{v:17,tg}),false);       // 舊版只存主要部位，仍可採用
}
assert.equal(mismatch(plain,{v:17,tg:['LegUpperLeft']}),true);
assert.equal(simFresh({v:20,tg:['Head']},{...plain,cards:[{name:'Fuse'}]}),false);
if (process.argv[2]) {
  const [,rows,m] = JSON.parse(fs.readFileSync(process.argv[2]));
  let changed=0;
  for (const a of rows) {
    const sx=m[(a.attackDatetime||a.ts)+'_'+a.player];
    assert.deepEqual(targets(a,sx),attackTargets(a));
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
