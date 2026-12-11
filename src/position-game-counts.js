// Count actual reported appearances, not lineup assignments. A player
// who switches positions during a game earns one appearance at each position.
const order=['P','C','1B','2B','3B','SS','LF','CF','RF'];
export function addPositionGame(stats,positions){
 const list=Array.isArray(positions)?positions:[positions];
 const unique=new Set(list.flatMap(p=>String(p??'').split(/[\/,;→\-]+/)).map(p=>p.trim().toUpperCase()).filter(p=>order.includes(p)));
 const counts=stats.positionGameCounts||(stats.positionGameCounts={});
 for(const p of unique)counts[p]=(counts[p]||0)+1;
 stats.positionsPlayed=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]||order.indexOf(a)-order.indexOf(b));
 return stats;
}
export function formatPositionsPlayed(stats){
 const list=stats?.positionsPlayed;
 if(!Array.isArray(list)||!list.length)return '—';
 return list.map(p=>Number.isInteger(stats?.positionGameCounts?.[p])?p+' ('+stats.positionGameCounts[p]+')':p).join(', ');
}
