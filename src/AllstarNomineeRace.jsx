import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Clock3,Star,Minus,Plus} from 'lucide-react';
import {ConferenceMark} from './ConferenceMark.jsx';
import {PlayerPortrait} from './PlayerPortrait.jsx';
import {PlayerProfileLink} from './PlayerProfileLink.jsx';
import {aggregate} from './season-data.js';
import pool from './players.json';
import './allstar-race.css';

const categories=[
 {key:'agp',label:'Top 20 AGP',heading:'Average Game Points per Game',limit:20,total:'tgp'},
 {key:'ogp',label:'Top 15 OGP',heading:'Average Offensive Game Points per Game',limit:15,total:'ogp'},
 {key:'dgp',label:'Top 15 DGP',heading:'Average Defensive Game Points per Game',limit:15,total:'dgp'},
 {key:'pgp',label:'Top 10 PGP',heading:'Average Pitching Game Points per Game',limit:10,total:'pgp'},
];
const names={supa:'Supa Mario Conference',galaxy:'Mario Galaxy Conference'};
const players=new Map(pool.map(p=>[Number(p.id),p]));
const dateLabel=value=>new Date(value).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'})+' ET';
const countdown=ms=>{
 const seconds=Math.max(0,Math.ceil(ms/1000));
 return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
};
// Read-only fallback while the migration is unavailable; never enable voting
// without the authoritative server response.
export function previewNominees(season){
 const games=(season?.games||[]).filter(g=>g.phase==='regular'&&g.stage==='final'&&g.releasedAt&&Number(g.week)>=1&&Number(g.week)<=11);
 const stats=aggregate({...season,games});
 const rows=(season?.teams||[]).flatMap(t=>(season.rosters?.[t.id]||[]).map(id=>({player:Number(id),team:t.id,teamName:t.name,conference:t.conference,stat:stats[id]}))).filter(r=>r.stat?.gamesPlayed>=7);
 return Object.keys(names).flatMap(conference=>categories.flatMap(c=>rows.filter(r=>r.conference===conference).map(r=>({player:r.player,team:r.team,teamName:r.teamName,conference,category:c.key,average:(r.stat[c.total]||0)/r.stat.gamesPlayed,gamesPlayed:r.stat.gamesPlayed})).sort((a,b)=>b.average-a.average||b.gamesPlayed-a.gamesPlayed||a.player-b.player).slice(0,c.limit).map((r,i)=>({...r,rank:i+1}))));
}
export default function AllstarNomineeRace({league:l}){
 const s=l.season;
 const signed=!!l.access.signedIn;
 const [conference,setConference]=useState('supa');
 const [category,setCategory]=useState('agp');
 const [remote,setRemote]=useState(null);
 const [error,setError]=useState('');
 const [pending,setPending]=useState(false);
 const [offset,setOffset]=useState(0);
 const guard=useRef(false);
 const generation=useRef(0);
 const readSequence=useRef(0);
 const reader=signed?l.supabase:(l.publicSupabase||l.supabase);
 const seasonId=s?.id;
 useEffect(()=>{
  let active=true;
  const version=++generation.current;
  setRemote(null);setError('');setPending(false);guard.current=false;
  async function load(){
   if(!reader||!seasonId||guard.current)return;
   const seq=++readSequence.current;
   const response=await reader.rpc('ssl_allstar_read',{target_season:seasonId});
   if(!active||version!==generation.current||seq!==readSequence.current||guard.current)return;
   if(response.error){setError('Live voting service is not available. Rankings remain a read-only preview.');return;}
   if(response.data){
    setOffset(Date.parse(response.data.serverNow)-Date.now());
    setRemote(response.data);setError('');
   }
  }
  load();const interval=setInterval(load,8000);
  return()=>{active=false;clearInterval(interval);generation.current++;};
 },[reader,seasonId,signed,l.access.role,l.access.slot]);
 const preview=useMemo(()=>previewNominees(s),[s]);
 const nominees=remote?.nominees||preview;
 const rows=nominees.filter(r=>r.conference===conference&&r.category===category);
 const fixtures=(s?.games||[]).filter(g=>g.phase==='regular'&&Number(g.week)===11);
 const released=remote?.released??fixtures.filter(g=>g.stage==='final'&&g.releasedAt).length;
 const scheduled=remote?.scheduled??fixtures.length;
 const now=Date.now()+offset;
 const close=remote?.closesAt?Date.parse(remote.closesAt):null;
 const open=!!remote&&close!==null&&now>=Date.parse(remote.openedAt)&&now<close&&!error;
 const closed=close!==null&&now>=close;
 const picks=signed?(remote?.myChoices?.[conference]||[]):[];
 const pitcherPicks=signed?(remote?.myPitcherChoices?.[conference]||[]):[];
 const generalCap=16;
 const counts=Object.fromEntries(Object.keys(names).map(c=>[c,signed?(remote?.myChoices?.[c]||[]).length+(remote?.myPitcherChoices?.[c]||[]).length:0]));
 const pitcherCounts=Object.fromEntries(Object.keys(names).map(c=>[c,signed?(remote?.myPitcherChoices?.[c]||[]).length:0]));
 async function setVotes(player,voteCount,pitcher=false){
  if(!signed||!open||guard.current)return;
  const target=conference;
  const selected=pitcher?pitcherPicks:picks;
  const existing=selected.filter(id=>id===player).length;
  const other=(pitcher?picks:pitcherPicks).filter(id=>id===player).length;
  if(pitcher&&category!=='pgp')return;
  if(!Number.isInteger(voteCount)||voteCount<0||voteCount+other>2||((selected.length-existing+voteCount>(pitcher?2:generalCap)||picks.length+pitcherPicks.length-existing+voteCount>18)&&voteCount>existing))return;
  const version=generation.current;
  readSequence.current++;
  guard.current=true;setPending(true);setError('');
  try{
   const r=await l.supabase.rpc(pitcher?'ssl_allstar_set_pitcher_votes':'ssl_allstar_set_votes',{target_season:seasonId,target_conference:target,target_player:player,vote_count:voteCount});
   if(version!==generation.current)return;
   if(r.error)throw r.error;
   const key=pitcher?'myPitcherChoices':'myChoices';
   setRemote(v=>v?{...v,[key]:{...v[key],[target]:r.data||[]}}:v);
  }catch(e){if(version===generation.current)setError(e.message||'Could not save vote.');}
  finally{if(version===generation.current){guard.current=false;setPending(false);}}
 }

 const resultRows=(remote?.results?.[conference]||[]).slice().sort((a,b)=>a.rank-b.rank||(players.get(a.player)?.name||String(a.player)).localeCompare(players.get(b.player)?.name||String(b.player),'en',{sensitivity:'base'})||a.player-b.player);
 const runoffHistory=remote?.runoffGroups?.[conference]||[];
 const openRunoffs=runoffHistory.filter(r=>now<Date.parse(r.closesAt));
 const grouped=new Map();
 for(const row of resultRows){const group=grouped.get(row.rank)||[];group.push(row);grouped.set(row.rank,group);}
 const tieGroups=[...grouped.entries()].filter(([,group])=>group.length>1).map(([rank,group])=>({rank,group,runoff:openRunoffs.find(r=>group.some(row=>r.candidates.includes(row.player)))}));
 const nameOf=id=>players.get(id)?.name||'Player '+id;
 const [runoffError,setRunoffError]=useState('');
 useEffect(()=>setRunoffError(''),[conference,seasonId]);
 async function runoffAction(start,player,runoff){
  if(!signed||!closed||guard.current)return;
  if(start&&(!remote?.canStartRunoff||!tieGroups.some(g=>!g.runoff&&g.group.some(row=>row.player===player))))return;
  if(!start&&(!runoff||now>=Date.parse(runoff.closesAt)||!runoff.candidates.includes(player)))return;
  const version=generation.current;
  readSequence.current++;guard.current=true;setPending(true);setRunoffError('');
  try{
   const response=await l.supabase.rpc(start?'ssl_allstar_start_rank_runoff':'ssl_allstar_cast_runoff',start?{target_season:seasonId,target_conference:conference,target_player:player}:{target_season:seasonId,target_conference:conference,target_round:runoff.round,target_player:player});
   if(response.error)throw response.error;
   const fresh=await reader.rpc('ssl_allstar_read',{target_season:seasonId});
   if(fresh.error)throw fresh.error;
   if(version===generation.current&&fresh.data){setOffset(Date.parse(fresh.data.serverNow)-Date.now());setRemote(fresh.data);}
  }catch(e){if(version===generation.current)setRunoffError(e.message||'Unable to save revote.');}
  finally{if(version===generation.current){guard.current=false;setPending(false);}}
 }
 if(!s)return null;
 const current=categories.find(c=>c.key===category);
 return <section className="panel ssl-ballot-panel ssl-allstar-race" id="ssl-voting-allstar" aria-label="Allstar Nominee Race">
  <div className="ssl-ballot-banner"><div className="ssl-ballot-symbol"><Star size={34}/></div><div className="ssl-ballot-title"><span className="ssl-ballot-overline">SLUGGERS SUPA LEAGUE · ALL-STAR WEEK</span><h2>ALLSTAR NOMINEE RACE</h2><p>The best players in each conference. Minimum 7 publicly released regular-season games through Week 11. Preseason games do not count.</p></div><span className={'ssl-poll-state '+(open?'is-open':'is-closed')}><Clock3 size={15}/>{open?'VOTING OPEN':closed?'VOTING CLOSED':'NOMINEE RACE'}</span></div>
  <div className="ssl-ballot-body">
   <div className="ssl-allstar-status">
    {close!==null?<><strong>{closed?'Voting closed':'Time remaining: '+countdown(close-now)}</strong><span>Closes {dateLabel(remote.closesAt)}</span></>:<><strong>Voting opens automatically after Week 11</strong><span>{released} / {scheduled||'—'} Week 11 games publicly released · 48-hour voting window</span></>}
    <p>18 votes per conference, per signed-in account. Everyone must reserve 2 of those 18 for Top 10 PGP nominees in each conference (16 general + 2 Pitcher Votes). Maximum 2 votes per player across every category and both vote types. Add or revoke individual votes until the deadline.</p>
    {open&&!signed&&<p>Sign in to cast your votes.</p>}
    {error&&<p className="inline-message" role="status">{error}</p>}
   </div>
   <div className="subnav ssl-allstar-conferences" role="tablist" aria-label="All-Star conferences">{Object.entries(names).map(([id,label])=><button key={id} type="button" role="tab" aria-selected={conference===id} className={conference===id?'active':''} onClick={()=>setConference(id)}><ConferenceMark id={id} size={27}/><span className="ssl-allstar-conference-label">{label}</span>{signed&&close!==null&&<small>{counts[id]} / 18 votes · Pitcher Votes {pitcherCounts[id]} / 2</small>}</button>)}</div>
   {closed?<div className="ssl-allstar-final">
    <div className="ssl-allstar-heading"><div><h3>All-Star Voting Results</h3><small>{names[conference]} · All candidates ranked by total votes</small></div><strong>{resultRows.filter(r=>r.elected).length} / 9 selected</strong></div>
    {tieGroups.map(({rank,group,runoff})=><div className="ssl-allstar-runoff" key={group.map(r=>r.player).join(':')} role="status">
     <strong>{runoff?'REVOTE OPEN':'TIE'} · Rank {rank}</strong>
     <p>{group.map(r=>nameOf(r.player)).join(' / ')} · {group[0].votes} original votes each.{group.some(r=>r.cutoffTie)?' Final roster qualification is also at stake.':''}</p>
     <p>{runoff?'Each signed-in account may cast one vote in this revote.':'Awaiting commissioner to start the 12-hour revote.'}</p>
     {runoff&&<p>Time remaining: {countdown(Date.parse(runoff.closesAt)-now)} · Closes {dateLabel(runoff.closesAt)}</p>}
     {remote?.canStartRunoff&&!runoff&&<button type="button" className="outline-btn" disabled={pending} onClick={()=>runoffAction(true,group[0].player)}>Start 12-hour revote for rank {rank}</button>}
     {runoff&&!signed&&<p>Sign in to cast your revote.</p>}
    </div>)}
    {runoffError&&<p role="alert" className="inline-message">{runoffError}</p>}
    <div className="ssl-allstar-results"><table className="ssl-allstar-final-table" aria-label="Final All-Star results"><thead><tr><th>Rank</th><th>Player</th><th>Votes</th><th>Status</th></tr></thead><tbody>{resultRows.map(row=>{
     const p=players.get(row.player),name=p?.name||'Player '+row.player;
     const activeRunoff=openRunoffs.find(r=>r.candidates.includes(row.player));
     const latestClosed=runoffHistory.filter(r=>now>=Date.parse(r.closesAt)&&r.candidates.includes(row.player)).at(-1);
     const tied=(grouped.get(row.rank)||[]).length>1;
     return <tr key={row.player}><td>{row.rank}</td><td><PlayerProfileLink player={p} className="portrait-label" showHeatMark={false}><PlayerPortrait player={p} size={38}/><strong>{name}</strong></PlayerProfileLink></td><td><strong>{row.votes}</strong>{latestClosed&&<small className="ssl-allstar-runoff-count">Revote: {latestClosed.totals?.[row.player]||0}</small>}</td><td>{row.elected&&<span className="ssl-allstar-elected"><Star size={18} fill="currentColor" aria-label="All-Star"/> All-Star</span>}{tied&&<div>Tied{row.cutoffTie?' · spot pending':''}</div>}{activeRunoff&&signed&&<button type="button" className="outline-btn" aria-pressed={activeRunoff.myChoice===row.player} disabled={pending||activeRunoff.myChoice===row.player} onClick={()=>runoffAction(false,row.player,activeRunoff)}>{activeRunoff.myChoice===row.player?'Your vote':'Vote'}</button>}{!row.elected&&!tied&&!activeRunoff?'—':null}</td></tr>;
    })}</tbody></table>{!resultRows.length&&<p>Final results are not available yet.</p>}</div>
   </div>:<>
   <div className="subnav ssl-allstar-categories" role="tablist" aria-label="Nominee categories">{categories.map(c=><button type="button" role="tab" key={c.key} aria-selected={category===c.key} className={category===c.key?'active':''} onClick={()=>setCategory(c.key)}>{c.label}</button>)}</div>
   <div className="ssl-allstar-heading"><div><h3>Top {current.limit} · {current.heading}</h3><small>{names[conference]}{close!==null?' · Week 11 nominee snapshot':''}</small></div>{signed&&close!==null&&<strong>{Math.max(0,generalCap-picks.length)} general votes remaining · {2-pitcherPicks.length} Pitcher Votes remaining</strong>}</div>
   {signed&&open&&<p role="status" className="ssl-allstar-pitcher-status">{pitcherPicks.length===2?'Pitcher requirement complete for this conference.':closed?'Pitcher requirement incomplete.':'Required: use '+(2-pitcherPicks.length)+' remaining Pitcher Vote(s) in Top 10 PGP.'}{category!=='pgp'&&!closed&&<button type="button" className="outline-btn" onClick={()=>setCategory('pgp')}>Go to Top 10 PGP</button>}</p>}
   <div className="ssl-allstar-results"><table className="ssl-allstar-table" aria-label={current.heading}><thead><tr><th>RANK</th><th>PLAYER</th><th>TEAM</th><th>GP</th><th>{category.toUpperCase()}/G</th>{(open||closed)&&<th>{closed?'VOTES':'YOUR VOTES'}</th>}</tr></thead><tbody>
   {rows.map(row=>{
    const p=players.get(Number(row.player)),general=picks.filter(id=>id===Number(row.player)).length,pitcher=pitcherPicks.filter(id=>id===Number(row.player)).length,chosen=general+pitcher;
    return <tr key={row.player}><td className="ssl-allstar-rank"><span className="ssl-allstar-mobile-label">Rank </span>{row.rank}</td><td className="ssl-allstar-player"><PlayerProfileLink player={p} className="portrait-label" showHeatMark={false}><PlayerPortrait player={p} size={38}/><strong>{p?.name||'Player '+row.player}</strong></PlayerProfileLink></td><td className="ssl-allstar-team">{row.teamName}</td><td className="ssl-allstar-gp"><span className="ssl-allstar-mobile-label">Games played</span><strong>{row.gamesPlayed}</strong></td><td className="ssl-allstar-average"><span className="ssl-allstar-mobile-label">{category.toUpperCase()}/G</span><strong>{Number(row.average).toFixed(2)}</strong></td>{closed?<td className="ssl-allstar-vote-cell"><span className="ssl-allstar-mobile-label">Total votes</span><strong>{remote.totals?.[conference+':'+row.player]||0}</strong></td>:open?<td className="ssl-allstar-vote-cell"><span className="ssl-allstar-mobile-label">{signed?'Your votes':'Voting'}</span>{signed?<div className="ssl-allstar-vote-controls"><strong aria-live="polite">{chosen} / 2 total</strong><div className="ssl-allstar-vote-stepper"><button type="button" className="outline-btn" aria-label={'Remove general vote from '+(p?.name||row.player)} disabled={pending||general===0} onClick={()=>setVotes(Number(row.player),general-1)}><Minus size={15}/></button><span>General {general}</span><button type="button" className="outline-btn" aria-label={'Add general vote to '+(p?.name||row.player)} disabled={pending||chosen>=2||picks.length>=generalCap||counts[conference]>=18} onClick={()=>setVotes(Number(row.player),general+1)}><Plus size={15}/></button></div>{category==='pgp'?<div className="ssl-allstar-vote-stepper"><button type="button" className="outline-btn" aria-label={'Remove Pitcher Vote from '+(p?.name||row.player)} disabled={pending||pitcher===0} onClick={()=>setVotes(Number(row.player),pitcher-1,true)}><Minus size={15}/></button><span>Pitcher {pitcher}</span><button type="button" className="outline-btn" aria-label={'Add Pitcher Vote to '+(p?.name||row.player)} disabled={pending||chosen>=2||pitcherPicks.length>=2||counts[conference]>=18} onClick={()=>setVotes(Number(row.player),pitcher+1,true)}><Plus size={15}/></button></div>:pitcher>0?<small>{pitcher} Pitcher Vote(s) · edit in Top 10 PGP</small>:null}</div>:'—'}</td>:null}</tr>;
   })}
   </tbody></table>{!rows.length&&<p className="ssl-allstar-empty">No players in this category have played at least 7 publicly released regular-season games yet.</p>}</div>
   </>}
  </div>
 </section>;
}
