import { useEffect, useRef, useState } from 'react'
import { apiFetch } from './api'

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition

// Voice chat like ChatGPT: listen -> send -> AI answers out loud -> listen again.
// Click the mic once to start the conversation, click it again to end it.
export default function useSpeech(lang, onText, onError, onFinal) {
  const [voiceOn, setVoiceOn] = useState(false) // voice conversation active
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(null) // id of the message being read
  const rec = useRef(null)
  const audio = useRef(null)
  const audioUrl = useRef(null)
  const voice = useRef(false)
  const token = useRef(0) // invalidates old playback callbacks
  const timer = useRef(null)
  const latest = useRef({})
  latest.current = { lang, onText, onError, onFinal }

  function stopSpeaking() {
    token.current++
    window.speechSynthesis?.cancel()
    audio.current?.pause()
    audio.current = null
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current)
    audioUrl.current = null
    setSpeaking(null)
  }

  // abort() can still deliver late results, so detach the handlers first
  function stopMic() {
    clearTimeout(timer.current)
    const r = rec.current
    rec.current = null
    if (r) { r.onresult = r.onend = r.onerror = null; r.abort() }
    setListening(false)
  }

  function stopVoice() {
    voice.current = false
    setVoiceOn(false)
    stopMic()
    stopSpeaking()
  }

  function listen() {
    clearTimeout(timer.current)
    if (!voice.current || rec.current) return
    const r = new Recognition()
    let heard = ''
    let fatal = false
    r.lang = latest.current.lang
    r.interimResults = true
    r.onresult = e => {
      heard = [...e.results].map(x => x[0].transcript).join('')
      latest.current.onText(heard)
    }
    r.onerror = e => {
      if (e.error === 'aborted' || e.error === 'no-speech') return
      fatal = true
      stopVoice()
      latest.current.onError(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Microphone blocked. Click the icon beside the address bar, allow the microphone, then try again.'
        : `Voice input failed (${e.error}). Please try again.`)
    }
    r.onend = () => {
      if (rec.current === r) rec.current = null
      setListening(false)
      if (!voice.current || fatal) return
      const text = heard.trim()
      if (text) latest.current.onFinal(text) // send to the AI
      else timer.current = setTimeout(listen, 300) // heard nothing: keep listening
    }
    rec.current = r
    try { r.start(); setListening(true) } catch { rec.current = null }
  }

  function toggleMic() {
    if (voice.current) return stopVoice()
    if (!Recognition) return latest.current.onError('Voice input is not supported here. Try Chrome or Edge.')
    stopSpeaking()
    voice.current = true
    setVoiceOn(true)
    listen()
  }

  // Fallback when the Flask /api/tts voice is not available
  function browserSpeak(text, done) {
    const synth = window.speechSynthesis
    if (!synth) { latest.current.onError('Voice output is not supported in this browser.'); return done() }
    const u = new SpeechSynthesisUtterance(text)
    u.lang = /[\u1780-\u17FF]/.test(text) ? 'km-KH' : 'en-US'
    const v = synth.getVoices().find(v => v.lang.startsWith(u.lang.slice(0, 2)))
    if (v) u.voice = v
    else if (u.lang === 'km-KH') {
      latest.current.onError('No Khmer voice found. Install edge-tts in the Flask backend (see /api/tts) to hear Khmer.')
      return done()
    }
    u.onend = u.onerror = done
    synth.speak(u)
  }

  async function speak(id, text) {
    if (speaking === id) return stopSpeaking()
    stopSpeaking()
    const mine = token.current
    setSpeaking(id)
    const done = () => {
      if (token.current !== mine) return
      setSpeaking(null)
      if (voice.current) listen()
    }

    // Start English speech immediately in the browser; Khmer uses Edge TTS.
    const isKhmer = /[\u1780-\u17FF]/.test(text)
    if (!isKhmer) {
      browserSpeak(text, done)
      return
    }

    try {
      const res = await apiFetch('/api/tts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      if (!res.ok) throw new Error('tts failed')
      const blob = await res.blob()
      if (token.current !== mine) return
      const url = URL.createObjectURL(blob)
      const el = new Audio(url)
      audio.current = el
      audioUrl.current = url
      el.onended = el.onerror = done
      await el.play()
    } catch {
      if (token.current === mine) browserSpeak(text, done)
    }
  }

  // Called by App when the AI answers: only talks if voice chat is on
  function speakReply(id, text) {
    if (voice.current) speak(id, text)
  }

  useEffect(() => () => stopVoice(), [])
  return { voiceOn, listening, speaking, toggleMic, speak, speakReply, stopSpeaking, stopMic, stopVoice }
}
