const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const src = html.slice(html.indexOf('const RAID_SIM_SINGLE ='), html.indexOf('const RAID_SIM_CURSE_KEEP ='));
const { raidPartsConnected: connected, raidLargestConnectedGroup: group, raidSimPlansFor: plans } =
    vm.runInNewContext(src + '\n({raidPartsConnected, raidLargestConnectedGroup, raidSimPlansFor})', { window: {}, raidState: null });
const head = 'Head', chest = 'ChestUpper', left = 'LegUpperLeft', right = 'LegUpperRight';
for (const layer of ['armor','body','banned','skeleton',undefined]) {
    assert.equal(connected([head, left], { ChestUpper: { layer } }), false);
    assert.equal(connected([head, left, right], { ChestUpper: { layer } }), false);
}
assert(connected([head, left, chest]));
assert(connected([left, right]));
assert(connected(['HandLeft', chest]));
assert(connected(['ArmUpperLeft', 'HandLeft']));
assert(!connected(['ArmUpperLeft', 'HandRight']));
assert.deepEqual(group([head, left, right]), [left, right]);
assert.deepEqual(group([right, head]), [right]);
const options = [[head],[left],[right],[head,left,right]].map(tg => ({ tg, cap: tg.includes(head) ? 500 : 100 }));
const legal = plans(['SkullBash'], {}, options);
assert(legal.every(p => connected(p.tg)));
assert(legal.some(p => p.tg.length === 2 && p.cap === 200));
assert(plans(['TotemFairySkill'], {}, options).every(p => p.tg.length === 1));
