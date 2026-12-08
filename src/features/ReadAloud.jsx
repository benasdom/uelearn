import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Play, Pause, Volume2, VolumeX, FileText, RotateCcw, ChevronsLeft, ChevronsRight,
  SkipBack, SkipForward, Gauge, AlignLeft, Mic2, Sparkles, ClipboardPaste, UploadCloud,
} from 'lucide-react'
import { useWordReader, speechSupported, maxVoiceWpm } from '../lib/useWordReader'
import { useVoice, isNaturalVoice, speak } from '../lib/voice'
import { useTextPrefs, prefsStyle, prefsAttrs } from '../lib/readerPrefs'
import SourceInput, { wordCount } from './SourceInput'
import TextSettings from './TextSettings'
import './styles/readaloud.css'
import './styles/studio.css'

const MIN_WPM = 100
const MAX_WPM = 1000
const PRESETS = [180, 250, 350, 500]
const WPM_KEY = 'uel:readAloud:wpm'
const SOUND_KEY = 'uel:readAloud:sound'

function loadWpm() {
  try {
    const n = Number(localStorage.getItem(WPM_KEY))
    return n >= MIN_WPM && n <= MAX_WPM ? n : 250
  } catch { return 250 }
}
function loadSound() {
  try { return localStorage.getItem(SOUND_KEY) !== 'off' } catch { return true }
}

// Where the eye should land in a word (≈ a third of the way in). Highlighting
// it and pinning it to the centre line is what lets the eye stay still.
function pivotOf(word) {
  const len = word.length
  if (len <= 1) return 0
  if (len <= 5) return 1
  if (len <= 9) return 2
  if (len <= 13) return 3
  return 4
}

const WordStage = ({ word }) => {
  if (!word) return <div className="ra-stage__empty">Ready</div>
  const p = Math.min(pivotOf(word), word.length - 1)
  return (
    <div className="ra-word" aria-hidden="true">
      <span className="ra-word__pre">{word.slice(0, p)}</span>
      <span className="ra-word__pivot">{word[p]}</span>
      <span className="ra-word__post">{word.slice(p + 1)}</span>
    </div>
  )
}

