// Reading preferences shared across the whole app: text size, line spacing,
// letter spacing, typeface and reading width. One setting, remembered on the
// device, applied everywhere the student reads (solution text, AI studio tools,
// Read Aloud, games). Ranges are deliberately bounded so a slider can never
// produce something unreadable or break a layout.

import { useCallback, useSyncExternalStore } from 'react'

const KEY = 'uel:textPrefs:v1'

export const RANGES = {
  scale:  { min: 0.8,  max: 1.8,  step: 0.05, def: 1 },    // × normal size (80% – 180%)
  line:   { min: 1.3,  max: 2.2,  step: 0.05, def: 1.65 }, // line-height
  letter: { min: 0,    max: 0.12, step: 0.01, def: 0 },    // em
}

export const FONTS = [
  { key: 'default',  label: 'Default',        stack: '' },
  { key: 'sans',     label: 'Clean sans',     stack: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  { key: 'readable', label: 'Extra readable', stack: "Verdana, Tahoma, 'Trebuchet MS', system-ui, sans-serif" },
  { key: 'serif',    label: 'Serif',          stack: "Georgia, 'Times New Roman', Times, serif" },
  { key: 'mono',     label: 'Monospace',      stack: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
]

export const WIDTHS = [
  { key: 'narrow', label: 'Narrow', css: '56ch' },
  { key: 'normal', label: 'Normal', css: '' },
  { key: 'wide',   label: 'Wide',   css: 'none' },
]

export const DEFAULT_PREFS = {
  scale: RANGES.scale.def,
  line: RANGES.line.def,
  letter: RANGES.letter.def,
  font: 'default',
  width: 'normal',
}

const clamp = (v, { min, max }) => Math.min(max, Math.max(min, v))
const round = (v, step) => Math.round(v / step) * step

function sanitize(p) {
  const src = p && typeof p === 'object' ? p : {}
  const num = (v, r) => (Number.isFinite(Number(v)) ? clamp(Number(round(Number(v), r.step).toFixed(3)), r) : r.def)
  return {
    scale: num(src.scale ?? DEFAULT_PREFS.scale, RANGES.scale),
    line: num(src.line ?? DEFAULT_PREFS.line, RANGES.line),
    letter: num(src.letter ?? DEFAULT_PREFS.letter, RANGES.letter),
    font: FONTS.some((f) => f.key === src.font) ? src.font : 'default',
    width: WIDTHS.some((w) => w.key === src.width) ? src.width : 'normal',
  }
}

let current = (() => {
  try { return sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')) } catch { return sanitize(null) }
})()
const listeners = new Set()

function commit(next) {
  current = sanitize(next)
  try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* storage full / private mode */ }
  listeners.forEach((fn) => fn())
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const getSnapshot = () => current

export const isDefaultPrefs = (p) =>
  p.scale === DEFAULT_PREFS.scale && p.line === DEFAULT_PREFS.line && p.letter === DEFAULT_PREFS.letter &&
  p.font === DEFAULT_PREFS.font && p.width === DEFAULT_PREFS.width

/** [prefs, update(patch), reset()] — shared and persisted. */
export function useTextPrefs() {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const update = useCallback((patch) => commit({ ...current, ...patch }), [])
  const reset = useCallback(() => commit(DEFAULT_PREFS), [])
  return [prefs, update, reset]
}

/** CSS custom properties to spread on a container's `style`. */
export function prefsStyle(p) {
  const font = FONTS.find((f) => f.key === p.font)
  const width = WIDTHS.find((w) => w.key === p.width)
  const s = {}
  if (p.scale !== RANGES.scale.def) s['--st-scale'] = p.scale
  if (p.line !== RANGES.line.def) s['--st-line'] = p.line
  if (p.letter !== RANGES.letter.def) s['--st-letter'] = `${p.letter}em`
  if (font && font.stack) s['--st-font'] = font.stack
  if (width && width.css) s['--st-width'] = width.css
  return s
}

/** data-* flags so CSS only overrides what the student actually changed. */
export function prefsAttrs(p) {
  return {
    'data-st-font': p.font !== 'default' ? 'custom' : undefined,
    'data-st-line': p.line !== RANGES.line.def ? 'custom' : undefined,
    'data-st-letter': p.letter !== RANGES.letter.def ? 'custom' : undefined,
    'data-st-width': p.width !== 'normal' ? p.width : undefined,
  }
}
