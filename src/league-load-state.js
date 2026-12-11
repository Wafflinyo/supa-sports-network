// Preserve public auxiliary data while refreshing the primary season response.
const publicFields=['allstarEvent','preseasonResults','preseasonReports'];
const defaultValue=key=>key==='allstarEvent'?null:[];
// In completed/active regular seasons the running server clock is provided
// separately by league.now. Avoid recalculating every stat and news item
// just because the RPC timestamp changed. During draft/setup retain the clock.
const settledStatus=new Set(['regular','postseason','retention','offseason','archived']);
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
export function mergeLeagueSnapshot(previous,raw,aux=null){
 const byId=new Map(previous.map(s=>[String(s.id),s]));
 const next=raw.map(s=>{
  const old=byId.get(String(s.id));
  const result={...s};
  for(const field of publicFields){
   const values=aux?.[field];
   result[field]=values?.has(String(s.id))?values.get(String(s.id)):old?.[field]??defaultValue(field);
  }
  if(old&&settledStatus.has(s.status)&&old.status===s.status){
   // The serverNow-only difference is harmless after the lottery/draft.
   const compare={...result,serverNow:old.serverNow};
   if(same(old,compare))return old;
  }
  return old&&same(old,result)?old:result;
 });
 return next.length===previous.length&&next.every((s,i)=>s===previous[i])?previous:next;
}
export function keepIfEqual(previous,next){return same(previous,next)?previous:next;}
