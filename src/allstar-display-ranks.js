// Server ranks are score groups, not displayed positions. Break ordinary
// ties alphabetically, and retain shared numbering only at the roster cutoff.
export function displayAllstarRanks(rows,nameOf){
 const sorted=rows.slice().sort((a,b)=>a.rank-b.rank||nameOf(a.player).localeCompare(nameOf(b.player),'en',{sensitivity:'base'})||a.player-b.player);
 let next=1,cutoffRank=null;
 return sorted.map(row=>{
  if(row.cutoffTie){
   if(cutoffRank===null)cutoffRank=next++;
   return {...row,displayRank:cutoffRank};
  }
  return {...row,displayRank:next++};
 });
}
