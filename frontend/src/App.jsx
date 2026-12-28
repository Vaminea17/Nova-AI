import { useEffect, useState } from 'react'
import Chat from './Chat'
import { apiFetch } from './api'
import './theme.css'

try { document.documentElement.classList.toggle('light', localStorage.getItem('nova-theme') === 'light') } catch {}

export default function App() {
  const [user, setUser] = useState(undefined) // undefined = still checking
  const [saved, setSaved] = useState(null) // chats loaded from the database
  const [register, setRegister] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = 'w-full rounded-xl bg-slate-900 border border-white/10 p-3'

  async function call(path, body) {
    const res = await apiFetch(`/api/${path}`, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Cannot reach the server.')
    return data
  }

  // Load chats from the database; old browser history is uploaded the first time
  async function enter(name) {
    try {
      let { chats } = await call('chats')
      if (!chats) {
        try { chats = JSON.parse(localStorage.getItem(`nova-chats:${name}`) || localStorage.getItem('nova-chats')) } catch {}
        try { localStorage.removeItem('nova-chats') } catch {}
      }
      setSaved(chats)
      setUser(name)
    } catch (e) {
      setError(e.message)
      setUser(null)
    }
  }

  useEffect(() => { call('me').then(d => enter(d.username)).catch(() => setUser(null)) }, [])

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = await call(register ? 'register' : 'login', { username, password })
      setPassword('')
      await enter(data.username)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  async function logout() {
    try {
      await call('logout', {})
      setUser(null)
    } catch { window.alert('Could not log out. Check that the server is running.') }
  }

  if (user === undefined) return null
  if (user) return <Chat key={user} user={user} saved={saved} onLogout={logout} />
  return (
    <div className="flex h-dvh items-center justify-center bg-slate-950 p-4 text-slate-100">
      <form onSubmit={submit} className="glass w-full max-w-sm space-y-3 rounded-3xl p-6">
        <h1 className="text-2xl font-semibold">{register ? 'Create account' : 'Log in to Nova AI'}</h1>
        <input className={field} placeholder="Username" aria-label="Username" autoComplete="username" required
          value={username} onChange={e => setUsername(e.target.value)} />
        <input className={field} type="password" placeholder="Password" aria-label="Password" required
          minLength={register ? 8 : undefined} autoComplete={register ? 'new-password' : 'current-password'}
          value={password} onChange={e => setPassword(e.target.value)} />
        {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
        <button disabled={busy} className="grad w-full rounded-xl p-3 font-semibold disabled:opacity-50">
          {register ? 'Sign up' : 'Log in'}
        </button>
        <button type="button" className="w-full text-sm underline" onClick={() => { setRegister(!register); setError('') }}>
          {register ? 'I already have an account' : 'Create a new account'}
        </button>
      </form>
    </div>
  )
}