const fmtTime = (secs) => {
  if (!isFinite(secs) || secs < 1) return '0:00'
  const m = Math.floor(secs / 60)
  const s = Math.round(secs % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * Read Aloud — words pop up one at a time, in step with a natural-sounding voice.
 *
 * @param {{ initialText?: string, initialLabel?: string, embedded?: boolean }} props
 *   `initialText` (e.g. the solution on screen) starts the reader straight away;
 *   the student can still swap to their own pasted / uploaded material.
 */
export default function ReadAloud({ initialText = '', initialLabel = '', embedded = false }) {
  const [text, setText] = useState(initialText.trim() ? initialText : '')
  const [draft, setDraft] = useState('')
  const [label, setLabel] = useState(initialLabel)
  const [choosing, setChoosing] = useState(false) // swap material while one is loaded
  const [showText, setShowText] = useState(false)
  const [startTab, setStartTab] = useState('paste')

  const [wpm, setWpm] = useState(loadWpm)
  const [muted, setMuted] = useState(() => !loadSound())
  const soundOk = speechSupported()
  const [prefs] = useTextPrefs()
  const vc = useVoice()

  const reader = useWordReader(text, { wpm, muted, voice: vc.voice, pitch: vc.pitch })
  const { words, chunks, index, playing, finished } = reader
  const rootRef = useRef(null)
  const previewRef = useRef(null)

  useEffect(() => { try { localStorage.setItem(WPM_KEY, String(wpm)) } catch { /* noop */ } }, [wpm])
  useEffect(() => { try { localStorage.setItem(SOUND_KEY, muted ? 'off' : 'on') } catch { /* noop */ } }, [muted])
  useEffect(() => () => previewRef.current?.cancel?.(), [])

  // The solution on screen changed (regenerated / switched) → start fresh with it.
  const lastInitial = useRef(initialText)
  useEffect(() => {
    if (initialText !== lastInitial.current) {
      lastInitial.current = initialText
      if (initialText.trim()) { setText(initialText); setLabel(initialLabel); setChoosing(false) }
    }
  }, [initialText, initialLabel])

  const start = () => {
    if (wordCount(draft) < 3) return
    setText(draft)
    setChoosing(false)
  }
  const change = (tab = 'paste') => { reader.pause(); setDraft(''); setStartTab(tab); setChoosing(true) }

  const onKeyDown = (e) => {
    if (!words.length) return
    const onRange = e.target?.type === 'range'
    if (e.code === 'Space' && !['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) { e.preventDefault(); reader.toggle() }
    else if (e.key === 'ArrowLeft' && !onRange) { e.preventDefault(); e.shiftKey ? reader.skipSentence(-1) : reader.skip(-10) }
    else if (e.key === 'ArrowRight' && !onRange) { e.preventDefault(); e.shiftKey ? reader.skipSentence(1) : reader.skip(10) }
    else if (e.key.toLowerCase() === 'm' && !onRange && e.target?.tagName !== 'TEXTAREA') setMuted((m) => !m)
  }

  const remaining = useMemo(() => ((words.length - index) / wpm) * 60, [words.length, index, wpm])
  const pct = words.length > 1 ? (index / (words.length - 1)) * 100 : 0
  const voiceCapped = !muted && soundOk && wpm > maxVoiceWpm()

  // Sentence that holds the current word, with that word picked out.
  const ctx = useMemo(() => {
    if (!words.length) return null
    const c = chunks.find((k) => index >= k.start && index <= k.end)
    if (!c) return null
    return { before: words.slice(c.start, index).join(' '), now: words[index], after: words.slice(index + 1, c.end + 1).join(' ') }
  }, [words, chunks, index])

  const preview = () => {
    previewRef.current?.cancel?.()
    previewRef.current = speak('This is how I will sound when I read your notes.', { voice: vc.voice, rate: Math.min(2, Math.max(0.6, wpm / 165)), pitch: vc.pitch })
  }

  const scope = { 'data-st-scope': '', style: prefsStyle(prefs), ...prefsAttrs(prefs) }

  // ── choose material ────────────────────────────────────────────────────────
  if (!words.length || choosing) {
    return (
      <div className="ra-page" {...scope}>
        {!embedded && (
          <header className="ra-head">
            <h2 className="ra-title">Read aloud</h2>
            <p className="ra-sub">Paste or upload your notes. Words pop up one at a time while a natural voice reads, so your eyes stop travelling and your speed climbs.</p>
          </header>
        )}
        {embedded && <p className="ra-sub" style={{ marginBottom: 12 }}>Paste or upload anything — notes, slides, a past paper — and hear it read while each word pops up.</p>}

        <SourceInput
          key={startTab} defaultTab={startTab} value={draft} onChange={setDraft} onSourceLabel={setLabel}
          placeholder="Paste the text you want to read aloud…"
          footer={(
            <div className="ra-start">
              <button type="button" className="hub-btn" disabled={wordCount(draft) < 3} onClick={start} style={{ flex: 1 }}>
                <Play size={14} style={{ verticalAlign: '-2px' }} /> Start reading
              </button>
              {words.length > 0 && <button type="button" className="hub-btn hub-btn-ghost" onClick={() => setChoosing(false)}>Keep current</button>}
              {initialText.trim() && (
                <button type="button" className="hub-btn hub-btn-ghost" onClick={() => { setText(initialText); setLabel(initialLabel); setChoosing(false) }}>
                  Use this solution
                </button>
              )}
            </div>
          )}
        />
      </div>
    )
  }

  // ── reader ─────────────────────────────────────────────────────────────────
  return (
    <div className="ra-page" tabIndex={-1} ref={rootRef} onKeyDown={onKeyDown} {...scope}>
      <div className="ra-file">
        <FileText size={15} />
        <span className="ra-file__name">{label || 'Your text'}</span>
        <span className="ra-file__meta">{words.length.toLocaleString()} words</span>
        <TextSettings compact />
      </div>

      <div className="ra-source-row">
        <button type="button" className="ra-source-btn" onClick={() => change('paste')}>
          <ClipboardPaste size={15} /> Paste text
        </button>
        <button type="button" className="ra-source-btn" onClick={() => change('upload')}>
          <UploadCloud size={15} /> Upload file
        </button>
        {initialText.trim() && text !== initialText && (
          <button type="button" className="ra-source-btn" onClick={() => { reader.pause(); setText(initialText); setLabel(initialLabel) }}>
            <FileText size={15} /> Use this solution
          </button>
        )}
      </div>

      <div className={`ra-stage ${playing ? 'is-playing' : ''}`} onClick={reader.toggle} role="button" aria-label={playing ? 'Pause' : 'Play'}>
        <span className="ra-stage__tick ra-stage__tick--top" />
        <WordStage word={playing || index > 0 || finished ? words[index] : ''} />
        <span className="ra-stage__tick ra-stage__tick--bottom" />
        {!playing && !finished && index === 0 && <div className="ra-stage__hint">Tap to start</div>}
        {finished && <div className="ra-stage__hint">Finished — tap to read again</div>}
      </div>

      {ctx && (playing || index > 0) && (
        <p className="ra-ctx" aria-live="off">
          {ctx.before} <mark>{ctx.now}</mark> {ctx.after}
        </p>
      )}

      <div className="ra-progress">
        <input
          type="range" min="0" max={words.length - 1} value={index}
          onChange={(e) => reader.seek(Number(e.target.value))}
          style={{ '--p': `${pct}%` }} aria-label="Position in the text"
        />
        <div className="ra-progress__row">
          <span>{Math.round(pct)}%</span>
          <span>{fmtTime(remaining)} left</span>
        </div>
      </div>

      <div className="ra-controls">
        <button className="ra-ctl" onClick={() => reader.skipSentence(-1)} aria-label="Previous sentence" title="Previous sentence (⇧←)"><SkipBack size={18} /></button>
        <button className="ra-ctl" onClick={() => reader.skip(-10)} aria-label="Back 10 words"><ChevronsLeft size={20} /></button>
        <button className="ra-ctl ra-ctl--main" onClick={reader.toggle} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause size={26} /> : finished ? <RotateCcw size={24} /> : <Play size={26} />}
        </button>
        <button className="ra-ctl" onClick={() => reader.skip(10)} aria-label="Forward 10 words"><ChevronsRight size={20} /></button>
        <button className="ra-ctl" onClick={() => reader.skipSentence(1)} aria-label="Next sentence" title="Next sentence (⇧→)"><SkipForward size={18} /></button>
      </div>

      <div className="ra-controls" style={{ marginTop: -6 }}>
        <button
          className={`ra-sound ${muted ? '' : 'is-on'}`}
          onClick={() => soundOk && setMuted((m) => !m)}
          disabled={!soundOk}
          aria-pressed={!muted}
          title={soundOk ? 'Turn the voice on or off (M)' : 'This browser cannot read aloud'}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          <span>{!soundOk ? 'No voice' : muted ? 'Sound off' : 'Sound on'}</span>
        </button>
        <button className={`ra-sound ${showText ? 'is-on' : ''}`} onClick={() => setShowText((v) => !v)} aria-pressed={showText}>
          <AlignLeft size={18} /><span>Full text</span>
        </button>
      </div>

      <div className="ra-speed">
        <div className="ra-speed__top">
          <span className="ra-speed__label"><Gauge size={15} /> Speed</span>
          <span className="ra-speed__value"><b>{wpm}</b> words/min</span>
        </div>
        <input
          type="range" min={MIN_WPM} max={MAX_WPM} step={10} value={wpm}
          onChange={(e) => setWpm(Number(e.target.value))}
          style={{ '--p': `${((wpm - MIN_WPM) / (MAX_WPM - MIN_WPM)) * 100}%` }}
          aria-label="Reading speed in words per minute"
        />
        <div className="ra-speed__presets">
          {PRESETS.map((p) => (
            <button key={p} className={wpm === p ? 'is-active' : ''} onClick={() => setWpm(p)}>{p}</button>
          ))}
        </div>
        {voiceCapped && <p className="ra-note">The voice stops at about {maxVoiceWpm()} wpm so it stays clear — turn sound off to go faster.</p>}
      </div>

      {soundOk && !muted && (
        <div className="ra-voice">
          <div className="ra-speed__top">
            <span className="ra-speed__label"><Mic2 size={15} /> Voice</span>
            <button type="button" className="ra-link" onClick={preview}>Preview</button>
          </div>
          {vc.loading ? (
            <span className="st-skel" style={{ height: 38, width: '100%' }} aria-label="Loading voices" />
          ) : vc.voices.length ? (
            <select className="ra-select" value={vc.voice?.voiceURI || ''} onChange={(e) => vc.setVoiceURI(e.target.value)} aria-label="Voice">
              {vc.voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>{isNaturalVoice(v) ? '★ ' : ''}{v.name} ({v.lang})</option>
              ))}
            </select>
          ) : (
            <p className="ra-note">No voices found on this device — the words will still pop up on a timer.</p>
          )}
          {vc.voices.length > 0 && (
            <div className="ra-pitch">
              <label htmlFor="ra-pitch">Pitch <b>{vc.pitch.toFixed(2)}</b></label>
              <input id="ra-pitch" type="range" min="0.8" max="1.3" step="0.05" value={vc.pitch} onChange={(e) => vc.setPitch(Number(e.target.value))} />
            </div>
          )}
          {!vc.loading && vc.voices.length > 0 && !vc.natural && (
            <p className="ra-note"><Sparkles size={12} style={{ verticalAlign: '-2px' }} /> For a more natural voice: on Edge choose one marked “Natural”, on Chrome/Android pick a “Google” voice, on iPhone download an Enhanced voice in Settings › Accessibility › Spoken Content.</p>
          )}
        </div>
      )}

      {showText && <FullText words={words} chunks={chunks} index={index} onSeek={reader.seek} />}

      <p className="ra-keys">Space play/pause · ← → 10 words · ⇧← ⇧→ sentence · M sound</p>
    </div>
  )
}

// The whole text, sentence by sentence, following the reader. Only a window
// around the current sentence is rendered so a long document stays smooth.
function FullText({ words, chunks, index, onSeek }) {
  const cur = Math.max(0, chunks.findIndex((c) => index >= c.start && index <= c.end))
  const from = Math.max(0, cur - 25)
  const to = Math.min(chunks.length, cur + 60)
  const activeRef = useRef(null)
  useEffect(() => { activeRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [cur])
  return (
    <div className="ra-full" role="region" aria-label="Full text">
      {from > 0 && <div className="ra-full__more">… earlier text</div>}
      {chunks.slice(from, to).map((c, k) => {
        const i = from + k
        return (
          <span
            key={c.start} ref={i === cur ? activeRef : null}
            className={`ra-sent ${i === cur ? 'is-on' : ''}`}
            onClick={() => onSeek(c.start)}
          >
            {words.slice(c.start, c.end + 1).join(' ')}{' '}
          </span>
        )
      })}
      {to < chunks.length && <div className="ra-full__more">… more below</div>}
    </div>
  )
}
