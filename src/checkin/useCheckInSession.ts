import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { getSession } from '@/services/auth'
import { hasCheckinAccess } from '@/services/checkin'

interface State {
  loading: boolean
  session: Session | null
  allowed: boolean
}

/** Signed in AND either an administrator or listed as check-in staff. */
export function useCheckInSession(): State {
  const [state, setState] = useState<State>({ loading: true, session: null, allowed: false })

  useEffect(() => {
    let alive = true
    const resolve = async (session: Session | null) => {
      const allowed = session ? await hasCheckinAccess() : false
      if (alive) setState({ loading: false, session, allowed })
    }
    void getSession().then(resolve)
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      // Defer: calling Supabase inside this callback can deadlock the auth lock.
      window.setTimeout(() => void resolve(session), 0)
    })
    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [])

  return state
}
