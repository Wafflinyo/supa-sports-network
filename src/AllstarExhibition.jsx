import React,{useMemo,useState} from 'react';
import {Star,MapPin,Clock3} from 'lucide-react';
import {ConferenceMark} from './ConferenceMark.jsx';
import {PlayerPortrait} from './PlayerPortrait.jsx';
import {PlayerProfileLink} from './PlayerProfileLink.jsx';
import {stadiumStats,stadiumStatFields} from './allstar-stadium-data.js';
import pool from './players.json';
import './allstar-exhibition.css';
const players=new Map(pool.map(p=>[Number(p.id),p]));
const points=new Set(['ogp','dgp','pgp','tgp']);
const date=t=>new Date(t).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET';
export function AllstarSchedule({season,compact=false,onClick}){
 if(!season?.schedulePublished)return null;
 const a=season.allstarEvent||{};
 const venue=a.stadium||'Stadium TBD';
 if(compact)return <button type="button" className="ssl-home-match ssl-allstar-upcoming" onClick={onClick}><span className="ssl-home-match-line"><strong>ALLSTAR GAME</strong><Star size={17}/></span><span className="ssl-home-match-line"><strong><ConferenceMark id="supa" size={22}/> Supa</strong><span>VS</span><strong><ConferenceMark id="galaxy" size={22}/> Galaxy</strong></span><span>{venue}</span></button>;
 return <section className="panel season-game ssl-allstar-exhibition" id="ssl-schedule-game-allstar" style={{scrollMarginTop:125}}>
  <div><small>ALL-STAR BREAK · BETWEEN WEEKS 11 AND 12</small><h3>Allstar Game</h3><div className="ssl-allstar-conference-match"><span><ConferenceMark id="supa" size={30}/> Supa</span><strong>VS</strong><span><ConferenceMark id="galaxy" size={30}/> Galaxy</span></div>
   <p><MapPin size={16}/> {a.stadium?venue+' · Hosted by '+a.hostName:'Stadium TBD'}{a.drawnAt&&' · Drawn '+date(a.drawnAt)}</p>
   {!a.stadium&&<p><Clock3 size={16}/> {a.drawAt?'Random stadium draw: '+date(a.drawAt):'Random stadium draw 30 minutes after the initial voting window closes.'}</p>}
   <strong>UPCOMING · EXHIBITION</strong>
   {a.finalizedAt&&<div className="ssl-allstar-rosters">{['supa','galaxy'].map(c=><div key={c}><h4>{c==='supa'?'Supa':'Galaxy'} All-Stars</h4><ol>{(a.rosters?.[c]||[]).map(r=>{const p=players.get(Number(r.player));return <li key={r.player}><PlayerProfileLink player={p} className="portrait-label" showHeatMark={false}><PlayerPortrait player={p} size={27}/><strong>{p?.name||'Player '+r.player}</strong></PlayerProfileLink><small>{r.votes} votes</small></li>})}</ol></div>)}</div>}
  </div>
 </section>;
}
export function StadiumStats({season}){
 const [mode,setMode]=useState('Totals'),[sort,setSort]=useState({key:'stadium',direction:'asc'});
 const source=useMemo(()=>stadiumStats(season),[season]);
 const average=mode==='Averages per Game';
 const value=(r,k)=>k==='stadium'||k==='hostName'||k==='gp'?r[k]:(average?r.averages:r.totals)[k];
 const rows=source.slice().sort((a,b)=>{const x=value(a,sort.key),y=value(b,sort.key);if(x===null&&y!==null)return 1;if(y===null&&x!==null)return -1;const cmp=typeof x==='string'?x.localeCompare(y):Number(x)-Number(y);return cmp*(sort.direction==='asc'?1:-1)||a.stadium.localeCompare(b.stadium);});
 const columns=[['stadium','Stadium'],['hostName','Home Franchise'],['gp','GP'],...stadiumStatFields.map(([k,label])=>[k,label+(average?' / G':'')])];
 return <section className="panel season-box ssl-stadium-stats"><h2>STADIUM {average?'AVERAGES':'TOTALS'}</h2>
  <div className="stat-view-switch" role="group" aria-label="Stadium stat display">{['Totals','Averages per Game'].map(x=><button key={x} type="button" className={mode===x?'active':''} aria-pressed={mode===x} onClick={()=>setMode(x)}>{x}</button>)}</div>
  <p>Released regular-season games only. Both teams count toward each stadium's totals; averages divide by games at that venue. Shutouts count once per scoreless win. Double/triple plays use credited player statistics.</p>
  <div className="season-table" role="region" aria-label="Stadium statistics" tabIndex={0}><table className="ssl-team-stats-table"><thead><tr>{columns.map(([k,label])=><th key={k} scope="col" aria-sort={sort.key===k?(sort.direction==='asc'?'ascending':'descending'):'none'}><button className="team-stats-sort" type="button" onClick={()=>setSort(old=>({key:k,direction:old.key===k?(old.direction==='asc'?'desc':'asc'):['stadium','hostName'].includes(k)?'asc':'desc'}))}>{label} {sort.key===k?(sort.direction==='asc'?'▲':'▼'):'↕'}</button></th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.stadium}>{columns.map(([k])=>{const v=value(r,k);return <td key={k}>{v===null?'—':typeof v==='number'&&k!=='gp'&&(average||points.has(k))?v.toFixed(2):v}</td>})}</tr>)}</tbody></table></div>
  {!rows.length&&<p>Stadium statistics appear once home stadiums are assigned.</p>}
 </section>;
}
export function AllstarHeadline({story,onOpen}){
 return <section className="hero ssl-home-hero ssl-allstar-headline" aria-label={story.title}><div><span className="eyebrow">SUPA LEAGUE TV · {story.label}</span><h1>{story.title}</h1>{story.rosters?<div className="ssl-allstar-headline-rosters">{story.rosters.map(r=><section key={r.conference}><h3><ConferenceMark id={r.conference} size={28}/> {r.conference==='supa'?'Supa':'Galaxy'} All-Stars</h3><p>{r.runs} runs · {r.homeRuns} HRs · {r.rbi} RBIs · {r.pitchStrikeouts} K</p><ol>{r.members.map(p=><li key={p.player}>{p.name} <small>· {p.votes} votes</small></li>)}</ol>{r.leaders.map(p=><p key={p.label}>{p.label} leader: {p.name} · {p.value.toFixed(2)}</p>)}</section>)}</div>:<p>{story.summary}</p>}<button type="button" className="yellow-btn" onClick={()=>onOpen(story)}>{story.destination==='Voting'?'VIEW ALL-STAR VOTING':'VIEW ALL-STAR GAME'} ›</button></div></section>;
}
