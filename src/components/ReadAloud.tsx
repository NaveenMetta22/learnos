import { useEffect, useState } from 'react'

// Spoken text: no maths, source markers, markdown symbols or links.
function speakable(t: string): string {
  return t
    .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, ' ')
    .replace(/\[S\d+\]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const localVoices = (s: SpeechSynthesis) => s.getVoices().filter((v) => v.localService === true)

// Only on-device voices are used, so the lesson text never goes to a cloud voice service.
export default function ReadAloud({ text }: { text: string }) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  const [has, setHas] = useState(() => !!synth && localVoices(synth).length > 0)
  const [speaking, setSpeaking] = useState(false)

  useEffect(() => {
    if (!synth) return
    const upd = () => setHas(localVoices(synth).length > 0)
    upd()
    synth.addEventListener?.('voiceschanged', upd)
    return () => synth.removeEventListener?.('voiceschanged', upd)
  }, [synth])

  useEffect(() => {
    setSpeaking(false)
    return () => synth?.cancel()
  }, [synth, text])

  if (!synth || !has) return null

  const listen = () => {
    const u = new SpeechSynthesisUtterance(speakable(text))
    const local = localVoices(synth)
    const voice = local.find((v) => v.lang.toLowerCase().startsWith('en')) ?? local[0]
    if (voice) { u.voice = voice; u.lang = voice.lang }
    u.onend = u.onerror = () => setSpeaking(false)
    synth.cancel()
    synth.speak(u)
    setSpeaking(true)
  }
  const stop = () => { synth.cancel(); setSpeaking(false) }

  return speaking
    ? <button type="button" className="link small" onClick={stop}>Stop</button>
    : <button type="button" className="link small" onClick={listen}>Listen</button>
}
