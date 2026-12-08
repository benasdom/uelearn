// Natural-sounding speech, using what the device already has.
//
// Browsers expose every installed voice but list them in no useful order, and
// the default is often the flattest one. This module:
//   • ranks voices so neural / "Natural" / "Enhanced" / Google network voices
//     win over robotic ones, and prefers the student's own language/accent;
//   • cleans text before it is spoken (markdown, symbols, abbreviations) so the
//     voice doesn't read "asterisk asterisk" or "e dot g dot";
//   • splits speech into sentence-sized pieces so prosody resets naturally at
//     sentence ends and long passages never hit a browser's utterance cut-off;
//   • remembers the student's voice / pitch choice.
//
// Truly studio-grade voices need a server-side TTS model. Everything that
// speaks goes through here, so adding one later is a one-file change.

import { useEffect, useMemo, useState } from 'react'

const PREF_KEY = 'uel:voicePrefs:v1'

export const speechSupported = () =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

// ─── Voice discovery ──────────────────────────────────────────────────────────

let voiceCache = []

/** Resolves with the device's voices — they load asynchronously in most browsers. */
export function getVoicesAsync(timeoutMs = 2000) {
  return new Promise((resolve) => {
    if (!speechSupported()) return resolve([])
    const synth = window.speechSynthesis
    const now = synth.getVoices()
    if (now.length) { voiceCache = now; return resolve(now) }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      synth.removeEventListener?.('voiceschanged', onChange)
      voiceCache = synth.getVoices()
      resolve(voiceCache)
    }
    const onChange = () => finish()
    synth.addEventListener?.('voiceschanged', onChange)
    setTimeout(finish, timeoutMs)
  })
}

const BAD = /espeak|compact|novelty|albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred\b|junior|ralph|kathy|grandma|grandpa|rocko|shelley|flo\b|eddy|reed\b|sandy/i
const GOOD_NAMES = /samantha|ava\b|allison|daniel|karen|moira|tessa|serena|oliver|aria|jenny|guy\b|sonia|ryan|libby|emma|brian|michelle|natasha|clara|neerja|prabhat|nova|evan|zoe|stephanie|nicky|rishi|arthur|martha|catherine|isha|google uk english|google us english/i

export function scoreVoice(v, lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US') {
  const name = `${v.name || ''}`
  const vl = (v.lang || '').replace('_', '-').toLowerCase()
  const want = lang.toLowerCase()
  let s = 0
  if (/natural|neural|online/i.test(name)) s += 60
  if (/premium|enhanced|siri|studio|wavenet/i.test(name)) s += 45
  if (/^google/i.test(name)) s += 38
  if (/microsoft/i.test(name)) s += 12
  if (GOOD_NAMES.test(name)) s += 22
  if (BAD.test(name)) s -= 80
  if (vl === want) s += 24
  else if (vl.split('-')[0] === want.split('-')[0]) s += 14
  else if (vl.startsWith('en')) s += 4
  if (v.default) s += 3
  return s
}

export function rankVoices(voices, lang) {
  return [...voices]
    .map((v) => ({ v, score: scoreVoice(v, lang) }))
    .sort((a, b) => b.score - a.score || (a.v.name || '').localeCompare(b.v.name || ''))
    .map((x) => x.v)
}

/** Voices the student is most likely to want: their language first, best first. */
export function usableVoices(voices, lang) {
  const primary = (lang || navigator.language || 'en').toLowerCase().split('-')[0]
  const ranked = rankVoices(voices, lang)
  const mine = ranked.filter((v) => (v.lang || '').toLowerCase().startsWith(primary))
  const en = primary === 'en' ? [] : ranked.filter((v) => (v.lang || '').toLowerCase().startsWith('en'))
  return [...mine, ...en].filter((v) => scoreVoice(v, lang) > -40)
}

export const isNaturalVoice = (v) => !!v && scoreVoice(v) >= 40

// Pairing for the podcast: one clearly feminine and one clearly masculine voice.
const FEMALE = /aria|jenny|sonia|samantha|karen|moira|tessa|serena|ava\b|allison|emma|libby|zira|hazel|susan|natasha|michelle|clara|neerja|female|zoe|stephanie|catherine|martha/i
const MALE = /guy\b|ryan|daniel|oliver|brian|alex\b|david|mark\b|george|thomas|arthur|james|prabhat|evan|rishi|male\b/i

export function pickPair(voices, lang) {
  const list = usableVoices(voices, lang)
  if (!list.length) return [null, null]
  const a = list.find((v) => FEMALE.test(v.name) && !MALE.test(v.name)) || list[0]
  const b = list.find((v) => MALE.test(v.name) && v.name !== a.name) || list.find((v) => v.name !== a.name) || list[0]
  return [a, b]
}

// ─── Preferences ──────────────────────────────────────────────────────────────

export function loadVoicePrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || 'null') || {}
    return {
      voiceURI: typeof p.voiceURI === 'string' ? p.voiceURI : '',
      pitch: Number.isFinite(p.pitch) ? Math.min(1.3, Math.max(0.8, p.pitch)) : 1,
    }
  } catch { return { voiceURI: '', pitch: 1 } }
}

