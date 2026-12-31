#!/usr/bin/env node
// 不連外網，直接執行 index.html 的實際同步、等級優先及快取比對函數。
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const extract = (a,b) => { const first = src.indexOf(a), last = src.indexOf(b,first+1); assert.ok(first>=0 && last>first, a); return src.slice(first,last); };
const C = vm.createContext({ console, setInterval(){}, document:{hidden:false,addEventListener(){},getElementById(){return null}}, localStorage:{getItem(){return null}}, RAID_DEFAULT_RELAY_URL:'mock', RAID_ENEMY_INDEX:{}, RAID_LOYALTY_MULT:Array(13).fill(1), raidLogDemoActive:false, raidState:null, raidPreview:false, allCardLevels:null, allCardLevelsAt:0, raidCrystalOv:null, cardUpMem:new Map(), cardUpOddsMem:{}, raidCrystalOvApply(){}, raidLogPanelShown(){return false}, ncGet:async()=>null, ncPut(){}, raidAccountInfo(){}, raidPlayerTauOf(){return 1}, serverSessionsSummary:[{startedAt:'raid'}], serverAttackLogCache:[], fetch:null });
const code = extract('        let raidClanData = null,','        /* 換了突襲水晶') +
 extract('        function raidLoadClanData(force','        // 最小平方法')+
 extract('        function raidCardLevelsEqual(', '        function raidRecoReuse(')+
 extract('        function raidSimSeasonBonus()', '        // 給模擬器的部位剩血')+
 extract('        function currentCardLevels(', '        // 先在區域變數篩好');
vm.runInContext(code,C);
const run=s=>vm.runInContext(s,C);
const card=(id,level)=>({skill_name:id,level});
const p=(code,name,level)=>({player_code:code,name,cards:[card('A',level),card('BarbedMorningstar',10)],boosted_cards:[],player_raid_level:100});
let now=Date.now(), snapshot={at:now-10000,data:{players_data:[p('P','Alice',32),p('Q','Bob',20),p('X','Departed',40)]}}, members={members:[{playerCode:'P',name:'Alice'},{playerCode:'Q',name:'Bob'}]}, calls=0, fail=false;
C.fetch=async url=>{calls++;if(fail)throw Error('offline');return {ok:true,json:async()=>JSON.parse(JSON.stringify(url.endsWith('members')?members:snapshot))}};
(async()=>{
 await Promise.all([run('raidLoadClanData()'),run('raidLoadClanData()')]);assert.equal(calls,2,'only one concurrent refresh');
 assert.equal(run('raidClanData.byCode.size'),3);assert.match(run('raidClanSyncStatus()'),/2\/2/);
 assert.deepEqual(Object.keys(run("cardLevelsApplyClan({Departed:{},Alice:{A:1}})")).sort(),['Alice','Bob']);
 await run('raidLoadClanData()');assert.equal(calls,2,'5-min cache');
 C.serverAttackLogCache=[{playerCode:'P',raidStartedAt:'raid',ts:now-20000,cards:[{name:'A',level:30}]}];
 assert.equal(run("currentCardLevels(raidClanData.byCode.get('P')).A"),32,'new official snapshot beats old attack');
 run("raidClanData.byCode.get('P').raw.boosted_cards = [{skill_name:'A',boost_level:50}]");
 C.serverAttackLogCache.push({playerCode:'P',raidStartedAt:'raid',ts:now-15000,cards:[{name:'A',level:45}]});
 assert.equal(run("currentCardLevels(raidClanData.byCode.get('P')).A"),45,'respect crystal locked in current raid');
 run("raidClanData.byCode.get('P').raw.boosted_cards = []");
 C.serverAttackLogCache.push({playerCode:'P',raidStartedAt:'raid',ts:now-1000,cards:[{name:'A',level:33},{name:'NewCard',level:1}]});
 assert.equal(run("currentCardLevels(raidClanData.byCode.get('P')).A"),33,'newer attack beats snapshot');
 assert.equal(run("currentCardLevels(raidClanData.byCode.get('P')).NewCard"),1,'newly unlocked card');
 assert.equal(run("currentCardLevels(raidClanData.byCode.get('P')).BarbedMorningstar"),30,'season applied once');
 snapshot={at:now+1000,data:{players_data:[p('P','Alice',35),p('Q','Bob',25)]}};
 await run('raidLoadClanData(true)');assert.equal(run("currentCardLevels(raidClanData.byCode.get('P')).A"),35,'refresh all players');
 assert.equal(run("currentCardLevels(raidClanData.byCode.get('Q')).A"),25);
 assert.equal(run('raidCardLevelsEqual({A:35,B:20},{A:35,B:21})'),false,'upgrade to non-recommended card invalidates cache');
 assert.equal(run('raidCardLevelsEqual({A:35,B:20},{B:20,A:35})'),true);
 snapshot.at=now-99999;await run('raidLoadClanData(true)');assert.equal(run("raidClanData.byCode.get('P').raw.cards[0].level"),35,'stale network snapshot rejected');
 fail=true;await run('raidLoadClanData(true)');assert.equal(run("raidClanData.byCode.get('P').raw.cards[0].level"),35);assert.match(run('raidClanSyncStatus()'),/連線失敗/);
 console.log('✓ 卡片同步：並行去重、定期更新、現役名單、全部玩家、舊刀與新刀、解鎖、賽季、快取失效、離線保留');
})().catch(e=>{console.error('✗',e);process.exitCode=1});
