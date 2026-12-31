'use strict';
// node tools/board-replay.js directory [runs=100] [workers=4] > replay.ndjson
// Offline. Directory must contain the four JSON API snapshots below. No player IDs in output.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const S=require('../raid-sim/raidsim.js'),cal=require('../raid-sim/calibration.json');
const P={...S.P0,...cal,deckK:{},tapK:1};
const locs=['Head','ChestUpper','ArmUpperLeft','ArmUpperRight','HandLeft','HandRight','LegUpperLeft','LegUpperRight'];
const bosses=['Lojak','Takedar','Jukk','Sterl','Mohaca','Terro','Klonk','Priker'];
const buffs={afflictionDuration:{affDuration:.5},burstDamage:{burstDamage:.3},burstChance:{burstChance:.3},afflictionDamage:{affDamage:.3},afflictionChance:{affChance:.3},support:{supportEffect:.15},timeBoost:{},allDamage:{all:.15}};
// Apply the exact same main-hit correction as the frontend, without changing the saved board.
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const restore=new Function('RAID_LOCS8',html.slice(html.indexOf('function raidRestoreHitBoard('),html.indexOf('function raidReplayStale('))+'\nreturn raidRestoreHitBoard;')(locs);
function options(a,e,p,buffType){
  const tree=p.raid_research_tree||{},g=k=>Number(tree[k])||0;
  const necro={armor:g('ArmorDamage'),body:g('BodyDamage'),head:g('HeadDamage'),chest:g('ChestDamage'),limb:g('LimbDamage'),enemy:g('RaidEnemy'+(1+bosses.indexOf(a.boss))+'Damage'),boss:a.boss};
  const tau=4.002*Math.pow(a.raidLevel,.884)*[1,1.1,1.14,1.16,1.18,1.2,1.22,1.24,1.26,1.28,1.3,1.32,1.34][Math.min(12,p.loyalty_level||0)]*1.30;
  const board={},hp={},miss={},dmg={},arm={};
  for(const x of a.parts)if(x.damage>0&&locs.includes(x.part)){
    dmg[x.part]=(dmg[x.part]||0)+x.damage;
    if(x.layer==='armor')arm[x.part]=(arm[x.part]||0)+x.damage;
  }
  locs.forEach((k,i)=>{
    const c=e.b[i],under=e.u?.[i];
    board[k]={layer:/[Xx]/.test(c)?'banned':/[Aa]/.test(c)?'armor':c==='B'?'body':'skeleton',cursed:/[ax]/.test(c),under:under==='B'?'body':under==='S'?'skeleton':'armor'};
    if(e.ha&&e.h)hp[k]=[Math.max(arm[k]||0,e.ha[i]*1e6),Math.max(0,e.h[i]-e.ha[i])*1e6];
    if(arm[k]&&board[k].layer==='body')board[k].layer='armor';
    if(e.ms?.[i])miss[k]=e.ms[i];
  });
  const deck=a.cards.map(c=>[c.name,c.level]),has=id=>deck.some(d=>d[0]===id);
  let targets=Object.keys(dmg);
  if(has('FlakShot')&&Object.keys(arm).length&&!targets.some(k=>!arm[k]&&dmg[k]>2*Math.max(...Object.keys(arm).map(x=>dmg[x]))))targets=Object.keys(arm);
  const dur=(has('BattleDrums')?20:30)+(buffType==='timeBoost'?3:0);
  return {tau,necro,deck,targets,board,hp:e.ha&&e.h?hp:undefined,miss,buff:buffs[buffType],mirror:a.cycle>=2?.35:0,curse:e.c?{type:e.c[0],per:e.c[1]}:null,taps:dur*20,dur,replayParts:a.parts,seed:.999};
}
const [dir,runs='100',workers='4',worker]=process.argv.slice(2);
if(worker===undefined){
  for(let i=0;i<+workers;i++){
    const child=cp.fork(__filename,[dir,runs,workers,String(i)],{silent:true});
    child.stderr.pipe(process.stderr,{end:false});child.stdout.pipe(process.stdout,{end:false});
    child.on('exit',code=>{if(code!==0)process.exitCode=1;});
  }
}else{
 const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f+'.json'),'utf8'));
 const sim=read('attack-sim').sim,players=new Map(read('clan-data').data.players_data.map(p=>[p.player_code,p])),sessions=new Map(read('raid-sessions-summary').sessions.map(s=>[s.startedAt,s.buffType]));
 const attacks=read('full-attack-log').attacks;
 for(let i=+worker;i<attacks.length;i+=+workers){
   const a=attacks[i],e=sim[(a.attackDatetime||a.ts)+'_'+a.player],p=players.get(a.playerCode),buff=sessions.get(a.raidStartedAt);
   if(!e?.b||!p||!a.raidLevel||!buffs[buff]||!a.parts?.length||a.cards?.length!==3)continue;
   const restored=restore(a,e);
   const opt=options(a,restored,p,buff);if(!opt.targets.length)continue;
   const r=S.simMean(opt,+runs,P);
   if(!(r.total>0))continue;
   console.log(JSON.stringify({i,total:r.total,tap:r.tap,by:r.by}));
 }
}
