import { useEffect, useRef, useState } from 'react'
import { Menu, Lightbulb, PenLine, HelpCircle, Code, Globe, GraduationCap, FileDown, Brain, X } from 'lucide-react'
import Sidebar from './components/Sidebar'
import Message from './components/Message'
import Composer from './components/Composer'
import useSpeech from './useSpeech'
import { apiFetch } from './api'

const SUGGESTIONS = [
  [Lightbulb, 'Explain a difficult topic'], [PenLine, 'Help me write something'],
  [HelpCircle, 'Answer a general question'], [Code, 'Help me learn programming'],
]
// Shrink pictures so uploads stay small.
async function shrink(src) {
  const img = new Image()
  img.src = src
  await img.decode()
  const scale = Math.min(1, 1024 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = img.width * scale
  c.height = img.height * scale
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}

const newChat = () => ({ id: crypto.randomUUID(), messages: [] })

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? initial() } catch { return initial() }
  })
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch {
      // Storage full: keep the text history, drop the pictures
      try { localStorage.setItem(key, JSON.stringify(value, (k, v) => (k === 'image' ? undefined : v))) } catch {}
    }
  }, [key, value])
  return [value, setValue]
}

export default function Chat({ user, saved, onLogout }) {
  const [chats, setChats] = useState(() => (saved?.length ? saved : [newChat()]))
  const saving = useRef(Promise.resolve())
  const abort = useRef(null)
  const [partial, setPartial] = useState('')
  const [name, setName] = useStored(`nova-name:${user}`, () => user)
  const [lang, setLang] = useStored('nova-lang', () => 'en-US')
  const [activeId, setActiveId] = useState(chats[0].id)
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(null)
  const [error, setError] = useState(null)
  const [menu, setMenu] = useState(false)
  const [attachment, setAttachment] = useState(null)
  const [draw, setDraw] = useState(false)
  const [code, setCode] = useState(false)
  const [webSearch, setWebSearch] = useState(false)
  const [studyMode, setStudyMode] = useState(false)
  const [models, setModels] = useState([])
  const [model, setModel] = useState('')
  const [memory, setMemory] = useState('')
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [memoryBusy, setMemoryBusy] = useState(false)
  const end = useRef(null)
  const sendRef = useRef(null)
  const speech = useSpeech(lang, setInput, text => setError({ text }), text => sendRef.current(text))
  const chat = chats.find(c => c.id === activeId) || chats[0]
  const last = chat.messages.at(-1)

  useEffect(() => {
    apiFetch('/api/models').then(r => r.ok ? r.json() : Promise.reject()).then(d => {
      setModels(d.models || [])
      setModel(d.current || d.models?.[0] || '')
    }).catch(() => {})
    apiFetch('/api/memory').then(r => r.ok ? r.json() : Promise.reject()).then(d => setMemory(d.memory || '')).catch(() => {})
  }, [])

  async function saveMemory() {
    setMemoryBusy(true)
    try {
      const res = await apiFetch('/api/memory', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memory }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save memory.')
      setMemory(data.memory || '')
      setMemoryOpen(false)
    } catch (e) { setError({ text: e.message }) }
    finally { setMemoryBusy(false) }
  }

  function exportPDF() {
    const printable = chat.messages.map(m => `${m.role === 'user' ? 'You' : 'Nova AI'}\n\n${m.content || ''}`).join('\n\n------------------------------\n\n')
    const w = window.open('', '_blank')
    if (!w) { setError({ text: 'Allow pop-ups to export this chat as PDF.' }); return }
    const safe = printable.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Nova AI Chat</title><style>body{font:14px/1.6 Arial,sans-serif;max-width:850px;margin:40px auto;padding:0 24px;color:#111}pre{white-space:pre-wrap;overflow-wrap:anywhere}h1{font-size:22px} @media print{body{margin:15mm}}</style></head><body><h1>Nova AI Conversation</h1><pre>${safe}</pre><script>window.onload=()=>window.print()<\/script></body></html>`)
    w.document.close()
  }

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [chat.messages.length, pending, error])

  // Save to the database, one request at a time so an older copy never wins
  useEffect(() => {
    saving.current = saving.current.then(async () => {
      const res = await apiFetch('/api/chats', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(chats) })
      if (!res.ok) throw new Error()
    }).catch(() => setError({ text: 'Could not save this chat to the server.' }))
  }, [chats])
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => { end.current?.scrollIntoView() }, [partial])

  const update = (id, messages) => setChats(all => all.map(c => (c.id === id ? { ...c, messages } : c)))

  async function onFile(f) {
    setError(null)
    try {
      const body = new FormData()
      body.append('file', f)
      const res = await apiFetch('/api/extract', { method: 'POST', body })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Upload failed (maximum 10 MB).')
      setAttachment({ file: { name: data.name, text: data.text } })
      if (data.truncated) setError({ text: 'This file is long: only the first part will be read.' })
    } catch (e) { setError({ text: e.message }) }
  }

  async function onPicture(f) {
    setError(null)
    const url = URL.createObjectURL(f)
    try { setAttachment({ image: await shrink(url) }) }
    catch { setError({ text: 'Cannot open this picture. Use JPG or PNG.' }) }
    finally { URL.revokeObjectURL(url) }
  }

  async function ask(id, messages) {
    if (pending) return
    setPending(id)
    setError(null)
    setPartial('')
    const control = new AbortController()
    abort.current = control
    let text = ''
    const finish = () => {
      const reply = { id: crypto.randomUUID(), role: 'assistant', content: text }
      update(id, [...messages, reply])
      return reply
    }
    try {
      const question = messages.at(-1)
      const newestImage = messages.findLast(m => m.role === 'user' && m.image)
      const res = await apiFetch(question.draw ? '/api/image' : '/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: control.signal,
        body: JSON.stringify(question.draw ? { prompt: question.content }
          : { messages: messages.slice(-20).map(m => (m === newestImage ? m : { ...m, image: undefined })), model, web_search: webSearch, study_mode: studyMode }),
      }).catch(e => { if (e.name === 'AbortError') throw e; throw new Error('Network error. សូមពិនិត្យថា Flask Backend កំពុងដំណើរការ។') })
      const streaming = res.ok && !question.draw
      const data = streaming ? {} : await res.json().catch(() => ({}))
      if (!res.ok || (question.draw && !data.image)) {
        const err = new Error(data.error || 'មិនអាចភ្ជាប់ទៅ Server បានទេ។')
        err.code = data.code || 'unknown_error'
        throw err
      }
      if (streaming) {
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          text += decoder.decode(value, { stream: true })
          text = text.replace(/<think>[\s\S]*?<\/think>/g, '')
          setPartial(text.replace(/<think>[\s\S]*/, ''))
        }
        if (!text.trim()) throw new Error('ចម្លើយពី AI ទទេ។ សូមសាកល្បងម្ដងទៀត។')
        const reply = finish()
        speech.speakReply(reply.id, reply.content) // voice chat: AI answers out loud
      } else {
        const image = await shrink(data.image)
        update(id, [...messages, { id: crypto.randomUUID(), role: 'assistant', content: 'Here is your picture.', image }])
      }
    } catch (e) {
      speech.stopVoice()
      if (e.name !== 'AbortError') setError({ text: e.message, code: e.code, chatId: id })
      else if (text.trim()) finish()
    } finally {
      setPending(null)
      setPartial('')
    }
  }

  function send(text) {
    const cleanText = text.trim()
    if (pending || (!cleanText && (draw || !attachment))) return
    speech.stopMic()
    const messages = [...chat.messages, { id: crypto.randomUUID(), role: 'user', draw, code, ...attachment,
      content: cleanText || (attachment.image ? 'Describe this picture.' : 'Summarize this file.') }]
    update(chat.id, messages)
    setInput('')
    setAttachment(null)
    setDraw(false)
    ask(chat.id, messages)
  }
  sendRef.current = send

  function open(id) {
    speech.stopVoice()
    setActiveId(id)
    setError(null)
    setAttachment(null)
    setMenu(false)
  }

  function startNew() {
    const empty = chats.find(c => !c.messages.length)
    if (empty) return open(empty.id)
    const c = newChat()
    setChats([c, ...chats])
    open(c.id)
  }

  const patch = (id, fields) => setChats(all => all.map(c => (c.id === id ? { ...c, ...fields } : c)))
  const pinChat = id => patch(id, { pinned: !chats.find(c => c.id === id)?.pinned })
  const renameChat = (id, title) => patch(id, { title })

  function deleteChat(id) {
    if (!window.confirm('Delete this chat? This cannot be undone.')) return
    if (id === chat.id) { speech.stopVoice(); setError(null) }
    const rest = chats.filter(c => c.id !== id)
    if (!rest.length) {
      const c = newChat()
      setChats([c])
      return setActiveId(c.id)
    }
    setChats(rest)
    if (id === activeId) setActiveId(rest[0].id)
  }

  // Pinned chats stay at the top
  const sortedChats = [...chats.filter(c => c.pinned), ...chats.filter(c => !c.pinned)]

  function clear() {
    if (!window.confirm('Delete this conversation? This cannot be undone.')) return
    speech.stopSpeaking()
    update(chat.id, [])
    setError(null)
  }

  const dailyQuota = error?.code === 'daily_quota_exhausted'
  const canRetry = error?.chatId === chat.id && last?.role === 'user' && !pending && !dailyQuota

  return (
    <div className="flex h-dvh overflow-hidden bg-[radial-gradient(ellipse_at_top,#1e1b4b,#080b1a_60%)]">
      <Sidebar onLogout={() => saving.current.then(onLogout)} open={menu} chats={sortedChats} activeId={chat.id} onSelect={open} onNew={startNew}
        onPin={pinChat} onRename={renameChat} onDelete={deleteChat}
        name={name} setName={setName} lang={lang} setLang={setLang} />
      {menu && <div className="fixed inset-0 z-10 bg-black/60 md:hidden" onClick={() => setMenu(false)} />}
      <main className="flex-1 flex flex-col min-w-0">
        <button className="md:hidden self-start m-3" onClick={() => setMenu(true)} aria-label="Open menu"><Menu /></button>
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2 text-sm">
          <label className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5" title="Choose Groq model">
            <span className="text-slate-400">Model</span>
            <select aria-label="AI model" className="max-w-44 bg-transparent outline-none" value={model} onChange={e => setModel(e.target.value)}>
              {(models.length ? models : [model || 'openai/gpt-oss-120b']).map(m => <option key={m} value={m} className="bg-slate-900">{m}</option>)}
            </select>
          </label>
          <button onClick={() => setWebSearch(v => !v)} aria-pressed={webSearch} className={`flex items-center gap-1 rounded-lg px-2 py-1.5 ${webSearch ? 'bg-cyan-500/20 text-cyan-200' : 'bg-white/5 text-slate-300'}`}><Globe size={15}/> Web Search</button>
          <button onClick={() => setStudyMode(v => !v)} aria-pressed={studyMode} className={`flex items-center gap-1 rounded-lg px-2 py-1.5 ${studyMode ? 'bg-violet-500/20 text-violet-200' : 'bg-white/5 text-slate-300'}`}><GraduationCap size={15}/> Study Mode</button>
          <button onClick={() => setMemoryOpen(true)} className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1.5 text-slate-300"><Brain size={15}/> Memory</button>
          <button onClick={exportPDF} disabled={!chat.messages.length} className="ml-auto flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1.5 text-slate-300 disabled:opacity-40"><FileDown size={15}/> Export PDF</button>
        </div>
        {memoryOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="glass w-full max-w-lg rounded-2xl p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">Nova AI Memory</h2><button onClick={() => setMemoryOpen(false)} aria-label="Close"><X size={20}/></button></div>
            <p className="mb-2 text-sm text-slate-400">Add details Nova should remember for your account. Avoid passwords or sensitive information. Leave empty to clear memory.</p>
            <textarea value={memory} onChange={e => setMemory(e.target.value)} maxLength={4000} rows={6} placeholder="Example: I prefer explanations in Khmer and step-by-step coding help." className="w-full rounded-xl border border-white/10 bg-slate-950/70 p-3 outline-none" />
            <div className="mt-3 flex justify-end gap-2"><button onClick={() => setMemoryOpen(false)} className="rounded-lg px-3 py-2 hover:bg-white/10">Cancel</button><button disabled={memoryBusy} onClick={saveMemory} className="grad rounded-lg px-4 py-2 disabled:opacity-50">{memoryBusy ? 'Saving…' : 'Save Memory'}</button></div>
          </div>
        </div>}
        <div className="flex-1 overflow-y-auto px-4">
          <div className="max-w-3xl mx-auto min-h-full flex flex-col gap-4 py-4">
            {!chat.messages.length && (
              <div className="m-auto text-center">
                <div className="orb grad size-20 mx-auto mb-6" />
                <h1 className="text-2xl md:text-3xl font-semibold">Hello! I’m Nova AI. How can I help you today?</h1>
                <p className="mt-3 text-slate-400">Ask me anything or use your voice to start a conversation.</p>
                <div className="mt-8 grid sm:grid-cols-2 gap-3 text-left">
                  {SUGGESTIONS.map(([Icon, label]) => (
                    <button key={label} disabled={!!pending} onClick={() => send(label)} className="glass rounded-2xl p-4 flex gap-3 hover:border-cyan-400 hover:-translate-y-0.5">
                      <Icon className="text-cyan-300 shrink-0" /> {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chat.messages.map(m => <Message key={m.id} message={m}
              onRegenerate={!pending && m === last && m.role === 'assistant' ? () => { const rest = chat.messages.slice(0, -1); update(chat.id, rest); ask(chat.id, rest) } : null} speaking={speech.speaking === m.id} onSpeak={() => speech.speak(m.id, m.content)} />)}
            {pending === chat.id && partial && <Message message={{ role: 'assistant', content: partial }} />}
            {pending === chat.id && !partial && (
              <div role="status" aria-label="Nova AI is typing" className="glass self-start rounded-3xl p-4 flex gap-1">
                {[0, 150, 300].map(d => <span key={d} className="size-2 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
              </div>
            )}
            {error && (
              <div role="alert" className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-sm">
                <p>{error.text}</p>
                {dailyQuota && <p className="mt-2 text-slate-300">សូមរង់ចាំរហូតដល់ Daily Quota Reset។ ការចុចសាកល្បងម្ដងទៀតឥឡូវនេះនឹងមិនជួយទេ។</p>}
                {canRetry && <button className="mt-2 underline disabled:opacity-50" disabled={!!pending} onClick={() => ask(chat.id, chat.messages)}>Try again</button>}
              </div>
            )}
            <div ref={end} />
          </div>
        </div>
        <Composer code={code} setCode={setCode} onStop={() => abort.current?.abort()} attachment={attachment} setAttachment={setAttachment} onFile={onFile} onPicture={onPicture}
          draw={draw} setDraw={setDraw} input={input} setInput={setInput} onSend={send} busy={!!pending} speech={speech}
          lastReply={chat.messages.findLast(m => m.role === 'assistant')} onClear={clear}
          canClear={chat.messages.length > 0 && pending !== chat.id} />
      </main>
    </div>
  )
}