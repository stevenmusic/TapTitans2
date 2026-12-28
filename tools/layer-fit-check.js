// node tools/layer-fit-check.js [網站資料夾]：肉體卡只排肉體部位、盔甲卡只排盔甲部位（3 部位以上至少一半符合）
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(process.argv[2] || path.resolve(__dirname, '..'), 'index.html'), 'utf8');
const cut = (a, b) => { const i = html.indexOf(a); assert(i > 0, a); return html.slice(i, html.indexOf(b, i) + b.length); };
const fit = vm.runInNewContext(cut('const CARD_LIMITS = {', '\n        };') + cut('function raidLayerPlans(', '\n        }') + '\nraidLayerPlans', {});
const L = x => ({ layer: x }), env = { board: { Head: L('armor'), ChestUpper: L('armor'), LegUpperLeft: L('armor'), LegUpperRight: L('body'), HandLeft: L('body') } };
const plans = [['LegUpperLeft'], ['LegUpperRight'], ['Head', 'ChestUpper'], ['LegUpperLeft', 'LegUpperRight'], ['Head', 'ChestUpper', 'LegUpperLeft', 'LegUpperRight'], Object.keys(env.board)].map(tg => ({ tg }));
const got = cards => fit(env, cards, plans).map(p => plans.indexOf(p)).join();
assert.equal(got(['RazorWind', 'BattleDrums', 'Weaken']), '1');                  // 肉體卡：不能排左腳盔甲
assert.equal(got(['BarbedMorningstar', 'BattleDrums', 'Weaken']), '0,2');        // 帶刺的晨星：禁打 2 個以下只打盔甲，混到肉體也不行
assert.equal(got(['RazorWind', 'BarbedMorningstar', 'BattleDrums']), '');        // 晨星打盔甲、撕裂風刃打肉體：互相衝突，不排
const ban = n => ({ board: { ...env.board, ...Object.fromEntries(['ArmLeft', 'ArmRight', 'HandRight'].slice(0, n).map(k => [k, L('banned')])) } }), ms = ['BarbedMorningstar', 'BattleDrums', 'Weaken'];
assert.equal(fit(ban(2), ms, plans).length, 2);
assert.equal(fit(ban(3), ms, plans).map(p => plans.indexOf(p)).join(), '0,2');                                     // 禁打 3 個以上：四肢肉體還是不打
const lost = (n, l) => ({ board: { ...env.board, ArmLeft: L('banned'), ...Object.fromEntries(['ArmRight', 'HandRight'].slice(0, n).map(k => [k, l])) } });
const hb = e => ({ board: { ...e.board, Head: L('body') } });
assert.equal(fit(hb(lost(2, L('skeleton'))), ms, plans).map(p => plans.indexOf(p)).join(), '0,2');                     // 禁打 1＋骨架 2：頭是肉體，不管多厚都可以打
assert.equal(fit(lost(2, { layer: 'banned', under: 'body' }), ms, plans).length, 2);   // 禁打的本來就是肉體：還湊得到
assert.equal(got(['FlakShot', 'BattleDrums', 'Weaken']), '0,2,4,5');
assert.equal(got(['RazorWind', 'Fragmentize', 'Weaken']), '');                   // 兩種都有：沒有符合的部位
assert.equal(fit(env, ['MoonBeam', 'Weaken', 'BurstCount'], plans), plans);      // 沒有限制的卡：原樣
// relax Lojak：5 盔甲、2 肉體、禁打 1（盔甲）：厚的頭可以打，薄的不行
const loj = hp => ({ hp, board: { Head: L('body'), ChestUpper: L('armor'), LegUpperLeft: L('armor'), LegUpperRight: L('body'), HandLeft: L('armor'), ArmLeft: L('armor'), ArmRight: L('armor'), HandRight: { layer: 'banned', under: 'armor' } } });
const lp = [['Head'], ['LegUpperRight'], ['ChestUpper']].map(tg => ({ tg })), lg = hp => fit(loj(hp), ms, lp).map(p => p.tg[0]).join();
assert.equal(lg({ Head: 9.9e9, LegUpperRight: 3.6e9 }), 'Head,ChestUpper');   // 肉體只打頭、肚，四肢再厚也不打
assert.equal(lg({ Head: 0.5e9, LegUpperRight: 3.6e9 }), 'ChestUpper');
console.log('部位狀態符合牌組：通過');
