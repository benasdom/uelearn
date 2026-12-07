import { useCallback, useEffect, useRef, useState } from 'react'
import { UploadCloud, Paperclip, Type, X, RotateCw } from 'lucide-react'
import { extractTextFromFile, releaseOcrWorker, classifyFile, formatBytes, SUPPORTED_ACCEPT, MAX_FILE_MB } from '../lib/fileExtract'
import { makeId } from '../lib/localStore'
import './styles/studio.css'

// One reusable "give me your material" box: PASTE text or UPLOAD files
// (PDF, Word, PowerPoint slides, images, text — up to 34 MB each), with a
// proper loading skeleton while a file is being read. Used by Read Aloud and the
// Course Campaign builder; AttachButton is the compact version for chat-style tools.

const KIND_ICON = { pdf: '📄', docx: '📝', pptx: '📊', image: '🖼️', text: '📃', unknown: '📁' }

export function wordCount(text) {
  const m = (text || '').trim().match(/\S+/g)
  return m ? m.length : 0
}

/** Shimmering placeholder shown while a file is being read. */
export function FileSkeleton({ lines = 3 }) {
  return (
    <div className="st-skel-stack" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="st-skel" style={{ height: 11, width: `${[92, 78, 55][i % 3]}%`, '--i': i }} />
      ))}
    </div>
  )
}

/**
 * Controlled box. `value` is the combined text; uploads are appended to it, so
 * whatever the student pasted or uploaded ends up in one editable place.
 *
 * @param {{
 *   value: string, onChange: (text: string) => void,
 *   onSourceLabel?: (label: string) => void,
 *   placeholder?: string, defaultTab?: 'paste'|'upload', multiple?: boolean,
 *   minHeight?: number, footer?: import('react').ReactNode,
 * }} props
 */
