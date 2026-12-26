export function profileInput(data,userId){
  if(!data || data.trader!==userId)return {error:'Session changed. Reload the page.'}
  const {username,avatar,bio}=data
  if(typeof username!=='string'||!/^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(username))
    return {error:'Start with a letter and use 3–20 letters, numbers or underscores.'}
  if(/^(admin|support|boilermarket|system|trader_?\d+)$/i.test(username))
    return {error:'This username is reserved.'}
  if(!Number.isInteger(avatar)||avatar<0||avatar>7)return {error:'Choose an avatar.'}
  if(typeof bio!=='string'||bio.length>120)return {error:'Keep your bio under 121 characters.'}
  return {profile:{user_id:userId,username,avatar,bio:bio.trim()}}
}

export async function readProfiles(storage,userId,leaders){
  const ids=new Set([userId,...leaders.map(l=>l.traderId)])
  const rows=await storage('trader_profiles?select=user_id,username,avatar,bio&user_id=in.('+[...ids].join(',')+')',
    {signal:AbortSignal.timeout(1600)})
  return Object.fromEntries(rows.filter(r=>ids.has(r.user_id)).map(({user_id,username,avatar,bio})=>
    [user_id,{username,avatar,bio}]))
}
