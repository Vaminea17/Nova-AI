import { useState } from 'react'
import Markdown from '../Markdown'
import { RefreshCw, Volume2, Square, Copy, Check } from 'lucide-react'

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // Fallback for pages without clipboard permission
    const t = document.createElement('textarea')
    t.value = text
    t.style.position = 'fixed'
    t.style.opacity = '0'
    document.body.appendChild(t)
    t.select()
    document.execCommand('copy')
    t.remove()
  }
}

export default function Message({ message, speaking, onSpeak, onRegenerate }) {
  const user = message.role === 'user'
  const [copied, setCopied] = useState(false)
  const action = 'flex items-center gap-1 text-xs text-slate-400 hover:text-cyan-300'

  async function copy() {
    await copyText(message.content)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className={`rise flex flex-col ${user ? 'items-end' : 'items-start'}`}>
      <div className={`max-w-[85%] select-text rounded-3xl px-4 py-3 leading-relaxed break-words ${user ? 'whitespace-pre-wrap' : ''} ${user ? 'grad rounded-br-md' : 'glass rounded-bl-md'}`}>
        {message.file && <p className="mb-1 text-sm opacity-80">📄 {message.file.name}</p>}
        {message.image && <img src={message.image} alt={message.content} className="mb-2 max-h-80 rounded-2xl" />}
        {user ? message.content : <Markdown text={message.content} />}
      </div>
      <div className="mt-1 flex gap-3 px-2">
        {!user && (
          <button onClick={onSpeak} className={`${action} ${speaking ? 'text-cyan-300' : ''}`}>
            {speaking ? <><Square size={14} /> Stop</> : <><Volume2 size={14} /> Listen</>}
          </button>
        )}
        {!user && message.image && <a href={message.image} download="nova-image.jpg" className={action}>Download</a>}
        {onRegenerate && <button onClick={onRegenerate} className={action}><RefreshCw size={14} /> Regenerate</button>}
        <button onClick={copy} className={action} aria-label="Copy message">
          {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
        </button>
      </div>
    </div>
  )
}
