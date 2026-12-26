const $=id=>document.getElementById(id)
const money=n=>usd.format(n/100)
const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const line=(a,b)=>'<div class="line"><span>'+a+'</span><b>'+b+'</b></div>'
let state,selected=1,buy=true,yes=true,busy=false,tab=false,timer,action
let online=false,poll
const market=()=>state.markets[selected-1]
const closed=m=>m.result!==undefined
const last=m=>closed(m)?(m.result?100:0):m.trades.at(-1)?.p
const chance=m=>last(m)===undefined?'—':last(m)+'%'
const holding=(m,y)=>state.positions[m.m+'-'+Number(y)]||0
const label=y=>y?'YES':'NO'
function notify(text){
  clearTimeout(timer)
  $('toast').textContent=text
  $('toast').hidden=false
  timer=setTimeout(()=>$('toast').hidden=true,4000)
}
let assetFilter='',sortIndex=0,section=0,accountRange='All',graphHover
$('tif').onchange=()=>ticket(false)
$('search').placeholder='Search by coin or target'
let browsing=true,category='All',fromPortfolio=false
let historyRange='All'
const watchKey=()=>state.shared?'bm:wallet:'+state.trader+':watch':'bm:crypto:watch'
function watched(){
  if(state.shared&&state.prefs)return new Set(state.prefs.watched)
  try{return new Set(JSON.parse(localStorage.getItem(watchKey())||'[]'))}
  catch{return new Set()}
}
let savingPrefs=false,prefRevision=0
async function savePreference(change){
  if(savingPrefs)return
  savingPrefs=true
  const trader=state.trader
  try{
    const res=await fetch('/api/preferences',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({trader,...change}),signal:AbortSignal.timeout(8000)})
    if(res.status===401)return location.replace('/')
    if(!res.ok||state.trader!==trader)throw Error()
    state.prefs=await res.json()
    prefRevision++
    renderInbox()
    if(change.market)render()
  }catch{
    const msg='Could not save. Refresh and try again.'
    if($('inbox').open)$('alertStatus').textContent=msg
    else notify(msg)
  }finally{savingPrefs=false}
}
function renderInbox(){
  $('bell').hidden=!state.shared
  if(!state.shared)return
  const items=state.alerts||[],seen=state.prefs?.seen||0
  const count=items.filter(a=>a.time>seen).length
  $('unread').hidden=!count
  $('unread').textContent=count>99?'99+':count
  $('bell').setAttribute('aria-label','Notifications, '+count+' unread')
  $('markSeen').disabled=!count||!state.prefs
  $('alertStatus').textContent=state.prefs?'Latest 100 account updates':'Waiting for account updates…'
  $('alertRows').innerHTML=items.map(a=>'<button class="notice '+(a.time>seen?'fresh':'')+'" '+
    (a.m?'data-market="'+a.m+'"':'data-reputation="1"')+'><strong>'+safe(a.text)+'</strong>'+
    (a.m?'<span>'+safe(state.markets[a.m-1].title)+'</span>':'')+
    '<small>'+new Date(a.time).toLocaleString()+'</small></button>').join('')||'<p>Your first fill will appear here.</p>'
}
$('bell').onclick=()=>$('inbox').showModal()
$('closeInbox').onclick=()=>$('inbox').close()
$('markSeen').onclick=()=>savePreference({seen:state.alerts[0].time})
function portfolioTotals(){
  const reserved=state.mine.reduce((sum,o)=>sum+(o.buy?o.p*o.left:0),0)
  const value=state.markets.reduce((sum,m)=>{
    const yesPrice=last(m)
    if(yesPrice==null||closed(m))return sum
    return sum+holding(m,true)*yesPrice+holding(m,false)*(100-yesPrice)
  },0)
  const total=state.cash+reserved+value
  return {value,reserved,total,change:total-100000}
}
const locked=m=>closed(m)||m.pending||!m.asset
const statusOf=m=>closed(m)?'Resolved '+label(m.result):m.pending?'Awaiting Coinbase close':m.asset?'Open':'Archived'
const coinLogo=m=>'<svg class="coin-logo" aria-hidden="true" viewBox="0 0 100 100"><use href="#coin-'+m.asset+'"/></svg>'
function art(m){
  const color={BTC:'#ffab42',ETH:'#94afff',SOL:'#54ebbe'}[m.asset]
  return '<svg class="cover" viewBox="0 0 310 130" aria-hidden="true"><rect width="310" height="130" fill="'+color+'" opacity=".1"/>'+
    '<g fill="none" stroke="'+color+'" opacity=".23">'+Array.from({length:12},(_,i)=>'<circle cx="235" cy="65" r="'+(51+i*9)+'"/>').join('')+'</g>'+
    '<use href="#coin-'+m.asset+'" x="192" y="22" width="86" height="86"/>'+
    '<text x="22" y="63" fill="'+color+'" font-size="32" font-weight="700">'+m.asset+'</text><text x="24" y="86" fill="white" font-size="13">USD MARKETS</text></svg>'
}
let feed={}
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
function drawPrices(){
  for(const asset of ['BTC','ETH','SOL']){
    const quote=feed[asset]
    const age=quote?Math.max(0,Math.floor((Date.now()-quote.time)/1000)):Infinity
    const el=$('quote'+asset)
    el.classList.toggle('fresh',age<=15)
    el.textContent=asset+' '+(age<=15?usd.format(quote.price)+'  '+age+'s ago':quote?'Stale':'Unavailable')
    el.title=quote?'Last Coinbase trade '+new Date(quote.time).toLocaleString():'No current Coinbase trade'
  }
  refreshMetrics()
}
setInterval(drawPrices,1000)
function historyPoints(m){
  const duration={'1H':3600000,'6H':21600000,'1D':86400000,'1W':604800000}[historyRange]
  return duration?m.trades.filter(t=>t.time>=Math.min(Date.now(),m.closesAt)-duration):m.trades
}
function quote(y){
  const m=market()
  const raw=Number((buy===y?m.asks:m.bids)[0]?.[0])
  return raw?(y?raw:100-raw):undefined
}
function capacity(){
  return buy?Math.floor(state.cash/(+$('price').value||100)):(state.available[selected+'-'+Number(yes)]||0)
}
function ticket(reset){
  if(!state||!market()||tab||browsing)return
  const m=market()
  $('ticket').hidden=locked(m)
  for(const [id,active] of Object.entries({buy,sell:!buy,yes,no:!yes})) $(id).setAttribute('aria-pressed',active)
  for(const y of [true,false]){
    const p=quote(y)
    $(y?'yes':'no').textContent=label(y)+'  '+(p?p+'¢':'—')
  }
  if(reset)$('price').value=quote(yes)==null&&last(m)==null?'':quote(yes)??(yes?(last(m)??50):100-(last(m)??50))
  const q=+$('qty').value,p=+$('price').value
  reviewTicket(m,q,p)
}
const cancel=o=>line((o.buy?'Buy ':'Sell ')+label(o.yes)+' · '+o.left+' @ '+o.p+'¢','<button class="link" data-cancel="'+o.id+'">Cancel</button>')
// Slot numbers are persisted in trader_profiles. Artwork uses a 64-unit grid.
const avatarArt=[
  ['Bell Tower','#69e3c1',
    '<path d="M19 58v-4h4V32l-2-3V17l-2-1 5-3 8-11 8 11 5 3-2 1v12l-2 3v22h4v4z"/>'+
    '<path fill="currentColor" d="M25 17h3v6h-3zm5 0h4v6h-4zm6 0h3v6h-3zM27 38h2v15h-2zm8 0h2v15h-2z"/>'+
    '<circle cx="32" cy="30" r="6" fill="currentColor"/><path d="M32 26v4l3 2" stroke="#13171d" fill="none" stroke-width="2"/>'],
  ['University Hall','#ffaf87',
    '<path d="M8 49V27l-2-3h5v-5h3v5h10v-5l4-3 4-12 4 12 4 3v5h10v-5h3v5h5l-2 3v22H8z"/>'+
    '<path fill="currentColor" d="M13 29h4v6h-4zm7 0h3v6h-3zm21 0h3v6h-3zm6 0h4v6h-4zM13 39h4v6h-4zm7 0h3v6h-3zm21 0h3v6h-3zm6 0h4v6h-4zM29 20h6v5h-6zm0 9h6v6h-6zm-1 20v-7a4 4 0 0 1 8 0v7z"/><path d="M24 50h16v3H24z"/>'],
  ['Elliott Hall of Music','#bdb2ff',
    '<path d="M11 30V16l42-3v17Q32 19 11 30zM7 45V32Q32 19 57 32v13Q32 38 7 45zM10 47q22-6 44 0v4H10z"/>'+
    '<path fill="currentColor" d="M13 32h3v11h-3zm8-3h3v12h-3zm9-2h4v14h-4zm10 2h3v12h-3zm8 3h3v11h-3z"/>'],
  ['Engineering Fountain','#88d8ff',
    '<path d="M25 10h4v37H6v-3Q21 40 25 10zm14 0h-4v37h23v-3Q43 40 39 10zM10 49h44l-4 4H14z"/>'+
    '<path d="M32 42V16M15 38Q21 32 21 22M49 38Q43 32 43 22" stroke="#13171d" stroke-width="2" stroke-linecap="round" fill="none"/>'],
  ['Unfinished P','#f4ce80',
    '<path fill-rule="evenodd" d="M13 13h30l8 7v12l-8 7H28v5l-11 2V22h-4zm15 9v9h12l3-3v-4l-3-2z"/>'+
    '<path d="M10 51l4-8 7-3 8 2 5 5 6-2 4 3 6-1 4 4-4 3H14z"/>'],
  ['Purdue Gateway','#ffa7b8',
    '<path d="M7 46h2V28h2v-7h6v7h2v18h2v4H9zm36 0h2V28h2v-7h6v7h2v18h2l-2 4H43zM10 17h8v3h-8zm36 0h8v3h-8z"/>'+
    '<path fill="none" stroke="#13171d" stroke-width="2.5" d="M15 22Q32 12 49 22M15 28Q32 18 49 28M23 18v6m9-8v7m9-5v6"/>'],
  ['Ross–Ade Stadium','#9de0a9',
    '<path d="M18 11h28v6H18zM12 49C-10 6 74 6 52 49l-9-6C56 17 8 17 21 43z"/>'+
    '<path fill="none" stroke="#13171d" stroke-width="3" d="M25 31v8h14v-8m-7 8v13M20 53h24"/>'+
    '<path fill="none" stroke="currentColor" stroke-width="2" d="M9 31l9 3m37-3-9 3M21 19l5 7m17-7-5 7"/>'],
  ['Boilermaker Statue','#f5d38d',
    '<path d="M30 12q4-9 12-3l2 5 2 3-17-1zM31 17l12 1-2 6-5 2-5-4zM16 9l3 3-3 9 12 4 6 3 6-3 5 3 2 10 5 4-3 4-7-5-3-8-1 6 7 13h-7l-7-9-8 9h-7l8-14 2-8-15-6 1-13zM14 53h36l-4 4H18z"/>'+
    '<path d="M11 11l15-2" stroke="#13171d" stroke-width="3"/><path d="M22 6h6v7h-6z"/>']
]
function avatar(index){
  const [name,color,art]=avatarArt[index]||avatarArt[0]
  return '<svg class="face" viewBox="0 0 64 64" aria-hidden="true" fill="#13171d" style="color:'+color+'"><title>'+name+'</title><circle cx="32" cy="32" r="32" fill="currentColor"/>'+art+'</svg>'
}
const displayName=(p,id)=>p?'@'+p.username:'Trader '+id
function profileBadge(id){
  const p=state.profiles?.[id]
  return avatar(p?.avatar??id%8)+'<span>'+safe(displayName(p,id))+'</span>'
}
function profileLink(){
  return state.shared?'<button class="profileLink" data-edit-profile="1">'+profileBadge(state.trader)+'<small>Edit profile</small></button>':''
}
function showIdentity(){
  $('identity').hidden=!state.shared
  if(!state.shared)return
  const p=state.profiles?.[state.trader]
  $('identity').innerHTML=avatar(p?.avatar??state.trader%8)+'<span>'+(p?safe(displayName(p,state.trader)):'Set profile')+'</span>'
  $('connection').textContent='● Connected · Shared exchange · '+displayName(p,state.trader)
}
function previewProfile(){
  const index=Number($('profileForm').elements.avatar.value)
  $('preview').innerHTML=avatar(index)+'<strong>@'+safe($('handle').value.trim()||'username')+'</strong>'
}
let checkedWelcome=false
function welcomeTrader(){
  if(checkedWelcome||!state.shared||!state.profiles)return
  const key='bm:welcome:'+state.trader
  checkedWelcome=true
  if(state.profiles[state.trader]||document.querySelector?.('dialog[open]'))return
  try{if(localStorage.getItem(key))return}catch{}
  editProfile(true)
  try{localStorage.setItem(key,'1')}catch{}
}
function editProfile(welcome=false){
  if(!state.shared||!state.profiles)return notify('Profiles are unavailable. Try again shortly.')
  const p=state.profiles[state.trader]
  $('profileTitle').textContent=welcome?'Welcome to BoilerMarket':'Trader profile'
  $('welcomeProfile').hidden=!welcome
  $('discardProfile').textContent=welcome?'Skip for now':'Cancel'
  $('profileError').textContent=''
  $('handle').value=p?.username||''
  $('bio').value=p?.bio||''
  $('avatars').innerHTML=avatarArt.map(([name],i)=>'<label title="'+name+'"><input type="radio" name="avatar" aria-label="'+name+'" value="'+i+'" '+(i===(p?.avatar??state.trader%8)?'checked':'')+'>'+avatar(i)+'<b>'+name+'</b></label>').join('')
  previewProfile()
  $('editor').showModal()
  $('handle').focus()
}
$('profileForm').oninput=previewProfile
$('discardProfile').onclick=()=>$('editor').close()
$('closeProfile').onclick=()=>$('profileCard').close()
$('editor').oncancel=e=>{if($('saveProfile').disabled)e.preventDefault()}
$('profileForm').onsubmit=async e=>{
  e.preventDefault()
  if($('saveProfile').disabled)return
  const trader=state.trader
  const profile={username:$('handle').value.trim(),avatar:Number(e.target.elements.avatar.value),bio:$('bio').value.trim()}
  $('saveProfile').disabled=$('discardProfile').disabled=true
  $('profileError').textContent=''
  try{
    const res=await fetch('/api/profile',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...profile,trader}),signal:AbortSignal.timeout(15000)})
    if(res.status===401)return location.replace('/')
    const result=await res.json()
    if(!result.ok){$('profileError').textContent=result.error||'Please retry.';return}
    poll?.abort()
    state.profiles={...state.profiles,[trader]:profile}
    $('editor').close()
    showIdentity()
    if(tab)render()
    notify('Profile saved')
  }catch{$('profileError').textContent='Could not confirm your save. Please retry.'}
  finally{$('saveProfile').disabled=$('discardProfile').disabled=false}
}
function milestones(record){
  if(!record)return '<small>Your first fill starts your trading record.</small>'
  const form=record.form.map(x=>'<b class="'+(x>0?'gain':x<0?'loss':'')+'">'+(x>0?'W':x<0?'L':'–')+'</b>').join('')
  return '<div class="medals">'+record.badges.map(b=>'<span>◆ '+safe(b)+'</span>').join('')+'</div>'+
    line('Markets traded',record.markets)+line('Profitable markets',record.wins)+line('Best winning streak',record.best)+
    (form?'<p>Recent results · newest on right</p><div class="formStrip">'+form+'</div>':'')
}
function scoreTrend(){
  const points=state.prefs?.scores||[]
  if(!points.length)return ''
  const path=points.map((s,i)=>(i?'L':'M')+(8+284*i/Math.max(1,points.length-1))+' '+(108-s.score)).join(' ')
  return '<article><h3>Score history</h3>'+(points.length>1?
    '<svg viewBox="0 0 300 116" role="img" aria-label="Score from zero to 100 by update"><path d="M8 8H292M8 58H292M8 108H292" stroke="#34383d"/><path d="'+path+'" stroke="var(--green)" fill="none" stroke-width="3"/></svg>':
    '<p>Your next score will start the trend line.</p>')+line('First shown',points[0].score.toFixed(2))+line('Latest',points.at(-1).score.toFixed(2))+'<small>Last '+points.length+' recorded updates</small></article>'
}
let boardFilter='All'
function currentLeaders(){
  return boardFilter==='All'?state.leaderboard:state.boards?.[boardFilter]||[]
}
function showTrader(index){
  const l=currentLeaders()[index],p=state.profiles?.[l.traderId]
  $('profileContent').innerHTML='<div class="profileHero">'+profileBadge(l.traderId)+'</div>'+
    (p?.bio?'<p>'+safe(p.bio)+'</p>':'')+line('Leaderboard','#'+(index+1))+line('Reputation',l.score.toFixed(2))+
    line('Resolved markets',l.resolved)+line('Weighted win rate',(100*l.winRate).toFixed(1)+'%')+milestones(l.record)
  $('profileCard').showModal()
}
let discussionMarket,discussionRequest
async function loadDiscussion(){
  if(!state?.shared||browsing||tab||document.hidden||!discussionMarket)return
  const id=discussionMarket
  const token=discussionRequest={}
  try{
    const res=await fetch('/api/community?market='+id,{signal:AbortSignal.timeout(7000)})
    if(!res.ok)throw Error()
    const {comments}=await res.json()
    if(token!==discussionRequest||id!==discussionMarket)return
    $('comments').innerHTML=comments.map(c=>'<div class="comment"><div>'+avatar(c.avatar)+'<b>'+safe(c.name)+'</b><small>'+new Date(c.posted).toLocaleString()+'</small>'+
      (Number.isSafeInteger(c.reportId)?'<button type="button" data-report="'+c.reportId+'">Report</button>':'')+
      '</div><p>'+safe(c.message)+'</p></div>').join('')||'<p>No comments yet.</p>'
  }catch{if(token===discussionRequest)$('comments').textContent='Discussion unavailable. Retrying automatically.'}
}
setInterval(loadDiscussion,15000)
function renderCommunity(m){
  if(!state.shared)return
  const changed=discussionMarket!==m.m
  $('discussion').hidden=false
  $('priceAlert').hidden=locked(m)||(!watched().has(m.m)&&!state.rules?.[m.m])
  if(changed){
    discussionMarket=m.m
    $('commentText').value=$('threshold').value=''
    $('commentStatus').textContent=$('alertFeedback').textContent=''
    $('direction').value='up'
    $('comments').textContent='Loading discussion…'
    void loadDiscussion()
  }
  const rule=state.rules?.[m.m]
  $('clearAlert').hidden=!rule
  $('saveAlert').textContent=rule?'Replace alert':'Set alert'
  $('ruleStatus').textContent=(rule?(rule.hit?'Triggered':'Active')+' · YES '+(rule.above?'≥ ':'≤ ')+rule.target+'¢. ':'')+
    'One alert per contract. The next matching YES trade goes to your bell. Removing the alert clears its notice.'
}
async function submitCommunity(data,reportButton){
  const id=selected,comment=data.action==='comment'
  const status=$(comment||reportButton?'commentStatus':'alertFeedback')
  const buttons=reportButton?[reportButton]:comment?[$('postComment')]:[$('saveAlert'),$('clearAlert')]
  if(buttons[0].disabled)return
  buttons.forEach(b=>b.disabled=true)
  status.textContent='Saving…'
  try{
    const res=await fetch('/api/community',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({trader:state.trader,market:id,...data}),signal:AbortSignal.timeout(10000)})
    if(res.status===401)return location.replace('/')
    if(id!==discussionMarket)return
    if(!res.ok){
      const detail=[403,429].includes(res.status)?await res.json().catch(()=>null):null
      if(id!==discussionMarket)return
      status.textContent=detail?.error||(res.status===409?'Comment or market unavailable.':'Could not save. Check your input and retry.')
      return
    }
    if(reportButton){
      reportButton.textContent='Reported'
      status.textContent='Report received for private review.'
    }else if(comment){
      if($('commentText').value===data.message)$('commentText').value=''
      status.textContent='Posted'
      await loadDiscussion()
    }else{
      status.textContent=data.action==='clear'?'Alert removed':'Alert saved'
      sync()
    }
  }catch{if(id===discussionMarket)status.textContent='Could not confirm. Check before retrying.'}
  finally{buttons.forEach(b=>b.disabled=false)}
}
$('commentForm').onsubmit=e=>{
  e.preventDefault()
  if($('commentText').value.trim())submitCommunity({action:'comment',message:$('commentText').value})
}
$('alertForm').onsubmit=e=>{
  e.preventDefault()
  submitCommunity({action:'alert',above:$('direction').value==='up',target:Number($('threshold').value)})
}
$('clearAlert').onclick=()=>submitCommunity({action:'clear'})
function render(reset=false){
  const m=market()
  $('balance').textContent=money(state.cash)
  $('desk').hidden=tab||browsing
  $('home').hidden=tab||!browsing
  $('back').hidden=browsing
  $('back').textContent='\u2039 '+(!browsing&&!tab&&fromPortfolio?'Portfolio':!browsing&&!tab&&assetFilter?assetName[assetFilter]+' markets':'All markets')
  $('account').hidden=!tab
  $('portfolio').classList.toggle('active',tab===true)
  $('reputation').classList.toggle('active',tab==='reputation')
  $('markets').classList.toggle('active',!tab)
  $('categories').hidden=!browsing
  if(tab){$('detail').replaceChildren();return tab==='reputation'?reputationPage():dashboard()}
  $('account').replaceChildren()
  if(browsing)return directory()
  if(!m)return
  $('detail').innerHTML='<small>'+(m.asset?coinLogo(m):'')+m.category+' &nbsp; / &nbsp; '+(statusOf(m))+'</small><h2>'+safe(m.title)+'</h2><div class="stat">'+chance(m)+' <small>YES</small></div>'+
    (!locked(m)?'<div class="snapshot"><b data-spot="'+m.asset+'" data-strike="'+m.strike+'"></b><span>Closes in <b data-clock="'+m.closesAt+'"></b></span></div>':'')+
    (m.asset?'<p>Coinbase '+m.asset+'-USD &middot; YES if the last trade in the minute ending at the stated UTC time is strictly above the strike. A tie pays NO.</p>'+
      (closed(m)?line('Settlement price','$'+m.close)+evidence(m,'View Coinbase candle'):
        m.pending?'<p>Trading stopped. Reserved funds and shares released. Waiting for the exact closing candle.</p>':''):'')+
    graph(m.trades)+line(historyPoints(m).length+' fills · YES price',m.volume.toLocaleString()+' shares traded overall')+
    (m.canResolve&&!closed(m)?'<button id="resolve">Resolve market</button>':'')
  $('detail').insertAdjacentHTML('afterbegin','<button id="watch">'+(watched().has(m.m)?'★ Watching':'☆ Watch')+'</button>')
  drawPrices()
  bindGraph()
  $('book').innerHTML=orderDepth(m)
  renderCommunity(m)
  $('holdings').innerHTML='<h3>Your position</h3>'+line('YES',holding(m,true))+line('NO',holding(m,false))+'<hr><h3>Open orders</h3>'+(state.mine.filter(o=>o.m===selected).map(cancel).join('')||'<small>No open orders</small>')
  ticket(reset)
}
async function sync(payload){
  const revision=prefRevision
  if(busy||(!payload&&poll))return
  if(payload&&!online)return notify('Reconnect to submit changes.')
  const controller=new AbortController()
  if(payload){
    poll?.abort()
    busy=true
    $('receipt').hidden=false
    $('receipt').className='pending'
    $('receipt').textContent=payload.op==='cancel'?'Cancelling order…':payload.op==='order'?'Submitting order…':'Saving market…'
    ticket(false)
  }else poll=controller
  const timeout=setTimeout(()=>controller.abort('timeout'),payload?15000:4500)
  try{
    const response=await fetch('/api',{signal:controller.signal,...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,trader:state.trader,version:state.version,request:crypto.randomUUID()})}:{})})
    if(response.status===401&&location.pathname==='/trade'){location.replace('/');return}
    const data=await response.json()
    if(state?.shared&&data.shared&&state.trader!==data.trader){location.reload();return}
    if(controller.signal.aborted)return
    if(data.error&&response.status<500){
      $('receipt').hidden=false
      $('receipt').className='error'
      $('receipt').textContent=(payload?.op==='order'?'Order not placed. ':payload?.op==='cancel'?'Cancellation failed. ':'')+data.error
      notify(data.error)
      return
    }
    if(!response.ok||!data.markets)throw Error('Exchange unavailable')
    if(!data.shared&&data.markets.length&&!data.markets[0].asset){
      online=false
      $('connection').textContent='Previous demo. Open Start BoilerMarket.cmd to launch the crypto exchange.'
      return
    }
    feed=data.quotes||{}
    $('settlement').textContent=data.settlementStatus||'Reopen Start BoilerMarket.cmd for live quotes'
    drawPrices()
    const recovered=!online
    online=true
    $('connection').className=''
    $('connection').textContent=data.shared?'● Connected · Shared exchange · Trader '+data.trader:'● Connected · Local exchange'
    const initial=!state
    if(data.shared){
      if(!data.prefs||revision!==prefRevision)data.prefs=state?.prefs
      data.alerts??=state?.alerts
      data.rules??=state?.rules
      data.profiles??=state?.profiles
      $('connection').textContent='● Connected · Shared exchange · '+displayName(data.profiles?.[data.trader],data.trader)
    }
    if(!initial&&!recovered&&!payload&&state.version===data.version&&JSON.stringify(state.rules)===JSON.stringify(data.rules)&&JSON.stringify(state.periods)===JSON.stringify(data.periods)&&JSON.stringify(state.profiles)===JSON.stringify(data.profiles)&&JSON.stringify(state.prefs)===JSON.stringify(data.prefs)&&JSON.stringify(state.alerts)===JSON.stringify(data.alerts)&&state.scoringUnavailable===data.scoringUnavailable&&data.markets.every((m,i)=>m.pending===state.markets[i]?.pending))return
    state=data
    $('list').setAttribute('aria-busy','false')
    refreshReview()
    renderInbox()
    showIdentity()
    if(payload?.op==='create'){selected=data.markets.length;assetFilter=market().asset;category='All';fromPortfolio=false;tab=false;browsing=false;buy=yes=true;$('search').value=''}
    render(initial||payload?.op==='create')
    welcomeTrader()
    if(data.message){
      $('receipt').hidden=false
      $('receipt').className=''
      const summary=payload.op==='order'?orderReceipt(payload,data):data.message
      $('receipt').textContent=summary+' · '+marketName(payload)
      notify(summary)
    }
  }catch{
    if(controller.signal.aborted&&controller.signal.reason!=='timeout')return
    online=false
    refreshReview()
    if(!state){
      $('list').setAttribute('aria-busy','false')
      $('list').innerHTML='<article class="emptyBook"><strong>Markets are temporarily unavailable</strong><p>We’ll reconnect automatically. You can also retry above.</p></article>'
    }
    $('settlement').textContent='Settlement status unavailable'
    $('connection').className='offline'
    $('connection').innerHTML=location.pathname==='/trade'?'Connection lost. Retrying automatically. <button id="retry">Retry</button>':'Disconnected. Retrying automatically. If the server stopped, reopen Start BoilerMarket.cmd. <button id="retry">Retry</button>'
    if(payload){
      $('receipt').hidden=false
      $('receipt').className='error'
      $('receipt').textContent='Submission unconfirmed. Check your portfolio after reconnecting before trying again.'
    }
  }finally{
    clearTimeout(timeout)
    if(payload)busy=false
    else if(poll===controller)poll=undefined
    if(state&&!tab&&!browsing)ticket(false)
    $('create').disabled=!online||busy
  }
}
function marketName(payload){return state.markets[(payload.m??selected)-1].title}
function orderReceipt(order,data){
  const fills=data.fills.filter(f=>f.order===data.version&&f.m===order.m)
  const filled=fills.reduce((sum,f)=>sum+f.q,0)
  const total=fills.reduce((sum,f)=>sum+f.q*f.price,0)
  const open=data.mine.find(o=>o.id===data.version)?.left||0
  const expired=order.q-filled-open
  const parts=[(order.buy?'Buy ':'Sell ')+label(order.yes)+' · '+filled+' of '+order.q+' filled']
  if(filled)parts.push((total/filled).toFixed(2)+'¢ avg',money(total)+(order.buy?' spent':' received'))
  if(open)parts.push(open+' open at '+order.p+'¢')
  if(expired>0)parts.push(expired+' expired')
  return parts.join(' · ')
}
$('search').oninput=()=>{if(state){assetFilter='';category='All';tab=false;browsing=true;render()}}
$('price').oninput=$('qty').oninput=()=>ticket(false)
let reviewed=null
function refreshReview(){
  if(!reviewed)return
  const m=state.markets[reviewed.order.m-1]
  const issue=!online?'Connection lost. Wait for the exchange to reconnect.':
    !m||locked(m)||Date.now()>=m.closesAt?'Trading has ended.':
    state.version!==reviewed.version?'The exchange updated. Go back and review the latest prices.':''
  $('reviewStatus').textContent=issue||'Prices can change before your order reaches the book.'
  $('sendOrder').disabled=!!issue||busy
}
$('editTicket').onclick=()=>$('orderReview').close()
$('orderReview').onclose=()=>{reviewed=null}
$('reviewForm').onsubmit=e=>{
  e.preventDefault()
  if(!reviewed||busy)return
  refreshReview()
  if($('sendOrder').disabled)return
  const {order}=reviewed
  reviewed=null
  $('orderReview').close()
  sync(order)
}
$('trade').onsubmit=e=>{
  e.preventDefault()
  if(!state||busy||tab||browsing)return
  const p=+$('price').value,q=+$('qty').value
  if($('submit').disabled||Date.now()>=market().closesAt)return
  const ioc=$('tif').value==='ioc'
  reviewed={version:state.version,order:{op:'order',m:selected,buy,yes,p,q,ioc}}
  const estimate=execution(market(),buy,yes,p,q)
  $('reviewTitle').textContent=(buy?'Buy ':'Sell ')+q+' '+label(yes)+' at '+p+'¢ limit'
  $('reviewMarket').textContent=market().title
  const conflict=crossesOwn(market(),p)
  $('reviewDetails').innerHTML=line('Duration',ioc?'Immediate or cancel':'Until cancelled or cutoff')+
    line(buy?'Maximum cost':'Minimum if fully sold',money(p*q))+
    (buy?line('Payout if all shares win',money(100*q)):'')+'<hr>'+
    (conflict?'<p class="loss">Your own order is in range. If reached, your resting order will be cancelled and matching will continue with other traders.</p>':line('Estimated fill now',estimate.filled+' of '+q)+
    (estimate.filled?line(buy?'Estimated spend now':'Estimated proceeds now',money(estimate.total)):'')+
    (estimate.filled<q?line(ioc?'Would expire':'Would stay open',q-estimate.filled):''))
  $('sendOrder').textContent=buy?'Confirm buy':'Confirm sell'
  refreshReview()
  $('orderReview').showModal()
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(b?.id==='retry')return sync()
  if(b?.dataset.report){
    if(b.textContent!=='Reported'&&confirm('Send this comment to the moderator for review?'))
      submitCommunity({action:'report',commentId:Number(b.dataset.report)},b)
    return
  }
  if(!b||!state)return
  const d=b.dataset
  if(b.classList.contains('notice'))$('inbox').close()
  if(b.id==='identity'||d.editProfile)return editProfile()
  if(d.board){boardFilter=d.board;reputationPage();return}
  if(d.leader!==undefined)return showTrader(Number(d.leader))
  if(b.id==='reputation'||d.reputation){
    tab='reputation';browsing=false
    $('receipt').hidden=true
    render();window.scrollTo(0,0)
    return
  }
  if(d.section!==undefined){section=+d.section;dashboard();return}
  if(d.chart){chartMode=d.chart;render();return}
  if(d.range){if(tab)accountRange=d.range;else historyRange=d.range;render();return}
  if(b.id==='watch'){
    const saved=watched()
    if(state.shared)return state.prefs?savePreference({market:selected,watching:!saved.has(selected)}):notify('Waiting for watchlist sync.')
    if(saved.has(selected))saved.delete(selected)
    else saved.add(selected)
    try{localStorage.setItem(watchKey(),JSON.stringify([...saved]));render()}
    catch{notify('Allow browser storage to save markets.')}
    return
  }
  if(d.market||d.asset||d.cat||d.account||['markets','portfolio','back','brand','overview'].includes(b.id)){
    if(d.market){
      fromPortfolio=tab
      selected=+d.market
      buy=yes=true
      historyRange='All'
      browsing=tab=false
    }else if(d.account||b.id==='portfolio'||(b.id==='back'&&!tab&&!browsing&&fromPortfolio)){
      tab=true;browsing=false
    }else{
      const returning=b.id==='back'&&!browsing&&!tab
      browsing=true;tab=false
      if(!returning){
        assetFilter=d.asset||(d.cat?assetFilter:'')
        category=d.cat||'All'
        if(!d.cat)$('search').value=''
      }
    }
    $('receipt').hidden=true
    render(true)
    window.scrollTo(0,0)
  }else if(['buy','sell','yes','no'].includes(b.id)){
    if(['buy','sell'].includes(b.id))buy=b.id==='buy'
    else yes=b.id==='yes'
    ticket(true)
  }else if(d.level){
    buy=(d.side==='asks')===yes
    $('price').value=yes?+d.level:100-d.level
    ticket(false)
  }else if(d.add||b.id==='max'){
    $('qty').value=Math.min(1000,d.add?+$('qty').value+Number(d.add):capacity())
    ticket(false)
  }else if(d.cancel){
    const o=state.mine.find(o=>o.id===+d.cancel)
    if(o)sync({op:'cancel',id:o.id,m:o.m})
  }else if(b.id==='dismiss') $('dialog').close()
  else if(['create','resolve'].includes(b.id)){
    action=b.id
    $('dialogTitle').textContent=action==='create'?'Create market':'Resolve market'
    const defaultTime=new Date(Math.ceil((Date.now()+3600000)/60000)*60000).toISOString().slice(0,16)
    $('fields').innerHTML=action==='create'?
      '<label>Asset<select id="asset"><option>BTC</option><option>ETH</option><option>SOL</option></select></label>'+
      '<label>Close above (USD)<input type="number" id="strike" min="1" max="10000000" step="1" required></label>'+
      '<label>Trading cutoff (UTC)<input id="cutoff" type="datetime-local" required value="'+defaultTime+'"></label>'+
      '<p>Coinbase one-minute close at cutoff. A tie pays NO. Missing data delays settlement.</p>':
      '<p>'+safe(market().title)+'</p><p>This closes all orders and pays $1 per winning share. This is permanent.</p><select id="result" required><option value="">Choose winner</option><option>YES</option><option>NO</option></select>'
    $('confirm').textContent=action==='create'?'Create':'Settle'
    if(action==='create'&&assetFilter)$('asset').value=assetFilter
    $('dialog').showModal()
  }
})
$('modal').onsubmit=e=>{
  e.preventDefault()
  if(busy)return
  $('dialog').close()
  sync(action==='create'?{op:action,asset:$('asset').value,strike:+$('strike').value,closesAt:Date.parse($('cutoff').value+'Z')}:{op:action,m:selected,yes:$('result').value==='YES'})
}



