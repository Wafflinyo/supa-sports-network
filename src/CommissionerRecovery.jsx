import React,{useRef,useState} from 'react'

export default function CommissionerRecovery({supabase}) {
 const [username,setUsername]=useState('')
 const [otp,setOtp]=useState('')
 const [confirmed,setConfirmed]=useState(false)
 const [code,setCode]=useState('')
 const [busy,setBusy]=useState(false)
 const [message,setMessage]=useState('')
 const lock=useRef(false)
 async function issue(e) {
  e.preventDefault()
  if(lock.current||!confirmed) return
  lock.current=true;setBusy(true);setCode('');setMessage('')
  try {
   const factors=await supabase.auth.mfa.listFactors()
   const factor=factors.data?.totp?.find(x=>x.status==='verified')
   if(factors.error||!factor) {
    setMessage('Recovery requires a verified authenticator app on a designated administrator account.')
    return
   }
   const result=await supabase.auth.mfa.challengeAndVerify({factorId:factor.id,code:otp.trim()})
   if(result.error||!result.data?.access_token) {
    setMessage('Authenticator verification failed. Try a fresh code.')
    return
   }
   const response=await supabase.functions.invoke('league-recovery',{body:{username:username.trim(),identityConfirmed:confirmed},headers:{Authorization:'Bearer '+result.data.access_token}})
   if(response.error||!/^\d{6,10}$/.test(response.data?.code||'')) {
    setMessage('Recovery was not authorized or is temporarily unavailable. Contact the project owner.')
    return
   }
   setCode(response.data.code)
   setMessage('Send this one-time code privately to the verified account holder. Do not sign in for them.')
  }catch{setMessage('Recovery could not be completed. Contact the project owner.')}
  finally{setOtp('');setConfirmed(false);setBusy(false);lock.current=false}
 }
 return <div className="gm-code-row">
  <strong>GM PASSWORD RECOVERY</strong>
  <p>Only designated recovery administrators with a verified authenticator app can issue codes. Verify the account holder through an established private contact channel first.</p>
  <form onSubmit={issue}>
   <label htmlFor="gm-recovery-username">GM USERNAME</label>
   <input id="gm-recovery-username" required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" autoComplete="off" value={username} disabled={busy} onChange={e=>{setUsername(e.target.value);setCode('');setConfirmed(false)}}/>
   <label htmlFor="gm-recovery-otp">YOUR AUTHENTICATOR CODE</label>
   <input id="gm-recovery-otp" required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} disabled={busy} onChange={e=>setOtp(e.target.value)}/>
   <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I privately verified this account holder’s identity and confirmed their request.</label>
   <button className="outline-btn" disabled={busy||!confirmed}>{busy?'PLEASE WAIT…':'GENERATE RECOVERY CODE'}</button>
  </form>
  {code&&<div className="code-receipt"><strong>One-time recovery code</strong><code>{code}</code><button type="button" className="outline-btn" onClick={()=>navigator.clipboard.writeText(code).then(()=>setMessage('Code copied. Send it privately to the account holder.')).catch(()=>setMessage('Select and copy the code manually.'))}>COPY CODE</button><button type="button" className="text-link" onClick={()=>setCode('')}>HIDE CODE</button></div>}
  {message&&<p role="status" className="inline-message">{message}</p>}
 </div>
}
