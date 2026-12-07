import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { speechSupported, prepareSpeech } from './voice'

// Drives "read aloud, one word at a time".
//
// Two clocks, one display:
//   • SILENT → a timer paces the words at `wpm` (speed-reading mode: words pop
//              up with no audio at all).
//   • VOICE  → speechSynthesis reads the text a sentence at a time and the word
//              on screen follows the voice via `boundary` events. Some voices
//              (notably many network voices) never fire those events, so for
//              such a sentence we pace the words ourselves, spread across the
//              sentence the way a voice would, and re-sync at every sentence.
//
// The next sentence is queued the moment the current one starts, so there is no
// audible gap between sentences — that gap is a big part of why browser speech
// sounds choppy. Changing speed / voice / sound mid-read restarts from the
// CURRENT word, so nothing is skipped or repeated.

export { speechSupported }

const VOICE_BASE_WPM = 165   // wpm of a typical voice at rate 1.0
const MAX_VOICE_RATE = 2.2   // beyond this voices turn robotic — the display still honours higher speeds silently
const MAX_CHUNK_WORDS = 26

export const maxVoiceWpm = () => Math.round(VOICE_BASE_WPM * MAX_VOICE_RATE)

export function tokenize(text) {
  return (text || '').replace(/\s+/g, ' ').trim().match(/\S+/g) || []
}