function expiry(m){
  return new Date(m.closesAt).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})
}
const signed=n=>(n<0?'-':'+')+money(Math.abs(n))
const depth=m=>[...m.bids,...m.asks].reduce((a,[,q])=>a+q,0)
const assetName={BTC:'Bitcoin',ETH:'Ethereum',SOL:'Solana'}
function refreshMetrics(){
  refreshReview()
  if(state&&!tab&&!browsing&&Date.now()>=market()?.closesAt)$('submit').disabled=true
  for(const el of document.querySelectorAll('[data-clock]')){
    const seconds=Math.max(0,Math.ceil((+el.dataset.clock-Date.now())/1000))
    const clock=[Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
    el.textContent=seconds?(seconds>=86400?Math.floor(seconds/86400)+'d ':'')+clock:'Closed'
  }
  for(const el of document.querySelectorAll('[data-spot]')){
    const q=feed[el.dataset.spot]
    const diff=q?.price-Number(el.dataset.strike)
    el.textContent=q&&Date.now()-q.time<16000?usd.format(q.price)+(el.dataset.strike?'  /  '+usd.format(Math.abs(diff))+(diff<0?' below':diff>0?' above':' at')+' target':''):'Price unavailable'
  }
}
function assetCard(asset,markets){
  const open=markets.filter(m=>m.asset===asset&&!locked(m)).sort((a,b)=>a.closesAt-b.closesAt)
  const volume=open.reduce((sum,m)=>sum+m.volume,0)
  return '<button class="feature" data-asset="'+asset+'" aria-label="View '+assetName[asset]+' markets">'+art({asset})+
    '<span class="body"><strong>'+assetName[asset]+'</strong><span class="spot" data-spot="'+asset+'"></span>'+
    '<span class="asset-stats">'+line('Open markets',open.length)+line('Volume',volume.toLocaleString()+' shares')+line('Book size',open.reduce((n,m)=>n+depth(m),0).toLocaleString()+' shares')+
    line('Next close',open.length?'<span data-clock="'+open[0].closesAt+'"></span>':'&mdash;')+'</span>'+
    '<span class="explore">View markets <span aria-hidden="true">&rarr;</span></span></span></button>'
}
function directory(){
  const saved=watched(),query=$('search').value.trim().toLowerCase()
  const filters=['All','Hourly','Daily','Weekly','Custom','Watchlist','Closed','Resolutions']
  const options=['Closing soon','Most traded','Deepest book','Newest']
  // Old local journals start with six synthetic demo books. Keep their
  // positions accessible from Portfolio without promoting them in discovery.
  const legacy=m=>!state.shared&&m.m<=6&&!m.series&&m.trades.length>=48&&m.trades[0].time===m.time
  const all=state.markets.filter(m=>m.asset&&!m.archived&&!legacy(m))
  const visible=all.filter(m=>(!assetFilter||assetFilter===m.asset)&&(category==='Resolutions'?closed(m):category==='Closed'?locked(m):category==='Watchlist'?saved.has(m.m):!locked(m)&&(category==='All'||(m.series||'Custom')===category))
    &&(m.title+' '+assetName[m.asset]).toLowerCase().includes(query))
  visible.sort([(a,b)=>a.closesAt-b.closesAt,(a,b)=>b.volume-a.volume,(a,b)=>depth(b)-depth(a),(a,b)=>b.time-a.time][sortIndex])
  const home=!assetFilter&&category==='All'&&!query
  const coins=Object.keys(assetName)
  $('categories').innerHTML='<button id="overview" class="'+(home?'active':'')+'">Overview</button>'+
    coins.map(asset=>'<button data-asset="'+asset+'" class="'+(assetFilter===asset?'active':'')+'">'+assetName[asset]+'</button>').join('')+
    '<button data-cat="Resolutions" class="'+(category==='Resolutions'?'active':'')+'">Resolutions</button>'+
    (!assetFilter?'<button data-cat="Watchlist" class="'+(category==='Watchlist'?'active':'')+'">Watchlist</button>':'')
  $('filters').hidden=home||category==='Resolutions'
  $('filters').innerHTML=home?'':filters.map(c=>'<button data-cat="'+c+'" aria-pressed="'+(category===c)+'">'+c+'</button>').join('')
  $('heading').textContent=home?'Crypto markets':assetFilter?assetName[assetFilter]+' markets':query?'Search results':category
  if(category==='Resolutions'){
    $('heading').textContent='Resolution history'
    $('list').innerHTML='<div class="contract columns"><span>Contract &amp; cutoff</span><span>Strike</span><span>Close</span><span>Result</span><span>Volume</span><span>Evidence</span></div>'+
      (visible.sort((a,b)=>b.closesAt-a.closesAt).map(m=>'<div class="contract settled"><span><button class="link" data-market="'+m.m+'">'+coinLogo(m)+assetName[m.asset]+' · '+(m.series||'Custom')+'</button><small>'+expiry(m)+'</small></span>'+
        '<span>'+usd.format(m.strike)+'</span><span>'+usd.format(m.close)+'</span><b class="'+(m.result?'gain':'loss')+'">'+label(m.result)+'</b><span>'+m.volume+'</span>'+evidence(m,'Candle ↗')+'</div>').join('')||
      '<article>No resolved markets match this view.</article>')
  }else if(home){
    $('list').innerHTML='<div class="cards">'+coins.map(asset=>assetCard(asset,all)).join('')+'</div>'
  }else{
    $('heading').insertAdjacentHTML('beforeend','<select id="sorting" aria-label="Sort contracts">'+options.map((o,i)=>'<option '+(i===sortIndex?'selected':'')+'>'+o+'</option>').join('')+'</select>')
    $('sorting').onchange=e=>{sortIndex=e.target.selectedIndex;directory()}
    $('list').innerHTML=coins.map(asset=>{
      const rows=visible.filter(m=>m.asset===asset)
      if(!rows.length)return ''
      return '<article class="group"><h3>'+coinLogo({asset})+assetName[asset]+' <small>'+asset+' / USD</small><span data-spot="'+asset+'"></span></h3>'+
        '<div class="contract columns"><span>Target &amp; expiry</span><span>Closes in</span><span>Volume</span><span>Book size</span><span>Last YES</span><span>Last NO</span></div>'+
        rows.map(m=>'<button class="contract" data-market="'+m.m+'"><span>Above '+usd.format(m.strike)+'<small>'+(m.series||'Custom')+' &middot; '+expiry(m)+'</small></span>'+
          (locked(m)?'<span>'+statusOf(m)+'</span>':'<span data-clock="'+m.closesAt+'"></span>')+
          '<span>'+m.volume.toLocaleString()+'</span><span>'+depth(m).toLocaleString()+'</span>'+
          [true,false].map(y=>'<b class="'+(y?'gain':'loss')+'">'+(m.trades.length?(y?m.trades.at(-1).p:100-m.trades.at(-1).p)+'&cent;':'&mdash;')+'</b>').join('')+'</button>').join('')+'</article>'
    }).join('')||'<article>No contracts match this view.</article>'
  }
  const t=portfolioTotals()
  $('rail').innerHTML='<button class="summary" data-account="1"><small>PLAY PORTFOLIO &nearr;</small><strong>'+money(t.total)+'</strong>'+signed(t.change)+' all time'+line('Buying power',money(state.cash))+line('Reserved',money(t.reserved))+'</button>'+
    '<article><h3>Market activity</h3>'+line('Open contracts',all.filter(m=>!locked(m)).length)+line('Your open orders',state.mine.length)+line('Watchlist',all.filter(m=>saved.has(m.m)).length)+
    '<hr><small>Volume counts traded shares. Book size counts open shares on both sides.</small>'+'</article>'
  const recent=all.flatMap(m=>m.trades.map(t=>({m,t}))).sort((a,b)=>b.t.time-a.t.time).slice(0,5)
  $('rail').insertAdjacentHTML('beforeend','<article><h3>Latest trades</h3>'+
    (recent.map(({m,t})=>'<button class="notice" data-market="'+m.m+'"><strong>'+safe(m.asset)+' · '+t.q+' shares at '+t.p+'¢ YES</strong><span>Above '+money(m.strike*100)+' · '+expiry(m)+'</span><small>'+new Date(t.time).toLocaleString()+' · '+m.participants+' traders</small></button>').join('')||
    '<small>Matched trades will appear here.</small>')+'</article>')
  refreshMetrics()
}
function evidence(m,title){
  try{
    const url=new URL(m.source)
    if(url.origin==='https://api.exchange.coinbase.com'&&url.pathname==='/products/'+m.asset+'-USD/candles')
      return '<a href="'+safe(url.href).replaceAll('"','&quot;')+'" target="_blank" rel="noopener noreferrer">'+title+'</a>'
  }catch{ /* Older contracts may not have a source. */ }
  return '<small>Unavailable</small>'
}
function execution(m,isBuy,isYes,limit,quantity){
  const levels=isBuy===isYes?m.asks:m.bids
  let filled=0,total=0
  for(const [raw,available] of levels){
    const price=isYes?Number(raw):100-Number(raw)
    if(isBuy?price>limit:price<limit)break
    const take=Math.min(quantity-filled,available)
    filled+=take
    total+=take*price
    if(filled===quantity)break
  }
  return {filled,total}
}
function orderDepth(m){
  if(locked(m))return '<h3>YES order book</h3><div class="emptyBook"><strong>Trading closed</strong><p>'+(m.pending?'Waiting for the Coinbase closing price.':'This market no longer accepts orders.')+'</p></div>'
  if(!m.asks.length&&!m.bids.length)return '<h3>YES order book</h3><div class="bookSides"><small>No sells</small><small>No buys</small></div>'
  const high=Math.max(1,...[...m.asks,...m.bids].map(x=>x[1]))
  const side=k=>m[k].map(([p,q])=>'<button data-level="'+p+'" data-side="'+k+'" class="depth '+k+'" style="--size:'+100*q/high+'%"><b>'+p+'&cent;</b><span>'+q+'</span><span>'+money(p*q)+'</span></button>')
  const asks=side('asks').reverse(),bids=side('bids')
  return '<h3>YES order book</h3><div class="depth columns"><span>Price</span><span>Shares</span><span>Total</span></div>'+
    (asks.join('')||'<p class="quietSide">No offers to sell YES</p>')+line('Spread',asks.length&&bids.length?(m.asks[0][0]-m.bids[0][0])+'&cent;':'&mdash;')+(bids.join('')||'<p class="quietSide">No bids to buy YES</p>')+
    '<details class="bookHelp"><summary>How does this book work?</summary><p>Bids are offers to buy YES. Asks are offers to sell YES. The spread is the gap between the highest bid and lowest ask.</p></details>'
}
function crossesOwn(m,p){
  return state.mine.some(o=>{
    if(o.m!==m.m||(yes===buy)===(o.yes===o.buy))return false
    const limit=o.yes===yes?o.p:100-o.p
    return buy?limit<=p:limit>=p
  })
}
function reviewTicket(m,q,p){
  const valid=Number.isInteger(q)&&q>0&&q<=1000&&Number.isInteger(p)&&p>0&&p<100
  const enough=q<=capacity()
  const estimate=execution(m,buy,yes,p,q)
  const ownCross=crossesOwn(m,p)
  const ioc=$('tif').value==='ioc'
  const issue=$('price').value===''?'Choose the most you will pay to buy or the least you will accept to sell.':!valid?'Enter a limit from 1 to 99 cents and 1 to 1,000 whole shares.':!enough?(buy?'Insufficient buying power.':'Not enough available shares.'):''
  $('estimate').innerHTML=issue?'<p class="'+($('price').value===''?'hint':'loss')+'">'+issue+'</p>':
    (buy?line('Maximum cost',money(q*p))+line('Winning payout',money(q*100))+line('Profit if correct',signed(q*(100-p)))+line('Maximum loss',money(q*p))+line('Return if correct',((100-p)*100/p).toFixed(1)+'%'):line('Minimum proceeds',money(q*p))+line('Available shares',capacity()))+
    '<hr>'+(ownCross?'<p>Your resting order will be cancelled if matching reaches it. Self-trades are blocked.</p>':
      line('Fillable now',estimate.filled+' of '+q)+
      (estimate.filled?line('Est. average price',(estimate.total/estimate.filled).toFixed(2)+'&cent;')+line(buy?'Est. cost now':'Est. proceeds now',money(estimate.total)):'<p>No matching shares at your limit.</p>')+
      (estimate.filled<q?line(ioc?'Would expire':'Would rest on book',q-estimate.filled):''))+
    '<small>Based on the current book. Prices can change. Payout estimates assume a full fill at your limit. '+(ioc?'Unfilled shares expire.':'Unfilled shares rest until cancelled or trading ends.')+'</small>'
  $('submit').disabled=!!issue||!online||busy||locked(m)||Date.now()>=m.closesAt
  $('submit').textContent=busy?'Submitting...':'Review '+(buy?'buy ':'sell ')+label(yes)
}


let chartMode='Probability'
function barsFor(points,step){
  const bars=[]
  for(const {time,p,q} of points){
    const start=Math.floor(time/step)*step
    if(bars.at(-1)?.time!==start)bars.push({time:start,open:p,high:p,low:p,p,volume:0})
    const b=bars.at(-1)
    b.high=Math.max(b.high,p)
    b.low=Math.min(b.low,p)
    b.p=p
    b.volume+=q
  }
  return bars
}
function graph(data,account=false){
  const range=account?accountRange:historyRange
  const now=account?Date.now():Math.min(Date.now(),market()?.closesAt||Infinity),span={'1H':36e5,'6H':216e5,'1D':864e5,'1W':6048e5,'1M':2592e6}[range]
  const begin=span?now-span:data[0]?.time
  const points=data.filter(t=>t.time>=begin)
  if(account&&span){
    const previous=data.findLast(t=>t.time<begin)
    if(previous)points.unshift({time:begin,p:previous.p})
  }
  const modes=account?'':'<div class="ranges">'+['Probability','Candles'].map(k=>'<button data-chart="'+k+'" aria-pressed="'+(chartMode===k)+'">'+k+'</button>').join('')+'</div>'
  const tabs=modes+'<div class="ranges">'+(account?['1D','1W','1M','All']:['1H','6H','1D','1W','All']).map(r=>'<button data-range="'+r+'" aria-pressed="'+(r===range)+'">'+r+'</button>').join('')+'</div><output id="readout"></output>'
  if(!points.length)return tabs+'<div class="blank">'+(account?'Your value history starts with your first fill.':data.length?'No trades in this period.':'No trades yet. Be the first to trade.')+'</div>'
  const min=account?points.reduce((v,t)=>Math.min(v,t.p),Infinity)-1:0
  const max=account?points.reduce((v,t)=>Math.max(v,t.p),-Infinity)+1:100
  const x=t=>10+580*(t.time-begin)/Math.max(1,now-begin),y=p=>185-165*(p-min)/(max-min)
  if(!account&&chartMode==='Candles'){
    const step=[1,5,15,30,60,240,720,1440,10080].map(n=>n*60000).find(n=>now-begin<=60*n)||604800000
    const bars=barsFor(points,step)
    const start=span?Math.floor(begin/step)*step:bars[0].time
    const width=580/(Math.floor((now-start)/step)+1)
    const center=b=>10+width*((b.time-start)/step+.5)
    const format=b=>'O '+b.open+'¢   H '+b.high+'¢   L '+b.low+'¢   C '+b.p+'¢ · '+b.volume+' shares'
    graphHover={points:bars,format,x:center,y,candles:true}
    return tabs+'<small>YES · '+step/60000+' min candles · Empty intervals have no trades</small>'+
      '<svg id="curve" viewBox="0 0 680 220" role="img" aria-label="YES trade candles">'+
      [0,25,50,75,100].map(v=>'<path d="M10 '+y(v)+'H590" stroke="#34383e"/><text x="600" y="'+(y(v)+4)+'">'+v+'¢</text>').join('')+
      bars.map(b=>{
        const cx=center(b),w=Math.min(14,width*.72),color=b.p<b.open?'#ff667f':b.p>b.open?'#24d29f':'#d9dfeb'
        return '<g fill="'+color+'"><title>'+format(b)+'</title><path stroke="'+color+'" stroke-width="1.6" d="M'+cx+' '+y(b.low)+'V'+y(b.high)+'"/><rect x="'+(cx-w/2)+'" y="'+(Math.min(y(b.open),y(b.p))-1)+'" width="'+w+'" height="'+Math.max(2,Math.abs(y(b.p)-y(b.open)))+'"/></g>'
      }).join('')+'<circle id="marker" cx="-10" cy="-10" r="4" fill="white"/><text x="10" y="210">'+new Date(start).toLocaleString()+'</text><text x="590" y="210" text-anchor="end">'+new Date(now).toLocaleString()+'</text></svg>'
  }
  const path=points.map((t,i)=>(i?'L':'M')+x(t)+' '+y(t.p)).join(' ')+(account?'H590':'')
  const end=points.at(-1),format=p=>account?money(p):p+'%'
  graphHover={points,format,x,y}
  return tabs+'<svg id="curve" viewBox="0 0 680 215" role="img" aria-label="'+(account?'Portfolio value':'YES probability')+'">'+
    [min,(min+max)/2,max].map(v=>'<path d="M10 '+y(v)+'H590" stroke="#373b42" stroke-dasharray="5 5"/><text x="598" y="'+(y(v)+4)+'">'+format(v)+'</text>').join('')+
    '<path d="'+path+'V185H'+x(points[0])+'Z" fill="#24d29f" fill-opacity=".08"/><path d="'+path+'" stroke="#24d29f" fill="none" stroke-width="2.6"/><circle id="marker" cx="'+(account?590:x(end))+'" cy="'+y(end.p)+'" r="5" fill="#24d29f"/><text x="10" y="208">'+new Date(begin).toLocaleString()+'</text><text x="590" y="208" text-anchor="end">'+(account||now>=Date.now()-1000?'Now':'Cutoff')+'</text></svg>'
}
function bindGraph(){
  const svg=$('curve')
  if(!svg)return
  const {points,x,format}=graphHover
  const marker=$('marker'),start=marker.getAttribute('cx'),top=marker.getAttribute('cy')
  svg.onpointermove=e=>{
    const cursor=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()).x
    const t=graphHover.candles?points.reduce((a,b)=>Math.abs(x(a)-cursor)<Math.abs(x(b)-cursor)?a:b):points.findLast(t=>x(t)<=cursor)||points[0]
    $('readout').textContent=format(graphHover.candles?t:t.p)+' / '+new Date(t.time).toLocaleString()
    marker.setAttribute('cx',x(t));marker.setAttribute('cy',graphHover.y(t.p))
  }
  svg.onpointerleave=()=>{marker.setAttribute('cx',start);marker.setAttribute('cy',top);$('readout').textContent=''}
}
function resolvedCard(r,link){
  if(!r?.count)return '<article class="outcomes"><h3>Resolved markets</h3><p>Your results will appear after a market you traded settles.</p></article>'
  const percent=(100*r.wins/r.count).toFixed(1)
  const segment=(kind,count)=>'<i class="'+kind+'" style="flex:'+count+'"></i>'
  const extreme=(title,item)=>item?'<div class="outcomeMarket">'+line(title,signed(item.pnl))+link(item.m)+'</div>':''
  return '<article class="outcomes"><small>ALL TIME</small><h3>Resolved markets</h3>'+
    '<div class="outcomeSummary"><strong>'+percent+'% profitable</strong><b class="'+(r.net<0?'loss':'gain')+'">'+signed(r.net)+' net</b></div>'+
    '<div class="outcomeBar" aria-hidden="true">'+segment('won',r.wins)+segment('flat',r.flat)+segment('lost',r.losses)+'</div>'+
    '<div class="outcomeSummary"><span>'+r.wins+' won</span><span>'+r.flat+' even</span><span>'+r.losses+' lost</span></div>'+
    line('Average win',r.wins?signed(r.gains/r.wins):'&mdash;')+line('Average loss',r.losses?signed(r.lossAmount/r.losses):'&mdash;')+
    extreme('Best market',r.best)+extreme('Largest loss',r.worst)+
    '<small>Each resolved market counts once. Net profit includes both sides, sales and payouts.</small></article>'
}
function dashboard(){
  const t=portfolioTotals(),{lots,series,realized,assets,peak,drawdown}=state.history
  const link=i=>'<button class="link" data-market="'+i+'">'+safe(state.markets[i-1].title)+'</button>'
  const stamp=o=>'<small>'+new Date(o.time).toLocaleString()+'</small>'
  const transactions=[...state.fills.map(f=>({...f,type:f.buy?'Buy':'Sell',flow:f.q*f.price*(f.buy?-1:1)})),
    ...state.payouts.map(p=>({...p,type:'Payout',flow:p.amount}))].sort((a,b)=>b.time-a.time)
  const groups=[
    ['Positions',lots.map(l=>'<div class="lot">'+link(l.m)+line(l.q+' '+label(l.yes)+' at '+(l.cost/l.q).toFixed(2)+'&cent; avg',money(l.q*l.mark)+' value')+line('Cost '+money(l.cost)+' / Mark '+l.mark+'&cent;',signed(l.q*l.mark-l.cost))+'</div>')],
    ['Orders',state.mine.map(o=>link(o.m)+cancel(o))],
    ['Fills',[...state.fills].reverse().map(o=>link(o.m)+line((o.buy?'Bought ':'Sold ')+o.q+' '+label(o.yes)+' @ '+o.price+'&cent;',money(o.q*o.price))+stamp(o))],
    ['Settlements',[...state.payouts].reverse().map(o=>link(o.m)+line(o.q+' '+label(o.yes),money(o.amount)+' paid')+stamp(o))]
  ]
  groups.push(['History',transactions])
  const historyView='<div class="historyFilters"><input type="search" id="historyQuery" aria-label="Filter transactions" placeholder="Coin, strike or side"><select id="historyType" aria-label="Transaction type"><option>All</option><option>Buy</option><option>Sell</option><option>Payout</option></select></div><div id="historyRows"></div>'
  const span={'1D':864e5,'1W':6048e5,'1M':2592e6}[accountRange]
  const baseline=span?(series.findLast(t=>t.time<=Date.now()-span)?.p??100000):100000
  const change=t.total-baseline
  const period=accountRange==='All'?'all time':'past '+accountRange.toLowerCase()
  $('account').innerHTML='<div>'+profileLink()+'<small>PLAY PORTFOLIO</small><h1>'+money(t.total)+'</h1><strong class="'+(change<0?'loss':'gain')+'">'+signed(change)+(baseline?' ('+(change*100/baseline).toFixed(2)+'%)':'')+' '+period+'</strong>'+
    graph(series,true)+'<div class="ranges">'+groups.map(([k,items],i)=>'<button data-section="'+i+'" aria-pressed="'+(i===section)+'">'+k+' ('+items.length+')</button>').join('')+'</div><article>'+(section===4?historyView:groups[section][1].join('<hr>')||'No '+groups[section][0].toLowerCase()+' yet.')+'</article></div>'+
    '<aside><article><h3>Buying power</h3>'+line('Available',money(state.cash))+line('Reserved',money(t.reserved))+line('Positions',money(t.value))+'<hr>'+line('Realized P&amp;L',signed(realized))+line('Unrealized P&amp;L',signed(t.change-realized))+'<small>Average cost basis. Open shares use the most recent trade, which can differ from the price available now.</small></article>'+
    resolvedCard(state.history.resolved,link)+
    '<article><h3>All-time performance</h3>'+line('Peak value',money(peak))+line('Max drawdown',(drawdown*100).toFixed(2)+'%')+
    Object.entries(assets).map(([asset,a])=>'<hr>'+line(coinLogo({asset})+asset,signed(a.pnl))+
      line('Return on purchases',(a.roi*100).toFixed(2)+'%')+line('Shares traded',a.volume)).join('')+
    '<small>Return divides total profit by all purchases for that coin, including reinvestments. Drawdown measures the largest drop from a previous peak.</small></article>'+
    '<article><h3>Allocation</h3>'+['BTC','ETH','SOL'].map(asset=>{
      const v=lots.filter(l=>state.markets[l.m-1].asset===asset).reduce((s,l)=>s+l.q*l.mark,0)
      return line(coinLogo({asset})+asset,money(v))+'<meter min="0" max="'+(t.total||1)+'" value="'+v+'"></meter>'
    }).join('')+line('Cash incl. reserves',money(state.cash+t.reserved))+'</article><button class="summary" data-reputation="1"><small>REPUTATION &nearr;</small>'+scoreSummary()+'</button></aside>'
  if(section===4){
    const query=$('historyQuery'),type=$('historyType')
    query.value=historyQuery
    type.value=historyType
    function filterRows(){
      historyQuery=query.value
      historyType=type.value
      const matches=transactions.filter(o=>(historyType==='All'||o.type===historyType)&&
        (state.markets[o.m-1].title+' '+label(o.yes)).toLowerCase().replaceAll(',','').includes(historyQuery.toLowerCase().trim().replaceAll(',','')))
      $('historyRows').innerHTML=matches.map(o=>link(o.m)+line(o.type+' · '+o.q+' '+label(o.yes)+(o.price?' at '+o.price+'¢':''),signed(o.flow))+stamp(o)).join('<hr>')||'<p>No matching transactions.</p>'
    }
    query.oninput=type.onchange=filterRows
    filterRows()
  }
  bindGraph()
}
let historyQuery='',historyType='All'

