import React, {useRef,useState} from 'react'
import {createClient} from '@supabase/supabase-js'
import connection from './supabase-config.json'

export const leagueRecoveryEnabled = import.meta.env.VITE_LEAGUE_RECOVERY_ENABLED === 'true'

// A recovery session stays separate from the normal league session. Only
// Supabase can validate the one-time proof supplied by the account holder.
export function LeagueRecovery({onBack}) {
 const [username,setUsername]=useState('')
 const [code,setCode]=useState('')
 const [password,setPassword]=useState('')
 const [confirmation,setConfirmation]=useState('')
 const [busy,setBusy]=useState(false)
 const [message,setMessage]=useState('')
 const [done,setDone]=useState(false)
 const lock=useRef(false)
 async function submit(event) {
  event.preventDefault()
  if(lock.current || done) return
  const name=username.trim().toLowerCase()
  if(!/^[a-z0-9_]{3,24}$/.test(name) || !/^[0-9]{6,10}$/.test(code.trim()) ||
     password.length<10 || password.length>128 || password!==confirmation) {
   setMessage('Check your username, recovery code, and matching new passwords.')
   return
  }
  lock.current=true;setBusy(true);setMessage('')
  let client=null,verified=false,changed=false
  try {
   const url=import.meta.env.VITE_SUPABASE_URL || connection.url
   const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || connection.publishableKey
   if(!url || !key) throw new Error('Recovery is not configured')
   client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'ssl-recovery-isolated'}})
   const email=name+'@accounts.supasports.invalid'
   const result=await client.auth.verifyOtp({email,token:code.trim(),type:'recovery'})
   if(result.error || !result.data.session || result.data.user?.email?.toLowerCase()!==email) {
    setMessage('Invalid or expired recovery code. Contact your league administrator for a new one.')
    return
   }
   verified=true
   const update=await client.auth.updateUser({password})
   if(update.error) {
    setMessage('Could not change your password. Contact your league administrator for a new recovery code.')
    return
   }
   changed=true
   setDone(true)
   setCode('');setPassword('');setConfirmation('')
   const logout=await client.auth.signOut({scope:'global'})
   setMessage(logout.error?'Password changed. Previous sessions could not be confirmed as revoked; contact your administrator.':'Password changed. Sign in again using your new password and normal GM code.')
  } catch {
   setMessage(changed?'Password changed. Contact your administrator to confirm session revocation.':'Recovery could not be completed. Contact your league administrator.')
  } finally {
   if(client && verified && !changed) await client.auth.signOut({scope:'local'}).catch(()=>{})
   lock.current=false;setBusy(false)
  }
 }
 return <section aria-label="Recover league account">
  <p>Enter a one-time recovery code obtained privately through your league administrator after identity verification. Never share your new password.</p>
  {!done&&<form onSubmit={submit}>
   <label htmlFor="recover-username">USERNAME</label>
   <input id="recover-username" autoComplete="username" required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" value={username} onChange={e=>setUsername(e.target.value)}/>
   <label htmlFor="recover-code">RECOVERY CODE</label>
   <input id="recover-code" autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6,10}" maxLength={10} value={code} onChange={e=>setCode(e.target.value)}/>
   <label htmlFor="recover-password">NEW PASSWORD</label>
   <input id="recover-password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)}/>
   <label htmlFor="recover-confirmation">CONFIRM NEW PASSWORD</label>
   <input id="recover-confirmation" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={confirmation} onChange={e=>setConfirmation(e.target.value)}/>
   <button className="red-btn" disabled={busy}>{busy?'PLEASE WAIT…':'SET NEW PASSWORD'}</button>
  </form>}
  {message&&<p className="inline-message" role="status">{message}</p>}
  <button type="button" className="outline-btn" disabled={busy} onClick={onBack}>BACK TO SIGN IN</button>
 </section>
}
