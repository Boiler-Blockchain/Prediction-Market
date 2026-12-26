import {notFound} from 'next/navigation'
import {getSession,supabaseRequest} from '@/lib/auth/server'
import {isAdministrator} from '../admin-tools.mjs'
import Dashboard from './dashboard'

export const dynamic='force-dynamic'

export default async function AdminPage(){
  const session=await getSession()
  if(!session||!await isAdministrator(session,supabaseRequest))notFound()
  return <Dashboard/>
}