sync()
setInterval(()=>{if(!document.hidden)sync()},3000)

function scoreSummary(){
  if(state.scoringUnavailable)return '<span>Score unavailable. Retrying automatically.</span>'
  const r=state.reputation
  const minimum=state.minimumMarkets||15
  const count=r?.resolved_markets||0
  return '<strong>'+(r?r.score.toFixed(2):'&mdash;')+' <small>/ 100</small></strong>'+
    '<span>'+(state.rank?'Rank #'+state.rank+' &middot; '+count+' resolved markets':count+' / '+minimum+' resolved markets')+'</span>'+
    '<meter min="0" max="'+minimum+'" value="'+Math.min(count,minimum)+'" aria-label="Leaderboard progress"></meter>'
}

function reputationPage(){
  const r=state.reputation
  const minimum=state.minimumMarkets||15
  const percent=n=>(n*100).toFixed(1)+'%'
  const edge=n=>(n>0?'+':'')+n.toFixed(2)+'&cent;'
  const leaders=state.minimumMarkets?currentLeaders():[]
  const choices=['All',...Object.keys(state.boards||{})].map(k=>'<button data-board="'+k+'" aria-pressed="'+(boardFilter===k)+'">'+k+'</button>').join('')
  const winners=(state.winners||[]).map(w=>line(safe(w.period),safe(displayName(state.profiles?.[w.traderId],w.traderId))+' · '+w.score.toFixed(2))).join('')
  const components=[
    ['Performance',60,r?.performance_score,'Average gain or loss per share. Breaking even scores 50.'],
    ['Consistency',25,r?.consistency_score,'Percentage of closed shares sold or settled above cost.'],
    ['Experience',15,r?.confidence_score,'Closed share volume with diminishing returns.']
  ]
  const seasoned=Object.entries(r?.by_asset||{}).filter(([,v])=>v.resolved_markets>=5).sort((a,b)=>b[1].score-a[1].score)
  const insight=seasoned.length>=2?'<p>Highest asset score · '+safe(seasoned[0][0])+' at '+seasoned[0][1].score.toFixed(2)+' across '+seasoned[0][1].resolved_markets+' resolved markets. Only assets with at least five resolutions are compared.</p>':''
  const guide=state.scoringUnavailable?'Trading history is preserved while scoring is unavailable.':
    !state.minimumMarkets?'Reopen Start BoilerMarket.cmd to load the updated ranking rules.':
    !r?'Your first sale or settlement starts your score. Unfilled orders and open positions earn no points.':
    state.rank?'You qualify for the leaderboard.':state.shared?'Provisional · '+r.resolved_markets+'/'+minimum+' resolved markets · '+(r.opponents||0)+'/2 distinct counterparties needed.':'Your score is provisional until you reach '+minimum+' resolved markets.'
  const breakdown=components.map(([name,weight,points,help])=>
    '<div class="component">'+line(name+' &middot; '+weight+'%',points==null?'&mdash;':points.toFixed(1)+' / 100')+
    '<meter min="0" max="100" value="'+(points??0)+'" aria-label="'+name+'"></meter><small>'+help+'</small></div>').join('')
  const assets=Object.keys(assetName).map(asset=>{
    const a=r?.by_asset?.[asset]
    return '<div class="metric-row"><b>'+coinLogo({asset})+asset+'</b><span>'+(a?.resolved_markets??0)+'</span><span>'+(a?percent(a.win_rate):'&mdash;')+'</span><b>'+(a?a.score.toFixed(2):'&mdash;')+'</b></div>'
  }).join('')
  const recent=(r?.recent||[]).map(lot=>{
    const m=state.markets[lot.m-1]
    return '<div class="closure">'+line(safe(m.title),'<span class="'+(lot.edge<0?'loss':'gain')+'">'+edge(lot.edge)+'/share</span>')+
      '<small>'+new Date(lot.time).toLocaleString()+' &middot; '+(lot.reason==='SELL'?'Sold':'Settled')+' '+lot.quantity+' '+lot.side+'</small></div>'
  }).join('')
  const board=leaders.map((leader,i)=>'<div class="metric-row">'+
    (state.shared?'<button class="profileLink" data-leader="'+i+'">#'+(i+1)+' '+profileBadge(leader.traderId)+'</button>':
    '<b class="'+(leader.me?'gain':'')+'">#'+(i+1)+' '+(leader.me?'You':safe(leader.trader))+'</b>')+'<span>'+leader.resolved+'</span><span>'+percent(leader.winRate)+'</span><b>'+leader.score.toFixed(2)+'</b></div>').join('')
  const columns=title=>'<div class="metric-row columns"><span>'+title+'</span><span>Resolved</span><span>Win rate</span><span>Score</span></div>'
  $('account').innerHTML='<div class="rep">'+profileLink()+'<h1>Reputation</h1><article class="summary">'+
    '<small>TRADING SCORE</small>'+scoreSummary()+'<p>'+guide+'</p>'+
    line('Weighted win rate',r?percent(r.win_rate):'&mdash;')+line('Average edge per share',r?edge(r.avg_edge_ticks):'&mdash;')+'</article>'+
    '<article><h3>By asset</h3>'+columns('Asset')+assets+insight+'</article>'+
    '<article><h3>Recent sales and settlements</h3>'+(recent||'<small>No scored trades yet.</small>')+'</article>'+
    '<article><h3>'+(state.shared?'Shared':'Local')+' leaderboard</h3>'+
    '<div class="ranges">'+choices+'</div><small>'+safe(state.periods?.[boardFilter]||boardFilter)+' · UTC</small>'+
    (board?columns('Trader')+board:'<small>'+(state.scoringUnavailable||!state.minimumMarkets?'Rankings unavailable.':'No traders have qualified yet.')+'</small>')+
    '<p>Top 10 traders with fills in at least '+minimum+' distinct resolved markets.'+(state.shared?' At least two different counterparties must have traded with you in that category.':'')+' Each market counts once. Period competitions use settlement time in UTC and score only resolved contracts. Terms run Jan–May, Jun–Jul and Aug–Dec.</p></article>'+
    (winners?'<article><h3>Past champions</h3>'+winners+'</article>':'')+'</div>'+
    '<aside class="rep">'+(state.shared?'<article><h3>Trading record</h3>'+milestones(state.record)+'<details><summary>How to earn badges</summary><p>Founding Trader · First 100 traders with fills<br>First Call · One profitable resolved market<br>On a Roll · Five consecutive profitable markets<br>Specialist · 25 resolved markets in one coin<br>Distinguished Forecaster · Score above 80 with 30 resolved markets<br>Top Boilermaker · Win a monthly competition</p></details></article>'+scoreTrend():'')+'<article><h3>How you score</h3>'+breakdown+
    '<hr><p>Sales and settlements are weighted by shares and recency. A trade closed 30 days ago has half the weight of one closed today.</p>'+
    '<p>Scores measure trading results using average cost. No forecast or confidence input is needed.</p></article></aside>'
}
