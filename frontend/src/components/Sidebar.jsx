import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiFetch } from '../api'
import { Plus, Settings, Sparkles, MessageSquare, User, MoreHorizontal, Pin, PinOff, Pencil, Trash2, LogOut, Sun, Moon } from 'lucide-react'

function Usage() {
  const [data, setData] = useState({})
  useEffect(() => { apiFetch('/api/usage').then(r => r.json()).then(setData).catch(() => {}) }, [])
  return <p className="text-slate-400">Today: {Object.entries(data).map(([k, v]) => `${k} ${v[0]}/${v[1]}`).join(' · ')}</p>
}

function Theme() {
  const [light, setLight] = useState(() => document.documentElement.classList.contains('light'))
  function toggle() {
    document.documentElement.classList.toggle('light', !light)
    try { localStorage.setItem('nova-theme', light ? 'dark' : 'light') } catch {}
    setLight(!light)
  }
  return (
    <button onClick={toggle} className="flex gap-2 rounded-lg p-2 hover:bg-white/10">
      {light ? <Moon size={20} /> : <Sun size={20} />} {light ? 'Dark mode' : 'Light mode'}
    </button>
  )
}

function Item({ icon: Icon, label, k, onClick, danger }) {
  return (
    <button role="menuitem" onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] hover:bg-white/10 ${danger ? 'text-rose-400' : ''}`}>
      <Icon size={16} /> <span className="flex-1">{label}</span>
      <span className="text-xs text-slate-500 max-md:hidden">{k}</span>
    </button>
  )
}

export default function Sidebar({ open, chats, activeId, onSelect, onNew, onPin, onRename, onDelete, name, setName, lang, setLang, onLogout }) {
  const [settings, setSettings] = useState(false)
  const [menu, setMenu] = useState(null) // { id, top, left }
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const matches = c => [c.title, ...c.messages.map(m => m.content)].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  const skipBlur = useRef(false)
  const field = 'w-full mt-1 mb-2 rounded-lg bg-slate-900 border border-white/10 p-2'
  const title = c => c.title || c.messages[0].content
  const menuChat = menu && chats.find(c => c.id === menu.id)

  function openMenu(e, id) {
    const r = e.currentTarget.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 216))
    const top = r.bottom + 4 + 180 > window.innerHeight ? r.top - 184 : r.bottom + 4
    setMenu({ id, top, left })
  }

  function act(action) {
    const c = menuChat
    setMenu(null)
    if (!c) return
    if (action === 'pin') onPin(c.id)
    if (action === 'rename') { setDraft(title(c)); setEditing(c.id) }
    if (action === 'delete') onDelete(c.id)
  }

  function commit(id) {
    if (skipBlur.current) { skipBlur.current = false; return }
    setEditing(null)
    if (draft.trim()) onRename(id, draft.trim())
  }

  // Keyboard shortcuts while the menu is open: P = pin, R = rename, D = delete
  useEffect(() => {
    if (!menu) return
    const onKey = e => {
      if (e.key === 'Escape') return setMenu(null)
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const a = { p: 'pin', r: 'rename', d: 'delete' }[e.key.toLowerCase()]
      if (a) { e.preventDefault(); act(a) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu])

  return (
    <aside className={`glass fixed md:static z-20 inset-y-0 left-0 w-64 flex flex-col gap-3 p-4 transition-all max-md:bg-slate-950/95 ${open ? '' : 'max-md:-translate-x-full max-md:invisible'}`}>
      <div className="flex items-center gap-2 text-lg font-semibold">
        <span className="grad rounded-xl p-2"><Sparkles size={18} /></span> Nova AI
      </div>
      <button onClick={onNew} className="grad rounded-xl p-3 flex justify-center gap-2 font-semibold hover:brightness-110"><Plus size={20} /> New Chat</button>
      <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search chats…" aria-label="Search chats" className={field} />
      <nav className="flex-1 overflow-y-auto space-y-1">
        <p className="text-sm text-slate-400">Chat history</p>
        {chats.filter(c => c.messages.length && matches(c)).map(c => (
          <div key={c.id} className={`group flex items-center rounded-lg hover:bg-white/10 ${c.id === activeId || menu?.id === c.id ? 'bg-white/10' : ''}`}>
            {editing === c.id ? (
              <input autoFocus value={draft} aria-label="Rename chat" onFocus={e => e.target.select()}
                className="m-1 min-w-0 flex-1 rounded-md border border-violet-400 bg-slate-900 px-2 py-1 text-sm outline-none"
                onChange={e => setDraft(e.target.value)} onBlur={() => commit(c.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter') commit(c.id)
                  if (e.key === 'Escape') { skipBlur.current = true; setEditing(null) }
                }} />
            ) : (
              <>
                <button onClick={() => onSelect(c.id)} className="flex min-w-0 flex-1 items-center gap-2 p-2 text-left text-sm">
                  {c.pinned ? <Pin size={14} className="shrink-0 text-cyan-300" /> : <MessageSquare size={14} className="shrink-0" />}
                  <span className="truncate">{title(c)}</span>
                </button>
                <button aria-label="Chat options" aria-haspopup="menu" onClick={e => openMenu(e, c.id)}
                  className={`mr-1 rounded-md p-1 hover:bg-white/10 focus:opacity-100 group-hover:opacity-100 ${menu?.id === c.id ? 'opacity-100' : 'md:opacity-0'}`}>
                  <MoreHorizontal size={18} />
                </button>
              </>
            )}
          </div>
        ))}
      </nav>
      {settings && (
        <div className="glass rise rounded-xl p-3 text-sm">
          <label>Your name<input className={field} value={name} onChange={e => setName(e.target.value)} /></label>
          <label>Voice input language
            <select className={field} value={lang} onChange={e => setLang(e.target.value)}>
              <option value="en-US">English</option><option value="km-KH">ខ្មែរ (Khmer)</option>
            </select>
          </label>
          <Usage />
        </div>
      )}
      <Theme />
      <button onClick={() => setSettings(!settings)} aria-expanded={settings} className="flex gap-2 rounded-lg p-2 hover:bg-white/10"><Settings size={20} /> Settings</button>
      <button onClick={onLogout} className="flex gap-2 rounded-lg p-2 hover:bg-white/10"><LogOut size={20} /> Log out</button>
      <div className="flex items-center gap-2 border-t border-white/10 pt-3"><span className="grad rounded-full p-2"><User size={16} /></span><span className="truncate">{name || 'Guest'}</span></div>

      {/* Rendered in <body> so the scrolling sidebar can't clip it */}
      {menu && menuChat && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
          <div role="menu" style={{ top: menu.top, left: menu.left }}
            className="rise fixed z-50 w-52 rounded-2xl border border-white/10 bg-slate-900 p-2 shadow-2xl shadow-black/60">
            <Item icon={menuChat.pinned ? PinOff : Pin} label={menuChat.pinned ? 'Unpin' : 'Pin'} k="P" onClick={() => act('pin')} />
            <Item icon={Pencil} label="Rename" k="R" onClick={() => act('rename')} />
            <div className="my-1 border-t border-white/10" />
            <Item icon={Trash2} label="Delete" k="D" danger onClick={() => act('delete')} />
          </div>
        </>, document.body)}
    </aside>
  )
}
