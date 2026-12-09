import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Clock3,Star,CheckCircle2} from 'lucide-react';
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
 const counts=Object.fromEntries(Object.keys(names).map(c=>[c,signed?(remote?.myChoices?.[c]||[]).length:0]));
 async function toggle(player){
  if(!signed||!open||guard.current)return;
  const target=conference;
  const selected=!picks.includes(player);
  if(selected&&picks.length>=18)return;
  const version=generation.current;
  readSequence.current++;
  guard.current=true;setPending(true);setError('');
  try{
   const r=await l.supabase.rpc('ssl_allstar_vote',{target_season:seasonId,target_conference:target,target_player:player,selected});
   if(version!==generation.current)return;
   if(r.error)throw r.error;
   setRemote(v=>v?{...v,myChoices:{...v.myChoices,[target]:r.data||[]}}:v);
  }catch(e){if(version===generation.current)setError(e.message||'Could not save vote.');}
  finally{if(version===generation.current){guard.current=false;setPending(false);}}
 }
 if(!s)return null;
 const current=categories.find(c=>c.key===category);
 return <section className="panel ssl-ballot-panel ssl-allstar-race" id="ssl-voting-allstar" aria-label="Allstar Nominee Race">
  <div className="ssl-ballot-banner"><div className="ssl-ballot-symbol"><Star size={34}/></div><div className="ssl-ballot-title"><span className="ssl-ballot-overline">SLUGGERS SUPA LEAGUE · ALL-STAR WEEK</span><h2>ALLSTAR NOMINEE RACE</h2><p>The best players in each conference. Minimum 7 publicly released regular-season games through Week 11. Preseason games do not count.</p></div><span className={'ssl-poll-state '+(open?'is-open':'is-closed')}><Clock3 size={15}/>{open?'VOTING OPEN':closed?'VOTING CLOSED':'NOMINEE RACE'}</span></div>
  <div className="ssl-ballot-body">
   <div className="ssl-allstar-status">
    {close!==null?<><strong>{closed?'Voting closed':'Time remaining: '+countdown(close-now)}</strong><span>Closes {dateLabel(remote.closesAt)}</span></>:<><strong>Voting opens automatically after Week 11</strong><span>{released} / {scheduled||'—'} Week 11 games publicly released · 48-hour voting window</span></>}
    <p>18 votes per conference, per signed-in account. One vote per player, even if they appear in multiple categories. Add or revoke votes freely until the deadline.</p>
    {open&&!signed&&<p>Sign in to cast your votes.</p>}
    {error&&<p className="inline-message" role="status">{error}</p>}
   </div>
   <div className="subnav ssl-allstar-conferences" role="tablist" aria-label="All-Star conferences">{Object.entries(names).map(([id,label])=><button key={id} type="button" role="tab" aria-selected={conference===id} className={conference===id?'active':''} onClick={()=>setConference(id)}><ConferenceMark id={id} size={27}/>{label}{signed&&close!==null&&<small>{counts[id]} / 18 votes</small>}</button>)}</div>
   <div className="subnav ssl-allstar-categories" role="tablist" aria-label="Nominee categories">{categories.map(c=><button type="button" role="tab" key={c.key} aria-selected={category===c.key} className={category===c.key?'active':''} onClick={()=>setCategory(c.key)}>{c.label}</button>)}</div>
   <div className="ssl-allstar-heading"><div><h3>Top {current.limit} · {current.heading}</h3><small>{names[conference]}{close!==null?' · Week 11 nominee snapshot':''}</small></div>{signed&&close!==null&&<strong>{18-picks.length} votes remaining</strong>}</div>
   <div className="table-scroll"><table className="ssl-stat-table ssl-allstar-table"><thead><tr><th>RANK</th><th>PLAYER</th><th>TEAM</th><th>GP</th><th>{category.toUpperCase()}/G</th>{(open||closed)&&<th>{closed?'VOTES':'YOUR VOTE'}</th>}</tr></thead><tbody>
   {rows.map(row=>{
    const p=players.get(Number(row.player)),chosen=picks.includes(Number(row.player));
    return <tr key={row.player}><td className="roster-number">{row.rank}</td><td><PlayerProfileLink player={p} className="portrait-label"><PlayerPortrait player={p} size={38}/><strong>{p?.name||'Player '+row.player}</strong></PlayerProfileLink></td><td>{row.teamName}</td><td>{row.gamesPlayed}</td><td><strong>{Number(row.average).toFixed(2)}</strong></td>{closed?<td>{remote.totals?.[conference+':'+row.player]||0}</td>:open?<td>{signed?<button type="button" className={chosen?'outline-btn ssl-allstar-selected':'outline-btn'} disabled={pending||(!chosen&&picks.length>=18)} aria-pressed={chosen} onClick={()=>toggle(Number(row.player))}>{chosen?<><CheckCircle2 size={15}/> Revoke</>:'Vote'}</button>:'—'}</td>:null}</tr>;
   })}
   </tbody></table>{!rows.length&&<p className="ssl-allstar-empty">No players in this category have played at least 7 publicly released regular-season games yet.</p>}</div>
  </div>
 </section>;
}
