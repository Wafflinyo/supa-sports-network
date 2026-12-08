import test from 'node:test'
import assert from 'node:assert/strict'
import {canIssue,canTarget,parseIds} from '../supabase/functions/league-recovery/authorization.mjs'
const owner='11111111-1111-4111-8111-111111111111'
const gm='22222222-2222-4222-8222-222222222222'
const other='33333333-3333-4333-8333-333333333333'
const now=100000
const admins=parseIds(owner)
const eligible=parseIds(gm)
const base={userId:owner,claims:{sub:owner,aal:'aal2',amr:[{method:'totp',timestamp:now-30}]},access:{role:'commissioner',slot:0},admins,now}
test('owner with verified fresh MFA and commissioner session is allowed',()=>assert.equal(canIssue(base),true))
test('shared commissioner code does not authorize another account',()=>assert.equal(canIssue({...base,userId:other,claims:{...base.claims,sub:other}}),false))
test('ordinary GM, participant, or missing access is denied',()=>{
 for(const access of [{role:'gm',slot:1},{role:'participant'},null,{role:'commissioner',slot:1}])assert.equal(canIssue({...base,access}),false)
})
test('AAL1, stale MFA, missing MFA, future MFA, mismatched identity all denied',()=>{
 for(const claims of [{...base.claims,aal:'aal1'},{...base.claims,amr:[{method:'totp',timestamp:now-301}]},{...base.claims,amr:[]},{...base.claims,amr:[{method:'totp',timestamp:now+1}]},{...base.claims,sub:gm},null])assert.equal(canIssue({...base,claims}),false)
})
test('unconfigured or malformed allowlist fails closed',()=>{
 for(const value of ['',undefined,owner+',bad'])assert.equal(canIssue({...base,admins:parseIds(value)}),false)
})
test('only explicitly eligible non-administrative target accounts allowed',()=>{
 const input={actorId:owner,admins,eligible}
 assert.equal(canTarget({...input,targetId:gm}),true)
 for(const targetId of [owner,other,null,'bad'])assert.equal(canTarget({...input,targetId}),false)
 assert.equal(canTarget({...input,targetId:gm,admins:parseIds(owner+','+gm)}),false)
 assert.equal(canTarget({...input,targetId:gm,eligible:new Set()}),false)
})
