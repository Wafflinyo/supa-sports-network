import { createClient } from 'npm:@supabase/supabase-js@2.117.2'
import { canIssue,canTarget,parseIds } from './authorization.mjs'

// No password change is performed here. Native Auth issues a one-time proof.
// This function is disabled until the project owner has configured and tested it.
Deno.serve(async req=>{
 const origin=Deno.env.get('LEAGUE_RECOVERY_ORIGIN')||''
 const allowed=origin.startsWith('https://') && req.headers.get('origin')===origin
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Pragma':'no-cache','Access-Control-Allow-Origin':allowed?origin:'','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'}
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers})
 const deny=()=>reply(403,{error:'Recovery is not authorized.'})
 if(!allowed) return deny()
 if(req.method==='OPTIONS') return new Response(null,{status:204,headers})
 if(req.method!=='POST') return reply(405,{error:'POST required.'})
 if(Deno.env.get('LEAGUE_RECOVERY_ENABLED')!=='true') return reply(503,{error:'Recovery is not enabled.'})
 try {
  const admins=parseIds(Deno.env.get('LEAGUE_RECOVERY_ADMIN_IDS'))
  const eligible=parseIds(Deno.env.get('LEAGUE_RECOVERY_ELIGIBLE_IDS'))
  if(!admins.size||!eligible.size) return deny()
  const url=Deno.env.get('SUPABASE_URL')
  const anon=Deno.env.get('SUPABASE_ANON_KEY')
  const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authHeader=req.headers.get('authorization')||''
  const match=authHeader.match(/^Bearer ([^\s]+)$/i)
  if(!url||!anon||!secret||!match) return deny()
  const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const identity=await caller.auth.getUser(match[1])
  if(identity.error||!identity.data.user) return deny()
  const verified=await caller.auth.getClaims(match[1])
  const access=await caller.rpc('league_session_access')
  const actorId=identity.data.user.id
  if(verified.error||access.error||!canIssue({userId:actorId,claims:verified.data?.claims,access:access.data,admins,now:Math.floor(Date.now()/1000)})) return deny()
  const body=await req.json()
  const name=typeof body.username==='string'?body.username.trim().toLowerCase():''
  if(!/^[a-z0-9_]{3,24}$/.test(name)||body.identityConfirmed!==true) return reply(400,{error:'A valid username and private identity verification are required.'})
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const allow=async(bucket_key:string,max_attempts:number)=>{
   const r=await admin.rpc('league_auth_allow',{bucket_key,max_attempts})
   return !r.error && r.data===true
  }
  if(!await allow('recovery:actor:'+actorId,3)||!await allow('recovery:global',10)) return reply(429,{error:'Recovery limit reached. Try later.'})
  const profile=await admin.from('league_profiles').select('user_id,username').eq('username',name).maybeSingle()
  const targetId=profile.data?.user_id
  if(profile.error||!canTarget({actorId,targetId,admins,eligible})) return deny()
  const target=await admin.auth.admin.getUserById(targetId)
  const email=name+'@accounts.supasports.invalid'
  if(target.error||target.data.user?.id!==targetId||target.data.user?.email?.toLowerCase()!==email) return deny()
  if(!await allow('recovery:target:'+targetId,1)) return reply(429,{error:'Recovery limit reached. Try later.'})
  // Expiry and single-use enforcement belong to Supabase Auth. Owner must
  // confirm the project's OTP expiry is no more than 15 minutes before enabling.
  const result=await admin.auth.admin.generateLink({type:'recovery',email})
  const code=result.data?.properties?.email_otp
  if(result.error||result.data?.user?.id!==targetId||typeof code!=='string'||!/^\d{6,10}$/.test(code)) return reply(502,{error:'Recovery code could not be issued.'})
  // Minimal audit metadata only. Never log a code, link, password or token.
  console.info(JSON.stringify({event:'league_recovery_issued',actorId,targetId}))
  return reply(200,{code})
 }catch{return reply(400,{error:'Recovery could not be processed.'})}
})
