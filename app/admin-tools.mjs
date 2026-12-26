export async function isAdministrator(session,storage){
  const id=session?.userId
  if(!Number.isSafeInteger(id)||id<1)return false
  const rows=await storage('bm_admins?select=user_id&user_id=eq.'+id+'&limit=1')
  return rows.length===1&&rows[0].user_id===id
}

export function decision(actor,body){
  if(!Number.isSafeInteger(actor)||actor<=0||body?.actor!==actor)return null
  const {choice,subject,revision}=body
  const note=typeof body.reason==='string'?body.reason.trim():''
  if(!Number.isSafeInteger(revision)||revision<0||note.length<3||note.length>200||/[\p{Cc}\p{Cf}]/u.test(note))return null
  if(['pause','resume'].includes(choice)){
    if(subject!==null)return null
  }else if(!['suspend','reinstate','hide','restore','dismiss'].includes(choice)||
    !Number.isSafeInteger(subject)||subject<=0||(['suspend','reinstate'].includes(choice)&&subject===actor))return null
  return {admin_id:actor,expected:revision,choice,subject,note}
}