export default function SourceInput({
  value, onChange, onSourceLabel, placeholder = 'Paste your notes, a chapter, or lecture slides text here…',
  defaultTab = 'paste', multiple = true, minHeight = 150, footer,
}) {
  const [tab, setTab] = useState(defaultTab)
  const [files, setFiles] = useState([]) // { id, file, name, size, kind, status, progress, chars, error }
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef(null)
  const busyRef = useRef(false)
  const valueRef = useRef(value)
  valueRef.current = value

  useEffect(() => () => { releaseOcrWorker() }, [])

  // Sequential extraction (one OCR worker / PDF at a time keeps phones responsive).
  useEffect(() => {
    if (busyRef.current) return
    const next = files.find((f) => f.status === 'pending')
    if (!next) return
    busyRef.current = true
    setFiles((p) => p.map((f) => (f.id === next.id ? { ...f, status: 'extracting', progress: 0 } : f)))
    extractTextFromFile(next.file, (pr) => setFiles((p) => p.map((f) => (f.id === next.id ? { ...f, progress: pr } : f))))
      .then((text) => {
        const piece = files.length > 1 || valueRef.current.trim() ? `--- ${next.name} ---\n${text}` : text
        onChange(valueRef.current.trim() ? `${valueRef.current}\n\n${piece}` : piece)
        onSourceLabel?.(next.name)
        setFiles((p) => p.map((f) => (f.id === next.id ? { ...f, status: 'done', progress: 1, chars: text.length } : f)))
      })
      .catch((err) => setFiles((p) => p.map((f) => (f.id === next.id ? { ...f, status: 'error', error: err.message } : f))))
      .finally(() => { busyRef.current = false })
  }, [files, onChange, onSourceLabel])

  const addFiles = useCallback((list) => {
    const incoming = Array.from(list || [])
    if (!incoming.length) return
    setFiles((p) => [
      ...p,
      ...incoming.slice(0, multiple ? 20 : 1).map((file) => ({
        id: makeId(), file, name: file.name, size: file.size, kind: classifyFile(file),
        status: 'pending', progress: 0, chars: 0, error: null,
      })),
    ])
    setTab('upload')
  }, [multiple])

  const loading = files.some((f) => f.status === 'pending' || f.status === 'extracting')
  const words = wordCount(value)

  return (
    <div className="st-src">
      <div className="st-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'paste'} className={`st-tab ${tab === 'paste' ? 'is-on' : ''}`} onClick={() => setTab('paste')}>
          <Type size={14} /> Paste text
        </button>
        <button type="button" role="tab" aria-selected={tab === 'upload'} className={`st-tab ${tab === 'upload' ? 'is-on' : ''}`} onClick={() => setTab('upload')}>
          <UploadCloud size={14} /> Upload file
        </button>
      </div>

      {tab === 'upload' && (
        <>
          <input
            ref={inputRef} type="file" multiple={multiple} accept={SUPPORTED_ACCEPT} style={{ display: 'none' }}
            onChange={(e) => { addFiles(e.target.files); e.target.value = '' }}
          />
          <div
            className={`st-drop ${dragOver ? 'is-over' : ''}`} role="button" tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}
          >
            <UploadCloud size={28} strokeWidth={1.6} />
            <strong>Tap to choose, or drop files here</strong>
            <span>PDF, Word, PowerPoint slides, photos of notes or plain text · up to {MAX_FILE_MB} MB each</span>
          </div>

          {files.length > 0 && (
            <div className="st-files" aria-live="polite">
              {files.map((f) => (
                <div key={f.id} className="st-file">
                  <span className="st-file__icon" aria-hidden="true">{KIND_ICON[f.kind] || KIND_ICON.unknown}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="st-file__name">{f.name}</div>
                    {(f.status === 'pending' || f.status === 'extracting') && (
                      <>
                        <div className="st-file__meta">
                          {formatBytes(f.size)} · {f.status === 'pending' ? 'Waiting…' : f.kind === 'image' ? 'Reading text from the photo…' : f.kind === 'pptx' ? 'Reading slides…' : 'Reading the document…'}
                          {f.status === 'extracting' && f.progress > 0 ? ` ${Math.round(f.progress * 100)}%` : ''}
                        </div>
                        <div className={`st-bar ${f.status === 'extracting' && f.progress > 0 ? '' : 'is-indeterminate'}`}><i style={{ width: `${Math.max(6, f.progress * 100)}%` }} /></div>
                        {f.status === 'extracting' && <div style={{ marginTop: 8 }}><FileSkeleton lines={2} /></div>}
                      </>
                    )}
                    {f.status === 'done' && <div className="st-file__meta is-ok">✓ Added {f.chars.toLocaleString()} characters · {formatBytes(f.size)}</div>}
                    {f.status === 'error' && <div className="st-file__meta is-bad">⚠ {f.error}</div>}
                  </div>
                  <div style={{ display: 'flex' }}>
                    {f.status === 'error' && (
                      <button type="button" className="st-x" aria-label="Try again" onClick={() => setFiles((p) => p.map((x) => (x.id === f.id ? { ...x, status: 'pending', error: null, progress: 0 } : x)))}><RotateCw size={15} /></button>
                    )}
                    <button type="button" className="st-x" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}><X size={16} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {(tab === 'paste' || value.trim()) && (
        loading && !value.trim() ? (
          <div className="st-skel-card" aria-busy="true"><FileSkeleton lines={3} /></div>
        ) : (
          <textarea
            className="st-text" style={{ minHeight }} value={value} placeholder={placeholder}
            onChange={(e) => { onChange(e.target.value); onSourceLabel?.('') }}
            aria-label="Your material"
          />
        )
      )}

      <div className="st-meta">
        <span>{words ? `${words.toLocaleString()} words · ${value.length.toLocaleString()} characters` : 'Nothing added yet'}{loading ? ' · reading files…' : ''}</span>
        {value && <button type="button" onClick={() => { onChange(''); onSourceLabel?.(''); setFiles([]) }}>Clear</button>}
      </div>
      {footer}
    </div>
  )
}

/**
 * Compact "attach a file" button for chat-style tools: reads the file (with a
 * loading state) and hands the text back via onText(text, fileName).
 */
export function AttachButton({ onText, label = 'Attach file', note }) {
  const [busy, setBusy] = useState(false)
  const [pct, setPct] = useState(0)
  const [error, setError] = useState('')
  const ref = useRef(null)

  useEffect(() => () => { releaseOcrWorker() }, [])

  const pick = async (file) => {
    if (!file) return
    setBusy(true); setError(''); setPct(0)
    try {
      const text = await extractTextFromFile(file, setPct)
      onText(text, file.name)
    } catch (e) {
      setError(e.message || 'Could not read that file.')
    } finally {
      setBusy(false)
      if (ref.current) ref.current.value = ''
    }
  }

  return (
    <>
      <div className="st-attach-row">
        <input ref={ref} type="file" accept={SUPPORTED_ACCEPT} hidden onChange={(e) => pick(e.target.files?.[0])} />
        <button type="button" className="st-attach" disabled={busy} onClick={() => ref.current?.click()}>
          <Paperclip size={14} /> {busy ? `Reading file…${pct > 0 ? ` ${Math.round(pct * 100)}%` : ''}` : label}
        </button>
        {note && !busy && <span className="st-attach-note">{note}</span>}
        {busy && <span className="st-skel" style={{ width: 90, height: 10 }} aria-hidden="true" />}
      </div>
      {error && <div className="st-err" role="alert">{error}</div>}
    </>
  )
}
