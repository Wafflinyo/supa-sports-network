import {homeStadium} from './matchup-display.js';
import {gamePointsForReport} from './game-points.js';

export const stadiumStatFields=[
 ['runs','Runs'],['rbi','RBIs'],['homeRuns','HRs'],['shutouts','Shutouts'],
 ['ogp','OGP'],['dgp','DGP'],['pgp','PGP'],['tgp','TGP'],
 ['doublePlays','Double Plays'],['triplePlays','Triple Plays'],['hits','Hits'],['atBats','At Bats'],
 ['doubles','Doubles'],['triples','Triples'],['grandSlams','Grand Slams'],['stolenBases','Stolen Bases'],
 ['caughtStealing','Caught Stealing'],['batWalks','Batting Walks'],['batStrikeouts','Batting Strikeouts'],
 ['putouts','Putouts'],['assists','Assists'],['bobbles','Bobbles'],['buddyJumpPutouts','Buddy Jump Putouts'],
 ['pitchStrikeouts','Pitching Strikeouts'],['pitchWalks','Pitching Walks'],['earnedRuns','Earned Runs'],
 ['pitches','Pitches'],['strikes','Strikes'],['hitsAllowed','Hits Allowed'],['hrAllowed','HR Allowed'],
];
const points=new Set(['ogp','dgp','pgp','tgp']);
const zero=()=>Object.fromEntries(stadiumStatFields.map(([key])=>[key,0]));
const n=v=>Number.isFinite(Number(v))?Number(v):0;
const validTime=t=>Number.isFinite(Date.parse(t||''));
function publicGames(season,cutoff=null,throughWeek=null){
 return (season?.games||[]).filter(g=>g.phase==='regular'&&g.stage==='final'&&validTime(g.releasedAt)&&
 (!cutoff||Date.parse(g.releasedAt)<=Date.parse(cutoff))&&
 (throughWeek===null||Number(g.week)<=throughWeek)&&g.result?.scores&&Array.isArray(g.result.players));
}
export function stadiumStats(season,cutoff=null){
 const rows=new Map();
 for(const team of season?.teams||[]){
  const stadium=homeStadium(season,team.id);
  if(stadium&&!rows.has(stadium))rows.set(stadium,{stadium,hostName:team.name,gp:0,totals:zero()});
 }
 for(const game of publicGames(season,cutoff)){
  const stadium=homeStadium(season,game.home);
  const row=rows.get(stadium);
  if(!row)continue;
  row.gp++;
  const away=Number(game.result.scores[game.away]),home=Number(game.result.scores[game.home]);
  row.totals.runs+=n(away)+n(home);
  if((away>0&&home===0)||(home>0&&away===0))row.totals.shutouts++;
  for(const p of game.result.players){
   const gp=gamePointsForReport(p);
   for(const [key] of stadiumStatFields){
    if(key==='runs'||key==='shutouts')continue;
    row.totals[key]+=n(points.has(key)?gp[key]:p.stats?.[key]);
   }
  }
 }
 return [...rows.values()].map(row=>({...row,totals:Object.fromEntries(Object.entries(row.totals).map(([k,v])=>[k,Math.round(v*100)/100])),
 averages:Object.fromEntries(Object.entries(row.totals).map(([k,v])=>[k,row.gp?v/row.gp:null]))})).sort((a,b)=>a.stadium.localeCompare(b.stadium));
}
export function allstarLineupFacts(season,roster,cutoff,players=[]){
 const ids=new Set((roster||[]).map(p=>Number(p.player)));
 const names=new Map(players.map(p=>[Number(p.id),p.name]));
 const byPlayer=new Map([...ids].map(id=>[id,{id,gp:0,tgp:0,ogp:0,dgp:0,pgp:0,homeRuns:0,rbi:0,runs:0,pitchStrikeouts:0}]));
 for(const game of publicGames(season,cutoff,11)){
  for(const p of game.result.players){
   const stat=byPlayer.get(Number(p.player));if(!stat)continue;
   const gp=gamePointsForReport(p);stat.gp++;
   for(const key of ['tgp','ogp','dgp','pgp'])stat[key]+=n(gp[key]);
   for(const key of ['homeRuns','rbi','runs','pitchStrikeouts'])stat[key]+=n(p.stats?.[key]);
  }
 }
 const rows=[...byPlayer.values()],total=key=>rows.reduce((sum,p)=>sum+p[key],0);
 const leader=(key)=>rows.filter(p=>p.gp>0).sort((a,b)=>b[key]/b.gp-a[key]/a.gp||a.id-b.id)[0];
 return {members:(roster||[]).map(p=>({...p,name:names.get(Number(p.player))||'Player '+p.player})),
  appearances:total('gp'),homeRuns:total('homeRuns'),rbi:total('rbi'),runs:total('runs'),pitchStrikeouts:total('pitchStrikeouts'),
  agp:total('gp')?total('tgp')/total('gp'):null,
  leaders:['tgp','ogp','dgp','pgp'].flatMap(key=>{const p=leader(key);return p?[{label:key==='tgp'?'AGP':key.toUpperCase()+'/G',name:names.get(p.id)||'Player '+p.id,value:p[key]/p.gp}]:[];})};
}
const fmt=v=>Number(v).toFixed(2);
export function allstarNews(season,players=[]){
 const a=season?.allstarEvent;if(!a?.openedAt)return [];
 const base={seasonId:season.id,season:season.name,category:'allstar',private:false,week:11};
 const news=[{...base,id:'allstar-open:'+season.id,at:a.openedAt,label:'ALL-STAR VOTING',title:'S'+a.seasonNumber+' All-Star voting is open!',
 summary:'Vote for your nine-player Supa and Galaxy All-Star teams. Every league account receives 16 general votes and two reserved Pitcher Votes per conference. Voting closes '+new Date(a.closesAt).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET.',destination:'Voting'}];
 if(a.finalizedAt){
  const rosters=['supa','galaxy'].map(c=>({conference:c,...allstarLineupFacts(season,a.rosters?.[c],a.closesAt,players)}));
  news.push({...base,id:'allstar-rosters:'+season.id,at:a.finalizedAt,label:'ALL-STAR RESULTS',title:'S'+a.seasonNumber+' All-Star lineups are official!',
   rosters,summary:rosters.map(r=>(r.conference==='supa'?'Supa':'Galaxy')+': '+r.members.map(p=>p.name+' ('+p.votes+' votes)').join(', ')+'. Through Week 11: '+r.runs+' runs, '+r.rbi+' RBIs, '+r.homeRuns+' HRs, '+r.pitchStrikeouts+' pitching strikeouts'+(r.agp!==null?', '+fmt(r.agp)+' AGP per player appearance':'')+'. '+r.leaders.map(p=>p.name+' leads the lineup in '+p.label+' ('+fmt(p.value)+')').join('; ')+'.').join('\n\n'),destination:'Voting'});
 }
 if(a.drawnAt&&a.stadium){
  const st=stadiumStats(season,a.drawnAt).find(r=>r.stadium===a.stadium);
  const stats=st?.gp?'Across '+st.gp+' released regular-season games at this venue: '+st.totals.runs+' runs ('+fmt(st.averages.runs)+' per game), '+st.totals.homeRuns+' HRs, '+st.totals.rbi+' RBIs, '+st.totals.shutouts+' shutouts, '+fmt(st.averages.ogp)+' OGP, '+fmt(st.averages.dgp)+' DGP and '+fmt(st.averages.pgp)+' PGP per game.':'No released regular-season stadium statistics yet.';
  news.push({...base,id:'allstar-stadium:'+season.id,at:a.drawnAt,label:'ALL-STAR STADIUM DRAW',title:'S'+a.seasonNumber+' All-Star Game will be held at '+a.hostName+'’s '+a.stadium+'!',summary:'Randomly selected from '+a.eligibleCount+' active stadiums. '+stats,destination:'Schedule'});
 }
 return news;
}
