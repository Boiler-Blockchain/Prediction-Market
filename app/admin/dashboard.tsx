'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import './dashboard.css'

type Snapshot={
  actor:number,active:number,revision:number,volume:number,matches:number,paused:boolean,hostPaused:boolean,
  admins:{user_id:number}[],suspended:{user_id:number,reason:string,since:string}[],
  markets:{id:number,title:string,volume:number,participants:number,status:string}[],
  reports:{id:number,market:number,trader:number,message:string,reports:number}[],
  hidden:{id:number,user_id:number,message:string,market:number}[],
  review:{trader:number,counterparty:number,markets:number,shares:number,minPercent:number}[],
  history:{actor:number,decision:string,target:number|null,reason:string,recorded:string}[]
}
type Action={choice:string,subject:number|null,description:string,actor:number,revision:number}

export default function Dashboard(){
  const [data,setData]=useState<Snapshot|null>(null)
  const [pending,setPending]=useState<Action|null>(null)
  const [reason,setReason]=useState('')
  const [trader,setTrader]=useState('')
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [stamp,setStamp]=useState('')
  const dialog=useRef<HTMLDialogElement>(null)
  const inFlight=useRef(false)
  const refresh=useCallback(async(action?:Action,why?:string)=>{
    if(inFlight.current)return
    inFlight.current=true
    setBusy(true)
    setNotice('')
    try{
      const call=async(method:string)=>{
        const r=await fetch('/api/admin',{method,cache:'no-store',signal:AbortSignal.timeout(18000),
          ...(method==='POST'?{headers:{'Content-Type':'application/json'},body:JSON.stringify({
            choice:action?.choice,subject:action?.subject,actor:action?.actor,revision:action?.revision,reason:why
          })}:{})})
        if(r.status===401||r.status===403){setData(null);window.location.replace('/');throw Error('Access expired.')}
        const value=await r.json()
        if(!r.ok)throw Error(value.error||'Refresh before retrying.')
        return value
      }
      if(action){
        await call('POST')
        setTrader('')
        setNotice('Change recorded.')
      }
      setData(await call('GET'))
      setStamp(new Date().toLocaleTimeString())
    }catch(err){
      setData(null)
      setNotice(err instanceof Error&&err.name==='Error'?err.message:'Connection interrupted. Refresh to verify the latest state.')
    }finally{inFlight.current=false;setBusy(false)}
  },[])
  useEffect(()=>{
    const update=()=>{if(!document.hidden&&!dialog.current?.open)void refresh()}
    const timer=setInterval(update,30000)
    const initial=setTimeout(update,0)
    document.addEventListener('visibilitychange',update)
    return ()=>{clearTimeout(initial);clearInterval(timer);document.removeEventListener('visibilitychange',update)}
  },[refresh])
  function ask(choice:string,subject:number|null,description:string){
    if(!data||busy)return
    setPending({choice,subject,description,actor:data.actor,revision:data.revision})
    setReason('')
    dialog.current?.showModal()
  }
  const id=Number(trader)
  const eligible=data&&Number.isSafeInteger(id)&&id>0&&!data.admins.some(a=>a.user_id===id)&&!data.suspended.some(a=>a.user_id===id)
  return <main className="adminDesk">
    <header><form action="/trade" method="get"><button className="home">‹ BoilerMarket</button></form><span>Operations</span>
      <button disabled={busy} onClick={()=>void refresh()}>{busy?'Updating…':'Refresh'}</button></header>
    <h1>Exchange overview</h1>
    <p role="status">{notice|| (data?'Trader '+data.actor+' · Updated '+stamp+' · Refreshes every 30 seconds':'Checking access…')}</p>
    {data&&<>
      <div className="adminStats">
        <div>Signed-in traders<strong>{data.active}</strong></div>
        <div>Open markets<strong>{data.markets.filter(m=>m.status==='Open').length}</strong></div>
        <div>Matched trades<strong>{data.matches.toLocaleString()}</strong></div>
        <div>Shares traded<strong>{data.volume.toLocaleString()}</strong></div>
      </div>
      <section className="adminRow"><div><h2>{data.paused||data.hostPaused?'New orders paused':'Trading open'}</h2>
        <p>{data.hostPaused?'Host override active. Only the host can lift it.':'Pausing blocks new orders. Existing orders remain open. Cancellations and payouts continue.'}</p></div>
        <button disabled={busy||data.hostPaused} onClick={()=>ask(data.paused?'resume':'pause',null,data.paused?'Resume new orders for everyone':'Pause new orders for everyone')}>{data.paused?'Resume orders':'Pause orders'}</button></section>
      <section><h2>Markets</h2>
        <table><thead><tr><th>Contract</th><th>Traders</th><th>Shares</th><th>Status</th></tr></thead>
          <tbody>{data.markets.map(m=><tr key={m.id}><td>{m.title}</td><td>{m.participants}</td><td>{m.volume}</td><td className={'status'+m.status}>{m.status}</td></tr>)}</tbody></table>
        {!data.markets.length&&<p>No outstanding markets.</p>}</section>
      <section><h2>Reported comments · {data.reports.length}</h2>
        {!data.reports.length&&<p>No reports awaiting review.</p>}
        {data.reports.map(r=><div className="adminRow" key={r.id}><div><small>Market {r.market} · Trader {r.trader} · {r.reports} reports</small><p>{r.message}</p></div>
          <button onClick={()=>ask('dismiss',r.id,'Dismiss reports for comment #'+r.id)}>Dismiss</button>
          <button onClick={()=>ask('hide',r.id,'Hide comment #'+r.id)}>Hide</button></div>)}
        <details><summary>Hidden comments · latest 100</summary>{data.hidden.map(c=><div key={c.id} className="adminRow"><div><small>Market {c.market} · Trader {c.user_id}</small><p>{c.message}</p></div><button onClick={()=>ask('restore',c.id,'Restore comment #'+c.id)}>Restore</button></div>)}</details></section>
      <section><h2>Concentrated trading</h2>
        <p>Pairs matching at least 90% of each trader’s volume across five or more resolved markets. Review only.</p>
        {data.review.map(r=><div className="adminRow" key={r.trader+'-'+r.counterparty}><b>Traders {r.trader} and {r.counterparty}</b><span>{r.markets} markets · {r.shares} shares · ≥{r.minPercent}%</span></div>)}
        {!data.review.length&&<small>No pairs flagged.</small>}</section>
      <section><h2>Trader restrictions</h2><p>Suspension blocks new orders, custom markets, comments, profile edits and wallet linking. Open orders remain eligible to fill. Traders can cancel them and receive payouts.</p>
        <div className="adminRow"><input aria-label="Trader ID" placeholder="Trader ID" value={trader} onChange={e=>setTrader(e.target.value.replace(/\D/g,''))}/>
          <button disabled={!eligible||busy} onClick={()=>ask('suspend',id,'Suspend Trader '+id+' across all linked logins')}>Suspend trader</button></div>
        {data.suspended.map(s=><div className="adminRow" key={s.user_id}><div>Trader {s.user_id}<p>{s.reason}</p></div><button onClick={()=>ask('reinstate',s.user_id,'Reinstate Trader '+s.user_id)}>Reinstate</button></div>)}</section>
      <section><h2>Admin activity</h2><p>Authorized accounts · {data.admins.map(a=>'Trader '+a.user_id).join(', ')}</p>
        {data.history.map((h,i)=><div className="adminRow" key={i}><div><b>Trader {h.actor} · {h.decision} {h.target&&'#'+h.target}</b><p>{h.reason}</p></div><small>{new Date(h.recorded).toLocaleString()}</small></div>)}
        {!data.history.length&&<small>No decisions recorded.</small>}</section>
    </>}
    <dialog ref={dialog} aria-labelledby="decisionTitle"><form onSubmit={e=>{
      e.preventDefault()
      if(!pending||busy||reason.trim().length<3)return
      dialog.current?.close()
      void refresh(pending,reason.trim())
    }}>
      <h2 id="decisionTitle">{pending?.description}</h2>
      <label>Reason for the admin log<textarea required maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <div className="adminRow"><button type="button" onClick={()=>dialog.current?.close()}>Cancel</button>
      <button className="approve" disabled={busy||reason.trim().length<3}>Confirm {pending?.choice}</button></div>
    </form></dialog>
  </main>
}
