import { useEffect, useRef, useState } from 'react'
import {
  generateImage,
  startVideoGeneration,
  pollVideoUntilDone,
  fetchGenerationHistory,
  IMAGE_RATIOS,
  IMAGE_STYLES,
  VIDEO_RATIOS,
} from '../lib/mediaGenerator'
import { usePricing } from '../lib/pricing'
import './styles/hub.css'
import './styles/aiText.css'

const TABS = [
  { key: 'image', label: 'Image' },
  { key: 'video', label: 'Video' },
  { key: 'history', label: 'History' },
]

export default function MediaStudio({ onNavigate, initialPrompt = '', initialTab = 'image', compact = false }) {
  const [tab, setTab] = useState(initialTab)
  return (
    <div className="hub-page">
      {!compact && (
        <>
          <p className="hub-eyebrow">AI STUDIO</p>
          <h2 className="hub-title">Image &amp; video generator</h2>
        </>
      )}

      <div className="hub-tabs">
        {TABS.map((t) => (
          <div
            key={t.key}
            className={`hub-tab ${tab === t.key ? 'active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </div>
        ))}
      </div>

      {tab === 'image' && <ImagePanel initialPrompt={initialPrompt} />}
      {tab === 'video' && <VideoPanel initialPrompt={initialPrompt} />}
      {tab === 'history' && <HistoryPanel />}
    </div>
  )
}

// ===========================================================================
// SHARED BITS
// ===========================================================================

function CreditNotice({ cost }) {
  return (
    <div className="hub-badge-pill" style={{ marginBottom: 12 }}>
      ⚡ Costs {cost} credits
    </div>
  )
}

/** A row of choices, one of which is on. */
function Choice({ label, items, value, onChange, disabled }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ marginTop: 12 }}>
      <div style={{ fontSize: 12, color: 'var(--hub-text-muted)', marginBottom: 6 }}>{label}</div>
      <div className="ai-chips">
        {items.map((x) => (
          <button key={x.key} type="button" role="radio" aria-checked={value === x.key} disabled={disabled} className={`ai-chip ${value === x.key ? 'is-on' : ''}`} onClick={() => onChange(x.key)}>{x.label}</button>
        ))}
      </div>
    </div>
  )
}

/** On by default: "draw a cell" becomes a proper brief, so the first try is usable. */
function EnhanceToggle({ value, onChange, disabled }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, fontSize: 13, cursor: 'pointer' }}>
      <span className="hub-switch"><input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span className="hub-switch-track" /></span>
      <span>Improve my prompt first <span style={{ color: 'var(--hub-text-muted)' }}>(free)</span></span>
    </label>
  )
}

function RemainingCredits({ value }) {
  if (value == null) return null
  return (
    <div style={{ fontSize: 12, color: 'var(--hub-text-muted)', marginTop: 8 }}>
      {value} credits remaining
    </div>
  )
}

function ErrorBanner({ message }) {
  if (!message) return null
  return <div className="hub-error">{message}</div>
}

function StatusBadge({ status }) {
  const meta = {
    PROCESSING: { label: 'Processing', bg: 'var(--hub-accent)' },
    SUCCESS: { label: 'Done', bg: 'var(--hub-success)' },
    FAILED: { label: 'Failed', bg: 'var(--hub-danger)' },
  }[status] || { label: status, bg: 'var(--hub-text-muted)' }

  return (
    <span
      className="hub-badge-pill"
      style={{ background: meta.bg, color: 'white', borderColor: meta.bg }}
    >
      {meta.label}
    </span>
  )
}

function formatDate(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}

// ===========================================================================
// IMAGE TAB
// ===========================================================================

function ImagePanel({ initialPrompt = '' }) {
  const [prompt, setPrompt] = useState(initialPrompt)
  const [status, setStatus] = useState('idle') // idle | loading | done
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null) // generation object
  const [promptUsed, setPromptUsed] = useState('')
  const [style, setStyle] = useState('auto')
  const [ratio, setRatio] = useState('1:1')
  const [enhance, setEnhance] = useState(true)
  const [remainingCredits, setRemainingCredits] = useState(null)
  const { costs } = usePricing()
  const controllerRef = useRef(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const generate = async () => {
    const trimmed = prompt.trim()
    if (trimmed.length < 3) {
      setError('Describe what you want to see — a little more detail helps a lot.')
      return
    }
    setError(null)
    setStatus('loading')
    controllerRef.current = new AbortController()

    try {
      const { generation, promptUsed: used, remainingCredits: rc } = await generateImage(trimmed, {
        style, aspectRatio: ratio, enhance,
        signal: controllerRef.current.signal,
      })
      setResult(generation)
      setPromptUsed(used && used.trim() !== trimmed ? used : '')
      setRemainingCredits(rc ?? null)
      setStatus('done')
    } catch (err) {
      if (err.name === 'AbortError') return
      setError(err.message || 'Something went wrong generating the image. No credits were deducted.')
      setStatus('idle')
    }
  }

  // Keeps the prompt and choices: the next image is usually a variation of this one.
  const startOver = () => {
    setStatus('idle')
    setResult(null)
    setError(null)
  }

  if (status === 'done' && result) {
    return (
      <div>
        <div className="hub-card" style={{ padding: 0, overflow: 'hidden' }}>
          <img
            src={result.resultUrl}
            alt={result.prompt}
            style={{ width: '100%', display: 'block', borderRadius: '16px 16px 0 0' }}
          />
          <div style={{ padding: 14 }}>
            <div style={{ fontSize: 13, marginBottom: 8 }}>{result.prompt}</div>
            {promptUsed && (
              <details className="ai-qa" style={{ marginBottom: 8 }}>
                <summary><span style={{ fontSize: 12, color: 'var(--hub-text-muted)' }}>See the improved prompt</span></summary>
                <p style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--hub-text-muted)' }}>{promptUsed}</p>
              </details>
            )}
            <div className="hub-row">
              <StatusBadge status={result.status} />
              <span style={{ fontSize: 11, color: 'var(--hub-text-muted)' }}>{formatDate(result.dateCreated)}</span>
            </div>
            <RemainingCredits value={remainingCredits} />
          </div>
        </div>
        <div className="hub-row" style={{ gap: 10 }}>
          <a
            className="hub-btn"
            style={{ flex: 1, textAlign: 'center', textDecoration: 'none' }}
            href={result.resultUrl}
            download
            target="_blank"
            rel="noreferrer"
          >
            Download
          </a>
          <button className="hub-btn hub-btn-ghost" style={{ flex: 1 }} onClick={startOver}>
            Change it or make another
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <CreditNotice cost={costs.image} />
      <div className="hub-card">
        <textarea
          className="hub-textarea"
          placeholder="Describe the image you want — e.g. 'the parts of a plant cell' or 'a red panda studying at a library'"
          aria-label="Describe the image you want"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={status === 'loading'}
          rows={4}
        />
        <Choice label="Style" items={IMAGE_STYLES} value={style} onChange={setStyle} disabled={status === 'loading'} />
        <Choice label="Shape" items={IMAGE_RATIOS} value={ratio} onChange={setRatio} disabled={status === 'loading'} />
        <EnhanceToggle value={enhance} onChange={setEnhance} disabled={status === 'loading'} />
        <ErrorBanner message={error} />
        <button
          className="hub-btn"
          style={{ width: '100%', marginTop: 10 }}
          onClick={generate}
          disabled={status === 'loading'}
        >
          {status === 'loading' ? 'Generating…' : 'Generate image'}
        </button>
      </div>
      {status === 'loading' && (
        <div className="hub-empty" role="status">Making your image — this usually takes 10 to 40 seconds.</div>
      )}
    </div>
  )
}

// ===========================================================================
// VIDEO TAB
// ===========================================================================

function VideoPanel({ initialPrompt = '' }) {
  const [prompt, setPrompt] = useState(initialPrompt)
  const [status, setStatus] = useState('idle') // idle | starting | processing | done
  const [error, setError] = useState(null)
  const [job, setJob] = useState(null) // generation object, updated as it polls
  const [ratio, setRatio] = useState('16:9')
  const [enhance, setEnhance] = useState(true)
  const [remainingCredits, setRemainingCredits] = useState(null)
  const { costs } = usePricing()
  const controllerRef = useRef(null)

  // Watches a job until it is done. Used for a new one, and for one that was
  // still being made when the student last left this page.
  const watch = async (generation) => {
    controllerRef.current = new AbortController()
    setJob(generation)
    setStatus('processing')
    try {
      const { generation: finalGen, remainingCredits: rc } = await pollVideoUntilDone(generation.id, {
        signal: controllerRef.current.signal,
        onTick: (g) => setJob(g),
      })
      setJob(finalGen)
      setRemainingCredits(rc ?? null)
      if (finalGen.status === 'FAILED') {
        setError(finalGen.errorMessage || 'Video generation failed. No credits were deducted.')
        setStatus('idle')
      } else {
        setStatus('done')
      }
    } catch (err) {
      if (err.name === 'AbortError') return
      setError(err.message || 'Lost track of the video. It may still finish: check History in a few minutes.')
      setStatus('idle')
    }
  }

  useEffect(() => {
    let live = true
    fetchGenerationHistory({ type: 'VIDEO', pageSize: 5 })
      .then(({ items }) => {
        const running = items.find((g) => g.status === 'PROCESSING')
        if (live && running && !controllerRef.current) watch(running)
      })
      .catch(() => { /* nothing to pick up */ })
    return () => {
      live = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [])

  const generate = async () => {
    const trimmed = prompt.trim()
    if (trimmed.length < 3) {
      setError('Describe the video you want — a little more detail helps a lot.')
      return
    }
    setError(null)
    setStatus('starting')
    controllerRef.current = new AbortController()

    try {
      const { generation } = await startVideoGeneration(trimmed, { aspectRatio: ratio, enhance, signal: controllerRef.current.signal })
      await watch(generation)
    } catch (err) {
      if (err.name === 'AbortError') return
      setError(err.message || 'Something went wrong starting the video. No credits were deducted.')
      setStatus('idle')
    }
  }

  const startOver = () => {
    controllerRef.current?.abort()
    setStatus('idle')
    setJob(null)
    setError(null)
    setPrompt('')
  }

  if (status === 'done' && job?.resultUrl) {
    return (
      <div>
        <div className="hub-card" style={{ padding: 0, overflow: 'hidden' }}>
          <video
            src={job.resultUrl}
            controls
            style={{ width: '100%', display: 'block', borderRadius: '16px 16px 0 0', background: '#000' }}
          />
          <div style={{ padding: 14 }}>
            <div style={{ fontSize: 13, marginBottom: 8 }}>{job.prompt}</div>
            <div className="hub-row">
              <StatusBadge status={job.status} />
              <span style={{ fontSize: 11, color: 'var(--hub-text-muted)' }}>{formatDate(job.dateCreated)}</span>
            </div>
            <RemainingCredits value={remainingCredits} />
          </div>
        </div>
        <div className="hub-row" style={{ gap: 10 }}>
          <a
            className="hub-btn"
            style={{ flex: 1, textAlign: 'center', textDecoration: 'none' }}
            href={job.resultUrl}
            download
            target="_blank"
            rel="noreferrer"
          >
            Download
          </a>
          <button className="hub-btn hub-btn-ghost" style={{ flex: 1 }} onClick={startOver}>
            New video
          </button>
        </div>
      </div>
    )
  }

  const isBusy = status === 'starting' || status === 'processing'

  return (
    <div>
      <CreditNotice cost={costs.video} />
      <div className="hub-card">
        <textarea
          className="hub-textarea"
          placeholder="Describe the video you want — e.g. 'how blood flows through the heart'"
          aria-label="Describe the video you want"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={isBusy}
          rows={4}
        />
        <Choice label="Shape" items={VIDEO_RATIOS} value={ratio} onChange={setRatio} disabled={isBusy} />
        <EnhanceToggle value={enhance} onChange={setEnhance} disabled={isBusy} />
        <ErrorBanner message={error} />
        <button className="hub-btn" style={{ width: '100%', marginTop: 10 }} onClick={generate} disabled={isBusy}>
          {status === 'starting' ? 'Starting…' : status === 'processing' ? 'Generating…' : 'Generate video'}
        </button>
      </div>
      {isBusy && (
        <div className="hub-empty" role="status">
          {status === 'starting'
            ? 'Starting the job…'
            : `Making your video${job?.prompt ? `: “${job.prompt.slice(0, 80)}”` : ''}. This can take a few minutes. You can leave; it keeps going, and picks up here when you come back.`}
        </div>
      )}
    </div>
  )
}

// ===========================================================================
// HISTORY TAB
// ===========================================================================

function HistoryPanel() {
  const [typeFilter, setTypeFilter] = useState('ALL')
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('loading') // loading | done | error
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setError(null)

    fetchGenerationHistory({ type: typeFilter === 'ALL' ? undefined : typeFilter, pageSize: 30 })
      .then(({ items: fetched }) => {
        if (cancelled) return
        setItems(fetched)
        setStatus('done')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err.message || 'Could not load your generation history.')
        setStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [typeFilter])

  return (
    <div>
      <div className="hub-tabs">
        {['ALL', 'IMAGE', 'VIDEO'].map((f) => (
          <div key={f} className={`hub-tab ${typeFilter === f ? 'active' : ''}`} onClick={() => setTypeFilter(f)}>
            {f === 'ALL' ? 'All' : f === 'IMAGE' ? '🖼️ Images' : '🎬 Videos'}
          </div>
        ))}
      </div>

      {status === 'loading' && <div className="hub-empty">Loading your history…</div>}
      {status === 'error' && <ErrorBanner message={error} />}
      {status === 'done' && items.length === 0 && (
        <div className="hub-empty">No generations yet — go make something in the Image or Video tab.</div>
      )}

      {status === 'done' &&
        items.map((gen) => (
          <div key={gen.id} className="hub-list-item">
            <div className="hub-row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>
                  {gen.generationType === 'IMAGE' ? '🖼️' : '🎬'} {gen.prompt}
                </div>
                <div style={{ fontSize: 11, color: 'var(--hub-text-muted)' }}>
                  {formatDate(gen.dateCreated)} · {gen.creditsCharged} credits
                </div>
              </div>
              <StatusBadge status={gen.status} />
            </div>
            {gen.resultUrl && gen.generationType === 'IMAGE' && (
              <img
                src={gen.resultUrl}
                alt={gen.prompt}
                style={{ width: '100%', borderRadius: 10, marginTop: 10 }}
              />
            )}
            {gen.resultUrl && gen.generationType === 'VIDEO' && (
              <video src={gen.resultUrl} controls style={{ width: '100%', borderRadius: 10, marginTop: 10 }} />
            )}
          </div>
        ))}
    </div>
  )
}
