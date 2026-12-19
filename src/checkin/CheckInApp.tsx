import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import '@/styles/admin.css'
import { CheckInPage } from '@/admin/CheckInPage'
import { isSupabaseConfigured } from '@/lib/supabase'
import { signIn, signOut } from '@/services/auth'
import { useCheckInSession } from './useCheckInSession'

function Login() {
  const navigate = useNavigate()
  const { session, allowed } = useCheckInSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (session && allowed) navigate('/checkin', { replace: true })
  }, [session, allowed, navigate])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError('')
    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      return
    }
    setBusy(true)
    try {
      await signIn(email.trim(), password)
      navigate('/checkin', { replace: true })
    } catch {
      setError('Sign-in failed. Check your email and password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin admin--center">
      <form className="a-card a-card--narrow" onSubmit={submit} noValidate>
        <h1>Check-in sign-in</h1>
        <p className="muted">For the people welcoming guests at the door.</p>
        <div className="a-field">
          <label htmlFor="c-email">Email</label>
          <input id="c-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="a-field">
          <label htmlFor="c-pass">Password</label>
          <input id="c-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && (
          <p className="a-alert a-alert--bad" role="alert">
            {error}
          </p>
        )}
        <button className="a-btn a-btn--primary" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}

/** Guards the check-in side: signed in AND (administrator OR check-in staff). */
function Layout() {
  const { loading, session, allowed } = useCheckInSession()

  if (loading) return <div className="admin admin--center">Loading…</div>
  if (!session) return <Navigate to="/checkin/login" replace />

  if (!allowed) {
    return (
      <div className="admin admin--center">
        <div className="a-card a-card--narrow">
          <h1>No check-in access</h1>
          <p>
            You are signed in as <strong>{session.user.email}</strong>, but this account has not been given check-in access. Ask the
            wedding administrator to add you.
          </p>
          <button className="a-btn" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="admin">
      <header className="a-top">
        <p className="a-brand">Wedding check-in</p>
        <span className="a-nav muted" style={{ color: 'rgba(247, 231, 206, 0.7)' }}>
          {session.user.email}
        </span>
        <button className="a-btn a-btn--ghost a-btn--sm" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <main className="a-main">
        <Outlet />
      </main>
    </div>
  )
}

export default function CheckInApp() {
  if (!isSupabaseConfigured) {
    return (
      <div className="admin admin--center">
        <div className="a-card a-card--narrow">
          <h1>Supabase is not configured</h1>
          <p>Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment, then rebuild. See the README.</p>
        </div>
      </div>
    )
  }
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<Layout />}>
        <Route index element={<CheckInPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/checkin" replace />} />
    </Routes>
  )
}
