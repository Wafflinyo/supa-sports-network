import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {gamePointsForReport} from '../src/game-points.js';
const db=new PGlite();
const migration=readFileSync(new URL('../supabase/migrations/20261208203000_ssl_allstar_nominee_race.sql',import.meta.url),'utf8');
const season='11111111-1111-4111-8111-111111111111';
const user='22222222-2222-4222-8222-222222222222';
const other='33333333-3333-4333-8333-333333333333';
const session='44444444-4444-4444-8444-444444444444';
const session2='55555555-5555-4555-8555-555555555555';
await db.exec(`
create role anon;create role authenticated;
create schema league_private;create schema auth;
grant usage on schema league_private,auth to anon,authenticated;
create table auth.users(id uuid primary key);
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create function league_private.current_access() returns jsonb language sql stable as $$select jsonb_build_object('role',coalesce(nullif(current_setting('test.access_role',true),''),'participant'))$$;
create table public.league_profiles(user_id uuid primary key,username text);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
create table league_private.ssl_season_states(id uuid primary key,state jsonb);
create function league_private.ssl_manage(op text,target uuid,payload jsonb) returns jsonb language sql as $$select '{"ok":true}'::jsonb$$;
grant execute on function league_private.ssl_manage(text,uuid,jsonb) to authenticated;
create function public.ssl_manage(operation text,season uuid default null,payload jsonb default '{}'::jsonb) returns jsonb language sql as $$select league_private.ssl_manage(operation,season,payload)$$;
insert into auth.users values ('${user}'),('${other}');
insert into public.league_profiles values ('${user}','test_voter'),('${other}','test_other');
insert into auth.sessions values ('${session}','${user}',null),('${session2}','${other}',null);
`);
await db.exec(migration);
await db.exec(readFileSync(new URL('../supabase/migrations/20261208210000_ssl_allstar_seven_game_minimum.sql',import.meta.url),'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/20261208213000_ssl_allstar_two_votes.sql',import.meta.url),'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/20261210151500_ssl_allstar_gm_pitcher_votes.sql',import.meta.url),'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/20261210154500_ssl_allstar_all_rank_runoffs.sql',import.meta.url),'utf8'));
const q=async(sql,params=[])=> (await db.query(sql,params)).rows;
const get=async()=> (await q('select public.ssl_allstar_read($1) as r',[season]))[0].r;
const sample=[
 {stats:{hits:2,atBats:4,runs:2,rbi:3,homeRuns:2,totalBases:8,oneHr:1,twoHr:1,assists:2,doublePlays:1,pitches:40,strikes:13,outs:15,earnedRuns:2,hitsAllowed:10,hrAllowed:1,mvps:1},itemScore:10},
 {stats:{outs:18,completeGames:1,earnedRuns:0,battersFaced:19,pitchStrikeouts:4,mvps:1},shutoutBonus:30},
 {stats:{atBats:3,batStrikeouts:3,bobbles:1,zeroOutRemoval:1,pitches:1,mvps:1}},
 {stats:{hits:1,atBats:1,putouts:2,mvps:1}},
 {stats:{mvps:2}},
 {stats:{pitches:5,strikes:3,outs:0,zeroOutRemoval:1,mvps:2}},
];
for(const report of sample){
 const expected=gamePointsForReport(report);
 const actual=(await q('select league_private.ssl_allstar_points($1::jsonb) as p',[JSON.stringify(report)]))[0].p.map(Number);
 assert.deepEqual(actual,[expected.ogp,expected.dgp,expected.pgp,expected.tgp]);
}
const reports=Array.from({length:50},(_,i)=>({player:i+1,team:i<25?'a':'b',stats:{hits:i%25+1,atBats:i%25+1,putouts:25-i%25,outs:i%25,pitches:i%25}}));
const t=new Date(Date.now()-10000).toISOString();
const later=new Date(Date.now()-5000).toISOString();
const base={schedulePublished:true,teams:[{id:'a',name:'Supa A',conference:'supa'},{id:'b',name:'Galaxy B',conference:'galaxy'}],rosters:{a:Array.from({length:25},(_,i)=>i+1),b:Array.from({length:25},(_,i)=>i+26)},games:[{phase:'regular',week:10,stage:'final',releasedAt:t,result:{players:reports}}, {phase:'regular',week:11,stage:'final',releasedAt:t,result:{players:reports}}, {phase:'regular',week:11,stage:'recorded',result:{players:reports.map(p=>({...p,stats:{hits:10000,atBats:10000}}))}}]};
// Players 51 and 52 have six public regular-season appearances, plus
// a preseason game and a private report. Neither may qualify.
const edge=[{player:51,team:'a',stats:{hits:100,atBats:100}},{player:52,team:'b',stats:{hits:100,atBats:100}}];
base.rosters.a.push(51);base.rosters.b.push(52);
for(let week=1;week<=6;week++)base.games.push({phase:'regular',week,stage:'final',releasedAt:t,result:{players:[...reports,...edge]}});
base.games.push({phase:'preseason',week:1,stage:'final',releasedAt:t,result:{players:edge}});
base.games.push({phase:'regular',week:9,stage:'recorded',result:{players:edge}});
await q('insert into league_private.ssl_season_states values($1,$2::jsonb)',[season,JSON.stringify(base)]);
let before=await get();
assert.equal(before.openedAt,null);assert.equal(before.released,1);assert.equal(before.scheduled,2);
for(const c of ['supa','galaxy'])for(const [cat,cap] of Object.entries({agp:20,ogp:15,dgp:15,pgp:10})){
 const list=before.nominees.filter(r=>r.conference===c&&r.category===cat);
 assert.equal(list.length,cap);assert.equal(list[0].gamesPlayed,8);assert.ok(list.every(r=>r.gamesPlayed>=7&&r.player!==51&&r.player!==52));assert.ok(Number(list[0].average)<10000);
 assert.ok(list.every((r,i)=>r.rank===i+1));
}
const claims=(u,s)=>JSON.stringify({sub:u,session_id:s,is_anonymous:false,role:'authenticated'});
const login=async(u,s)=>{await q("select set_config('request.jwt.claims',$1,false)",[claims(u,s)]);await db.exec('set role authenticated');};
const logout=async()=>{await db.exec('reset role');await q("select set_config('request.jwt.claims','{}',false)");};
const vote=(c,p,count=1)=>q('select public.ssl_allstar_set_votes($1,$2,$3,$4) as choices',[season,c,p,count]);
const first=before.nominees.find(x=>x.conference==='supa').player;
await login(user,session);await assert.rejects(vote('supa',first),/not open/);await logout();
base.games[2]={phase:'regular',week:11,stage:'final',releasedAt:later,result:{players:[...reports,...edge]}};
await q('update league_private.ssl_season_states set state=$2::jsonb where id=$1',[season,JSON.stringify(base)]);
let opened=await get();assert.equal(Date.parse(opened.openedAt),Date.parse(later));assert.equal(Date.parse(opened.closesAt)-Date.parse(opened.openedAt),48*3600000);
assert.ok(opened.nominees.every(r=>r.gamesPlayed>=7));
for(const [conference,player] of [['supa',51],['galaxy',52]]){
 const row=opened.nominees.find(r=>r.conference===conference&&r.player===player&&r.category==='agp');
 assert.equal(row?.gamesPlayed,7);assert.equal(row?.rank,1);
}
const frozen=JSON.stringify(opened.nominees);
base.rosters.a=[];await q('update league_private.ssl_season_states set state=$2::jsonb where id=$1',[season,JSON.stringify(base)]);
assert.equal(JSON.stringify((await get()).nominees),frozen);
const nominees=c=>[...new Set(opened.nominees.filter(r=>r.conference===c).map(r=>r.player))];
const a=nominees('supa'),b=nominees('galaxy');assert.ok(a.length>18&&b.length>18);
const pv=(c,p,n)=>q('select public.ssl_allstar_set_pitcher_votes($1,$2,$3,$4) as choices',[season,c,p,n]);
const start=c=>q('select public.ssl_allstar_start_runoff($1,$2) as round',[season,c]);
const revote=(c,r,p)=>q('select public.ssl_allstar_cast_runoff($1,$2,$3,$4) as player',[season,c,r,p]);
const pgp=conference=>opened.nominees.filter(r=>r.conference===conference&&r.category==='pgp').map(r=>r.player);
const pa=pgp('supa'),pb=pgp('galaxy');
const nonPitcher=a.find(p=>!pa.includes(p));
await db.exec('set role anon');await assert.rejects(vote('supa',a[0]),/permission denied/);await assert.rejects(pv('supa',pa[0],1),/permission denied/);await db.exec('reset role');
await login(user,session);
await assert.rejects(vote('supa',b[0]),/Not a nominee/);
await assert.rejects(pv('supa',nonPitcher,1),/Top 10 PGP/);
await assert.rejects(pv('supa',pb[0],1),/Top 10 PGP/);
await assert.rejects(q('select * from league_private.ssl_allstar_votes'),/permission denied/);
await assert.rejects(vote('supa',a[0],3),/Invalid vote/);
await assert.rejects(vote('supa',a[0],-1),/Invalid vote/);
// A regular account has the same allowance and cap as every other account.
await pv('supa',pa[0],2);
await assert.rejects(vote('supa',pa[0],1),/Maximum 2/);
await assert.rejects(pv('supa',pa[1],1),/2 Pitcher Vote/);
await pv('supa',pa[0],1);await pv('supa',pa[1],1);
await vote('supa',pa[0],1);await assert.rejects(vote('supa',pa[0],2),/Maximum 2/);
await vote('supa',pa[0],0);
const regulars=a.filter(p=>!pa.slice(0,2).includes(p));
for(const p of regulars.slice(0,8))await vote('supa',p,2);
await assert.rejects(vote('supa',regulars[8],1),/General vote limit/);
await vote('supa',regulars[0],2); // idempotent retry
await vote('supa',regulars[0],1);
const parallel=await Promise.allSettled([vote('supa',regulars[8],1),vote('supa',regulars[9],1)]);
assert.equal(parallel.filter(r=>r.status==='fulfilled').length,1);
for(const p of b.filter(p=>!pb.slice(0,2).includes(p)).slice(0,8))await vote('galaxy',p,2);
await pv('galaxy',pb[0],2);
assert.equal((await get()).myChoices.supa.length,16);
assert.equal((await get()).myPitcherChoices.supa.length,2);
assert.equal((await get()).myChoices.galaxy.length,16);
assert.equal((await get()).myPitcherChoices.galaxy.length,2);
assert.deepEqual((await get()).totals,{});
assert.deepEqual((await get()).results,{});
await logout();
await login(other,session2);assert.deepEqual((await get()).myChoices,{});
await q("select set_config('test.access_role','gm',false)");
await pv('supa',pa[0],2);await vote('supa',regulars[0],2);
await q("select set_config('test.access_role','commissioner',false)");
await pv('galaxy',pb[0],1);await pv('galaxy',pb[1],1);
await assert.rejects(start('supa'),/Initial voting has not closed/);
await logout();
// Controlled closed ballot: eight candidates with 2 votes each and
// two candidates with one vote apiece. All other nominees receive zero.
const top=regulars.slice(0,8),tie=pa.slice(0,2);
const picks=top.flatMap(p=>[p,p]);
await q('update league_private.ssl_allstar_votes set choices=$1,pitcher_choices=$2 where season=$3 and voter=$4 and conference=\'supa\'',[picks,tie,season,user]);
await q("update league_private.ssl_allstar_votes set choices='{}',pitcher_choices='{}' where season=$1 and voter=$2 and conference='supa'",[season,other]);
await q("update league_private.ssl_allstar_windows set opened_at=now()-interval '49 hours',closes_at=now()-interval '1 hour' where season=$1",[season]);
let result=await get();
assert.equal(result.results.supa.length,a.length);
assert.equal(result.results.supa.filter(r=>r.elected).length,8);
assert.deepEqual(result.results.supa.filter(r=>r.cutoffTie).map(r=>r.player).sort((x,y)=>x-y),tie.slice().sort((x,y)=>x-y));
assert.equal(result.results.supa.find(r=>r.player===tie[0]).rank,result.results.supa.find(r=>r.player===tie[1]).rank);
await login(user,session);await q("select set_config('test.access_role','participant',false)");
await assert.rejects(start('supa'),/Only the commissioner/);
await assert.rejects(vote('supa',top[0],0),/not open/);
await q("select set_config('test.access_role','commissioner',false)");
assert.equal((await start('supa'))[0].round,1);
await assert.rejects(start('supa'),/already open/);
let round=(await get()).runoffs.supa;
assert.equal(Date.parse(round.closesAt)-Date.parse(round.openedAt),12*3600000);
assert.deepEqual(round.totals,{});
await assert.rejects(revote('supa',1,top[0]),/Only tied candidates/);
await revote('supa',1,tie[1]);await revote('supa',1,tie[0]);
assert.equal((await get()).runoffs.supa.myChoice,tie[0]);assert.deepEqual((await get()).runoffs.supa.totals,{});
await logout();await login(other,session2);await q("select set_config('test.access_role','gm',false)");
await revote('supa',1,tie[0]);await logout();
await q("update league_private.ssl_allstar_runoffs set opened_at=now()-interval '13 hours',closes_at=now()-interval '1 hour' where season=$1 and conference='supa'",[season]);
result=await get();
assert.equal(result.results.supa.filter(r=>r.elected).length,9);
assert.equal(result.results.supa.find(r=>r.player===tie[0]).elected,true);
assert.equal(result.results.supa.find(r=>r.player===tie[1]).elected,false);
assert.equal(result.results.supa.filter(r=>r.cutoffTie).length,0);
assert.equal(result.runoffs.supa.totals[tie[0]],2);
assert.equal(result.totals['supa:'+tie[0]],1);
await login(user,session);await q("select set_config('test.access_role','commissioner',false)");
await assert.rejects(revote('supa',1,tie[1]),/not open/);
await assert.rejects(start('supa'),/No unresolved/);
await logout();
// Independent rank-three and rank-four ties; both are within the top nine.
const [g0,g1,g2,g3,g4,g5]=b;
await q("update league_private.ssl_allstar_votes set choices=$1,pitcher_choices='{}' where season=$2 and voter=$3 and conference='galaxy'",[[g0,g0,g1,g1,g2,g3,g4,g5],season,user]);
await q("update league_private.ssl_allstar_votes set choices=$1,pitcher_choices='{}' where season=$2 and voter=$3 and conference='galaxy'",[[g0,g0,g1,g2,g3],season,other]);
const startRank=(conf,p)=>q('select public.ssl_allstar_start_rank_runoff($1,$2,$3) as round',[season,conf,p]);
result=await get();
assert.equal(result.results.galaxy.find(r=>r.player===g2).rank,3);
assert.equal(result.results.galaxy.find(r=>r.player===g3).rank,3);
assert.equal(result.results.galaxy.find(r=>r.player===g4).rank,4);
assert.equal(result.results.galaxy.find(r=>r.player===g5).rank,4);
assert.ok(result.results.galaxy.filter(r=>[g2,g3,g4,g5].includes(r.player)).every(r=>r.elected&&!r.cutoffTie));
await login(user,session);await q("select set_config('test.access_role','participant',false)");
await assert.rejects(startRank('galaxy',g2),/Only the commissioner/);
await q("select set_config('test.access_role','commissioner',false)");
await assert.rejects(startRank('galaxy',g0),/No unresolved tie/);
assert.equal((await startRank('galaxy',g2))[0].round,1);
assert.equal((await startRank('galaxy',g4))[0].round,2);
await assert.rejects(startRank('galaxy',g3),/already open/);
let groupRounds=(await get()).runoffGroups.galaxy;
assert.equal(groupRounds.length,2);
assert.ok(groupRounds.every(r=>Date.parse(r.closesAt)-Date.parse(r.openedAt)===12*3600000));
await assert.rejects(revote('galaxy',1,g4),/Only tied candidates/);
await revote('galaxy',1,g3);await revote('galaxy',2,g4);
groupRounds=(await get()).runoffGroups.galaxy;
assert.deepEqual(groupRounds.map(r=>r.myChoice),[g3,g4]);assert.ok(groupRounds.every(r=>Object.keys(r.totals).length===0));
await logout();await login(other,session2);await revote('galaxy',1,g3);await revote('galaxy',2,g4);await logout();
await q("update league_private.ssl_allstar_runoffs set opened_at=now()-interval '13 hours',closes_at=now()-interval '1 hour' where season=$1 and conference='galaxy'",[season]);
result=await get();
assert.deepEqual(result.results.galaxy.filter(r=>[g2,g3,g4,g5].includes(r.player)).map(r=>[r.player,r.rank]),[[g3,3],[g2,4],[g4,5],[g5,6]]);
assert.ok(result.results.galaxy.filter(r=>[g2,g3,g4,g5].includes(r.player)).every(r=>r.elected));
assert.equal(result.runoffGroups.galaxy[0].totals[g3],2);assert.equal(result.runoffGroups.galaxy[1].totals[g4],2);
await login(user,session);await q("select set_config('test.access_role','commissioner',false)");
await assert.rejects(startRank('galaxy',g3),/No unresolved tie/);
await logout();await db.close();
console.log('All-Star scoring, 16+2 universal voting, shared cap, results and commissioner runoff checks passed');
