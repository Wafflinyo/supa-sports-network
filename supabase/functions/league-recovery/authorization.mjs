// Pure, fail-closed authorization checks; the caller must verify the JWT first.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function parseIds(value) {
 const list=(value||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean)
 return list.length && list.every(x=>uuid.test(x)) ? new Set(list) : new Set()
}
export function canIssue({userId,claims,access,admins,now}) {
 if(typeof userId!=='string'||!uuid.test(userId)||!admins.has(userId.toLowerCase())) return false
 if(claims?.sub!==userId||claims?.aal!=='aal2'||access?.role!=='commissioner'||access?.slot!==0) return false
 return Array.isArray(claims.amr) && claims.amr.some(entry=>
  entry?.method==='totp' && Number.isInteger(entry.timestamp) &&
  entry.timestamp<=now && entry.timestamp>=now-300)
}
export function canTarget({actorId,targetId,admins,eligible}) {
 return typeof targetId==='string' && uuid.test(targetId) &&
  actorId!==targetId && !admins.has(targetId.toLowerCase()) && eligible.has(targetId.toLowerCase())
}
