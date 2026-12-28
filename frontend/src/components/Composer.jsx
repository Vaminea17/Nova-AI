import { useRef } from 'react'
import { Code, Paperclip, ImagePlus, Wand2, X, Mic, MicOff, Send, Volume2, Square, Trash2 } from 'lucide-react'

export default function Composer({ input, setInput, onSend, busy, speech, lastReply, onClear, canClear, attachment, setAttachment, onFile, onPicture, draw, setDraw, onStop, code, setCode }) {
  const icon = 'rounded-full p-3 hover:bg-white/10'
  const canSend = (input.trim() || (attachment && !draw)) && !busy
  const fileInput = useRef(null)
  const picInput = useRef(null)
  const pick = handler => e => { const f = e.target.files[0]; e.target.value = ''; if (f) { setDraw(false); handler(f) } }
  const send = () => canSend && onSend(input)
  return (
    <div className="w-full max-w-3xl mx-auto p-3">
      {speech.voiceOn && (
        <p role="status" className="mb-2 text-center text-sm text-rose-300 animate-pulse">
          {speech.listening ? 'Listening… speak now' : speech.speaking !== null ? 'Nova AI is speaking…' : busy ? 'Thinking…' : 'Voice chat on'}
          {' '}· click the microphone to end
        </p>
      )}
      <div className={`glass rounded-3xl p-2 shadow-2xl ${speech.voiceOn ? 'ring-2 ring-rose-400' : 'focus-within:ring-2 ring-violet-500'}`}>
        {attachment && (
          <div className="flex items-center gap-2 px-2 pb-1 text-sm">
            {attachment.image ? <img src={attachment.image} alt="Selected" className="size-16 rounded-xl object-cover" />
              : <span className="truncate">📄 {attachment.file.name}</span>}
            <button className={icon} onClick={() => setAttachment(null)} aria-label="Remove attachment"><X size={16} /></button>
          </div>
        )}
        <textarea rows={2} value={input} placeholder={draw ? 'Describe the picture you want…' : 'Message Nova AI…'} aria-label="Message"
          className="w-full resize-none bg-transparent p-2 outline-none"
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
          }} />
        <div className="flex items-center">
          <input ref={fileInput} type="file" hidden accept=".pdf,.docx,.txt,.md,.csv,.json,.py,.js,.jsx,.html,.css" onChange={pick(onFile)} />
          <input ref={picInput} type="file" hidden accept="image/*" onChange={pick(onPicture)} />
          <button className={icon} onClick={() => fileInput.current.click()} aria-label="Upload file" title="Upload file"><Paperclip size={20} /></button>
          <button className={icon} onClick={() => picInput.current.click()} aria-label="Upload picture" title="Upload picture"><ImagePlus size={20} /></button>
          <button className={`${icon} ${code ? 'bg-violet-500' : ''}`} aria-pressed={code} aria-label="Code assistant" title="Code assistant"
            onClick={() => { setDraw(false); setCode(!code) }}><Code size={20} /></button>
          <button className={`${icon} ${draw ? 'bg-violet-500' : ''}`} aria-pressed={draw} aria-label="Create picture" title="Create picture from text"
            onClick={() => { setAttachment(null); setDraw(!draw) }}><Wand2 size={20} /></button>
          <button className={`${icon} ${speech.voiceOn ? 'bg-rose-500 animate-pulse' : ''}`} onClick={speech.toggleMic} aria-label="Voice chat" title="Voice chat: talk and Nova AI talks back">
            {speech.voiceOn ? <MicOff size={20} /> : <Mic size={20} />}
          </button>
          <button className={icon} disabled={!lastReply} aria-label="Read latest reply" title="Read latest reply"
            onClick={() => speech.speaking !== null ? speech.stopSpeaking() : speech.speak(lastReply.id, lastReply.content)}>
            {speech.speaking !== null ? <Square size={20} /> : <Volume2 size={20} />}
          </button>
          <button className={icon} disabled={!canClear} onClick={onClear} aria-label="Clear chat" title="Clear chat"><Trash2 size={20} /></button>
          {busy ? <button className="grad ml-auto rounded-full p-3" onClick={onStop} aria-label="Stop" title="Stop"><Square size={20} /></button>
            : <button className="grad ml-auto rounded-full p-3" disabled={!canSend} onClick={send} aria-label="Send"><Send size={20} /></button>}
        </div>
      </div>
    </div>
  )
}