export function saveVoicePrefs(patch) {
  const next = { ...loadVoicePrefs(), ...patch }
  try { localStorage.setItem(PREF_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  return next
}

/**
 * { voices, voice, setVoiceURI, pitch, setPitch, natural, loading }
 * `voice` is the student's pick, or the best one the device offers.
 */
export function useVoice() {
  const [all, setAll] = useState(voiceCache)
  const [loading, setLoading] = useState(!voiceCache.length && speechSupported())
  const [prefs, setPrefs] = useState(loadVoicePrefs)

  useEffect(() => {
    let live = true
    getVoicesAsync().then((v) => { if (live) { setAll(v); setLoading(false) } })
    return () => { live = false }
  }, [])

  const voices = useMemo(() => usableVoices(all), [all])
  const voice = useMemo(() => voices.find((v) => v.voiceURI === prefs.voiceURI) || voices[0] || null, [voices, prefs.voiceURI])

  return {
    voices, voice, loading,
    natural: isNaturalVoice(voice),
    pitch: prefs.pitch,
    setVoiceURI: (voiceURI) => setPrefs(saveVoicePrefs({ voiceURI })),
    setPitch: (pitch) => setPrefs(saveVoicePrefs({ pitch })),
  }
}

// ─── Text preparation ─────────────────────────────────────────────────────────

const ABBR = [
  [/\be\.g\.\s?/gi, 'for example, '],
  [/\bi\.e\.\s?/gi, 'that is, '],
  [/\betc\.(?=\s|$)/gi, 'et cetera'],
  [/\bvs\.?(?=\s)/gi, 'versus'],
  [/\bapprox\.(?=\s)/gi, 'approximately'],
  [/\bfig\.\s?(?=\d)/gi, 'figure '],
  [/\bno\.\s?(?=\d)/gi, 'number '],
]

/** Plain, speakable text: no markdown, no stray symbols, sensible pauses. */
export function prepareSpeech(raw) {
  let t = String(raw ?? '')
  t = t.replace(/```[\s\S]*?```/g, ' code example. ')
  t = t.replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
  t = t.replace(/\[([^\]]+)]\((?:[^)]*)\)/g, '$1')
  t = t.replace(/https?:\/\/\S+/g, ' link ')
  t = t.replace(/^\s{0,3}#{1,6}\s*/gm, '')
  t = t.replace(/^\s*[-*•]\s+/gm, '')
  t = t.replace(/(\*\*|__|\*|_|`|~~)/g, '')
  t = t.replace(/^\s*>\s?/gm, '')
  ABBR.forEach(([re, to]) => { t = t.replace(re, to) })
  t = t.replace(/\s*&\s*/g, ' and ').replace(/%/g, ' percent').replace(/\s*[→⇒➜]\s*/g, ' to ').replace(/\s*=\s*/g, ' equals ')
  t = t.replace(/(\d)\s*\/\s*(\d)/g, '$1 slash $2')
  // line breaks without punctuation become a pause so headings don't run on
  t = t.replace(/([^.!?…:;,\s])\s*\n+\s*/g, '$1. ')
  return t.replace(/\s+/g, ' ').trim()
}

/** Sentence-sized pieces (≤ maxLen chars) — a pause and fresh intonation at each. */
export function splitSpeech(text, maxLen = 220) {
  const sentences = (String(text).match(/[^.!?…]+(?:[.!?…]+["')\]]*|$)\s*/g) || [String(text)]).map((s) => s.trim()).filter(Boolean)
  const out = []
  sentences.forEach((s) => {
    if (s.length <= maxLen) { out.push(s); return }
    let rest = s
    while (rest.length > maxLen) {
      let cut = Math.max(rest.lastIndexOf(', ', maxLen), rest.lastIndexOf('; ', maxLen), rest.lastIndexOf(': ', maxLen))
      if (cut < maxLen * 0.4) cut = rest.lastIndexOf(' ', maxLen)
      if (cut < 1) cut = maxLen
      out.push(rest.slice(0, cut + 1).trim())
      rest = rest.slice(cut + 1).trim()
    }
    if (rest) out.push(rest)
  })
  return out
}

/**
 * Speak `text` as a queue of sentence utterances. Returns { cancel }.
 * opts: { voice, rate, pitch, onStart, onEnd, onError, onPiece(i, total) }
 */
export function speak(text, opts = {}) {
  if (!speechSupported()) { opts.onError?.(new Error('unsupported')); return { cancel() {} } }
  const synth = window.speechSynthesis
  const pieces = splitSpeech(prepareSpeech(text))
  let cancelled = false
  synth.cancel()
  if (!pieces.length) { opts.onEnd?.(); return { cancel() {} } }

  const queue = (i) => {
    if (cancelled || i >= pieces.length) return
    const u = new SpeechSynthesisUtterance(pieces[i])
    if (opts.voice) { u.voice = opts.voice; u.lang = opts.voice.lang }
    u.rate = Math.min(2, Math.max(0.5, opts.rate || 1))
    u.pitch = opts.pitch || 1
    u.onstart = () => {
      if (cancelled) return
      if (i === 0) opts.onStart?.()
      opts.onPiece?.(i, pieces.length)
      queue(i + 1) // line the next one up so there's no audible gap
    }
    u.onend = () => { if (!cancelled && i === pieces.length - 1) opts.onEnd?.() }
    u.onerror = (e) => {
      if (cancelled || e?.error === 'canceled' || e?.error === 'interrupted') return
      opts.onError?.(e)
    }
    synth.speak(u)
  }
  queue(0)
  return { cancel() { cancelled = true; try { synth.cancel() } catch { /* ignore */ } } }
}