// Sentence-sized chunks so speech stays in sync and never hits the ~15 s
// utterance cut-off some browsers have.
function buildChunks(words) {
  const chunks = []
  let start = 0
  words.forEach((w, i) => {
    const sentenceEnd = /[.!?…][\"')\]]*$/.test(w)
    const clause = /[;:][\"')\]]*$/.test(w) && i - start + 1 >= 14
    if (sentenceEnd || clause || i - start + 1 >= MAX_CHUNK_WORDS || i === words.length - 1) {
      chunks.push({ start, end: i })
      start = i + 1
    }
  })
  return chunks
}

// How long a word stays up in timer mode: longer words and punctuation get a beat.
function delayFor(word, wpm) {
  const base = 60000 / wpm
  let f = 1
  if (word.length > 8) f += 0.25
  if (word.length > 12) f += 0.25
  if (/[,;:][\"')\]]*$/.test(word)) f += 0.6
  if (/[.!?…][\"')\]]*$/.test(word)) f += 1.2
  return base * f
}

export function useWordReader(text, { wpm, muted, voice = null, pitch = 1 }) {
  const words = useMemo(() => tokenize(text), [text])
  const chunks = useMemo(() => buildChunks(words), [words])

  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [finished, setFinished] = useState(false)

  const ref = useRef({ index: 0, playing: false, run: 0, timer: 0, fallback: 0, active: -1 })
  const live = useRef({ words, chunks, wpm, muted, voice, pitch })
  live.current = { words, chunks, wpm, muted, voice, pitch }

  const cancelAll = useCallback(() => {
    const r = ref.current
    clearTimeout(r.timer)
    clearTimeout(r.fallback)
    r.run++
    r.active = -1
    if (speechSupported()) window.speechSynthesis.cancel()
  }, [])

  const show = useCallback((i) => {
    ref.current.index = i
    setIndex(i)
  }, [])

  const finish = useCallback(() => {
    ref.current.playing = false
    setPlaying(false)
    setFinished(true)
  }, [])

  // timer clock ──────────────────────────────────────────────────────────────
  const timerFrom = useCallback((i, run) => {
    const { words: w, wpm: speed } = live.current
    const tick = (n) => {
      if (ref.current.run !== run) return
      if (n >= w.length) return finish()
      show(n)
      ref.current.timer = setTimeout(() => tick(n + 1), delayFor(w[n], speed))
    }
    tick(i)
  }, [finish, show])

  // speech clock ─────────────────────────────────────────────────────────────
  const chunkIndexOf = (cs, i) => {
    const k = cs.findIndex((c) => i >= c.start && i <= c.end)
    return k < 0 ? cs.length - 1 : k
  }

  const queueChunk = useCallback((ci, fromWord, run) => {
    const { words: w, chunks: cs, wpm: speed, voice: v, pitch: p } = live.current
    if (ref.current.run !== run) return
    if (ci >= cs.length) return
    const chunk = cs[ci]
    const startWord = Math.max(chunk.start, fromWord ?? chunk.start)
    const slice = w.slice(startWord, chunk.end + 1)

    // Speak a cleaned version of the sentence, but keep the on-screen word list
    // exactly as written. Cleaning can change length, so word→char mapping uses
    // the cleaned words one-to-one when counts match, else falls back to timing.
    const spoken = slice.map((word) => prepareSpeech(word) || word)
    const offsets = []
    let pos = 0
    spoken.forEach((word) => { offsets.push(pos); pos += word.length + 1 })

    const u = new SpeechSynthesisUtterance(spoken.join(' '))
    if (v) { u.voice = v; u.lang = v.lang }
    u.pitch = p || 1
    u.rate = Math.min(MAX_VOICE_RATE, Math.max(0.5, speed / VOICE_BASE_WPM))
    let gotBoundary = false

    u.onstart = () => {
      if (ref.current.run !== run) return
      ref.current.active = ci
      clearTimeout(ref.current.timer)
      clearTimeout(ref.current.fallback)
      show(startWord)
      queueChunk(ci + 1, undefined, run) // line up the next sentence: no gap
      // No boundary events? Spread this sentence's words across its expected duration.
      ref.current.fallback = setTimeout(() => {
        if (gotBoundary || ref.current.run !== run || ref.current.active !== ci) return
        const step = (n) => {
          if (gotBoundary || ref.current.run !== run || ref.current.active !== ci || n > chunk.end) return
          show(n)
          ref.current.timer = setTimeout(() => step(n + 1), delayFor(w[n], Math.min(speed, maxVoiceWpm())))
        }
        step(Math.max(ref.current.index, startWord))
      }, 700)
    }
    u.onboundary = (e) => {
      if (ref.current.run !== run || ref.current.active !== ci) return
      if (e.name && e.name !== 'word') return
      gotBoundary = true
      clearTimeout(ref.current.fallback)
      clearTimeout(ref.current.timer)
      let k = 0
      for (let j = 0; j < offsets.length; j++) if (offsets[j] <= e.charIndex) k = j
      show(startWord + k)
    }
    u.onend = () => { if (ref.current.run === run && ci >= cs.length - 1) finish() }
    u.onerror = (e) => {
      if (ref.current.run !== run) return
      if (e?.error === 'canceled' || e?.error === 'interrupted') return
      timerFrom(ref.current.index, run) // voice unavailable → keep going silently
    }
    window.speechSynthesis.speak(u)
  }, [finish, show, timerFrom])

  const startAt = useCallback((i) => {
    cancelAll()
    const run = ref.current.run
    ref.current.playing = true
    setPlaying(true)
    setFinished(false)
    const { muted: m, chunks: cs } = live.current
    if (m || !speechSupported()) timerFrom(i, run)
    else queueChunk(chunkIndexOf(cs, i), i, run)
  }, [cancelAll, queueChunk, timerFrom])

  const play = useCallback(() => {
    const at = finished || ref.current.index >= live.current.words.length - 1 ? 0 : ref.current.index
    startAt(at)
  }, [finished, startAt])

  const pause = useCallback(() => {
    cancelAll()
    ref.current.playing = false
    setPlaying(false)
  }, [cancelAll])

  const toggle = useCallback(() => (ref.current.playing ? pause() : play()), [pause, play])

  const seek = useCallback((i) => {
    const n = Math.max(0, Math.min(live.current.words.length - 1, i))
    setFinished(false)
    if (ref.current.playing) startAt(n)
    else show(n)
  }, [show, startAt])

  const skip = useCallback((delta) => seek(ref.current.index + delta), [seek])

  // Jump to the start of the previous / next sentence.
  const skipSentence = useCallback((dir) => {
    const { chunks: cs } = live.current
    const ci = chunkIndexOf(cs, ref.current.index)
    const atStart = ref.current.index === cs[ci]?.start
    const target = dir < 0 ? (atStart ? Math.max(0, ci - 1) : ci) : Math.min(cs.length - 1, ci + 1)
    if (cs[target]) seek(cs[target].start)
  }, [seek])

  // Speed, voice or sound changed while playing → carry on from the current word.
  useEffect(() => {
    if (ref.current.playing) startAt(ref.current.index)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wpm, muted, voice, pitch])

  // New text → back to the start, silent.
  useEffect(() => {
    cancelAll()
    ref.current.playing = false
    ref.current.index = 0
    setPlaying(false)
    setFinished(false)
    setIndex(0)
  }, [text, cancelAll])

  useEffect(() => cancelAll, [cancelAll])

  return { words, chunks, index, playing, finished, play, pause, toggle, seek, skip, skipSentence }
}
