import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Type } from 'lucide-react'
import { useTextPrefs, RANGES, FONTS, WIDTHS, isDefaultPrefs, prefsStyle } from '../lib/readerPrefs'
import './styles/studio.css'

// "Aa" button + popover: text size and related reading settings, kept to ranges
// that can't break a layout. Settings are shared and remembered (lib/readerPrefs).
//
// The popover is portalled to <body> and positioned against the viewport, so it
// is never clipped by a drawer's overflow, flips above the button when there is
// no room below, and scrolls inside itself when the screen is short.

export default function TextSettings({ compact = false, label = 'Text' }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const [prefs, update, reset] = useTextPrefs()
  const btn = useRef(null)
  const pop = useRef(null)

  const place = useCallback(() => {
    const b = btn.current
    if (!b) return
    const r = b.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight
    const w = Math.min(330, vw - 24)
    const left = Math.max(12, Math.min(r.right - w, vw - w - 12))
    const below = vh - r.bottom - 12
    const above = r.top - 12
    const goBelow = below >= 320 || below >= above
    setPos(goBelow
      ? { left, width: w, top: r.bottom + 8, maxHeight: Math.max(180, below - 8) }
      : { left, width: w, bottom: vh - r.top + 8, maxHeight: Math.max(180, above - 8) })
  }, [])

  useLayoutEffect(() => { if (open) place() }, [open, place])

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (pop.current?.contains(e.target) || btn.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.visualViewport?.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.visualViewport?.removeEventListener('resize', place)
    }
  }, [open, place])

  const R = RANGES
  const pct = Math.round(prefs.scale * 100)

  return (
    <div className="ts">
      <button ref={btn} type="button" className="ts-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)} title="Text size & reading settings">
        <Type size={15} /> {!compact && <span>{label}</span>}{pct !== 100 && <span style={{ opacity: 0.7, fontWeight: 600 }}>{pct}%</span>}
      </button>

      {open && pos && createPortal(
        <div ref={pop} className="ts-pop" role="dialog" aria-label="Text settings" style={{ ...prefsStyle(prefs), ...pos }}>
          <div className="ts-row">
            <label htmlFor="ts-size">Text size <b>{pct}%</b></label>
            <input id="ts-size" type="range" min={R.scale.min} max={R.scale.max} step={R.scale.step} value={prefs.scale} onChange={(e) => update({ scale: Number(e.target.value) })} />
          </div>
          <div className="ts-row">
            <label htmlFor="ts-line">Line spacing <b>{prefs.line.toFixed(2)}</b></label>
            <input id="ts-line" type="range" min={R.line.min} max={R.line.max} step={R.line.step} value={prefs.line} onChange={(e) => update({ line: Number(e.target.value) })} />
          </div>
          <div className="ts-row">
            <label htmlFor="ts-letter">Letter spacing <b>{prefs.letter === 0 ? 'normal' : `+${Math.round(prefs.letter * 100)}%`}</b></label>
            <input id="ts-letter" type="range" min={R.letter.min} max={R.letter.max} step={R.letter.step} value={prefs.letter} onChange={(e) => update({ letter: Number(e.target.value) })} />
          </div>
          <div className="ts-row">
            <label>Typeface</label>
            <div className="ts-chips" role="radiogroup" aria-label="Typeface">
              {FONTS.map((f) => (
                <button key={f.key} type="button" role="radio" aria-checked={prefs.font === f.key} className={`ts-chip ${prefs.font === f.key ? 'is-on' : ''}`} style={f.stack ? { fontFamily: f.stack } : undefined} onClick={() => update({ font: f.key })}>{f.label}</button>
              ))}
            </div>
          </div>
          <div className="ts-row">
            <label>Reading width</label>
            <div className="ts-chips" role="radiogroup" aria-label="Reading width">
              {WIDTHS.map((w) => (
                <button key={w.key} type="button" role="radio" aria-checked={prefs.width === w.key} className={`ts-chip ${prefs.width === w.key ? 'is-on' : ''}`} onClick={() => update({ width: w.key })}>{w.label}</button>
              ))}
            </div>
          </div>
          <div className="ts-preview">The quick brown fox explains Amazon S3 storage classes: Standard, Infrequent Access and Glacier.</div>
          <div className="ts-foot">
            <button type="button" onClick={reset} disabled={isDefaultPrefs(prefs)}>Reset to default</button>
            <button type="button" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
