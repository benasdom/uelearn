import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Award, BookOpen, CirclePlay, ClipboardCheck, FileText, History, Lightbulb, PenLine, Search, Sparkles, Trash2, X, Zap,
} from 'lucide-react'
import { useAppContext } from '../Appcontext'
import { LocalApiPath } from '../menu/authfetch'
import { groupModels } from '../lib/modelGroups'
import { loadState, saveState } from '../lib/localStore'
import { usePricing } from '../lib/pricing'
import {
  FOCUSES, LEVELS, MAX_QUERY, deleteSavedSearch, fetchSearchHistory, openSavedSearch, pendingSearch, smartSearch,
} from '../lib/smartSearch'
import { AttachButton } from './SourceInput'
import Results from './smartSearch/Results'
import './styles/hub.css'
import './styles/aiText.css'
import './styles/smartSearch.css'

const FOCUS_ICON = { auto: Sparkles, explain: Lightbulb, exam: ClipboardCheck, assignment: PenLine, research: FileText, videos: CirclePlay, books: BookOpen, scholarships: Award }

const EXAMPLES = [
  { focus: 'exam', text: 'Explain the central limit theorem and give me practice questions' },
  { focus: 'assignment', text: 'Sources for an essay on mobile money and financial inclusion in Ghana' },
  { focus: 'research', text: 'Recent studies on climate change and maize yields in West Africa' },
  { focus: 'scholarships', text: 'Fully funded master’s scholarships open to Ghanaian students' },
]

/**
 * Smart Search: one question in, an answer with sources, ranked resources,
 * images and matching past papers out.
 *
 * `embedded` is for the solution viewer: it keeps out of the address bar and
 * uses `context` (the open solution) to understand the question better.
 */
export default function SmartSearch({ embedded = false, context = '', courseName = '' }) {
  const [params, setParams] = useSearchParams()
  const savedId = embedded ? null : params.get('id')
  const { credits } = useAppContext()
  const { costs, smartSearch: rules } = usePricing()

  const [query, setQuery] = useState(() => (embedded ? (courseName ? `Best resources to master ${courseName}` : '') : params.get('q') || ''))
  const [focus, setFocus] = useState(() => (FOCUSES.some((f) => f.key === params.get('focus')) && !embedded ? params.get('focus') : 'auto'))
  const [level, setLevel] = useState(() => loadState('smart-search-level', ''))
  const [model, setModel] = useState('auto')
  const [attached, setAttached] = useState(null) // { name, text }

  const [phase, setPhase] = useState('home') // home | loading | results | error
  const [asked, setAsked] = useState(null) // the request being answered
  const [search, setSearch] = useState(null) // what came back
  const [error, setError] = useState(null)

  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const followed = useRef(null) // the promise on screen; answers to older ones are ignored
  const shownId = useRef(null)
  useEffect(() => () => { followed.current = null }, [])

  const follow = useCallback(async (promise, request) => {
    followed.current = promise
    setAsked(request)
    setError(null)
    setPhase('loading')
    try {
      const done = await promise
      if (followed.current !== promise) return
      shownId.current = done.searchId != null ? String(done.searchId) : null
      setSearch(done)
      setQuery(done.result.query || request?.query || '')
      setPhase('results')
      if (!embedded && shownId.current && shownId.current !== savedId) setParams({ id: shownId.current })
      rootRef.current?.scrollIntoView?.({ block: 'start' })
    } catch (err) {
      if (followed.current !== promise) return
      setError(err)
      setPhase('error')
    }
  }, [embedded, savedId, setParams])

  // Coming back while a search was still running: pick it up where it is.
  useEffect(() => {
    const running = pendingSearch()
    if (running && !savedId) { setQuery(running.request.query); follow(running, running.request) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The address bar decides what is open, so refresh, back and shared tabs work.
  useEffect(() => {
    if (embedded) return
    if (savedId && savedId !== shownId.current) follow(openSavedSearch(savedId), null)
    if (!savedId && shownId.current && !pendingSearch()) { shownId.current = null; setPhase('home') }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId])

  const run = (changes = {}) => {
    const request = { query, focus, level, model, context: attached?.text || context, ...changes }
    if (request.query.trim().length < 2) { inputRef.current?.focus(); return }
    saveState('smart-search-level', request.level)
    follow(smartSearch(request), request)
  }

  const startOver = (text = '') => {
    followed.current = null
    shownId.current = null
    setSearch(null)
    setError(null)
    setPhase('home')
    setQuery(text)
    if (!embedded) setParams({})
    setTimeout(() => inputRef.current?.focus(), 30)
  }

  // Asked the same way as the first time, even if it was reopened from history.
  const refresh = () => {
    const { query: q, meta = {} } = search.result
    run({ query: q, focus: meta.focus || focus, level: meta.level ?? level, refreshOf: search.searchId })
  }

  // A suggested search goes into the box; the student decides whether to pay for it.
  const suggest = (text) => {
    setQuery(text)
    inputRef.current?.focus()
    inputRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }

  const cost = costs.smartSearch
  const short = Number(credits) < cost
  const box = (
    <SearchBox
      {...{ query, setQuery, focus, setFocus, level, setLevel, model, setModel, attached, setAttached, inputRef, cost, short, credits }}
      compact={phase === 'results'}
      busy={phase === 'loading'}
      onRun={() => run()}
    />
  )

  return (
    <div className={`ss ${embedded ? 'ss--embedded' : ''}`} ref={rootRef}>
      <div className="ss-inner">
        {phase !== 'home' && (
          <button type="button" className="ss-link ss-back" onClick={() => startOver()}><ArrowLeft size={15} /> New search</button>
        )}

        {phase === 'home' && (
          <header className="ss-hero">
            <h2 className="ss-title">Smart Search</h2>
            <p className="ss-lead">Ask once. Get a clear answer, the best sources in order, and the past papers that match.</p>
          </header>
        )}

        {phase !== 'loading' && box}

        {phase === 'home' && (
          <>
            <p className="ss-price">
              Uses live web search and AI together: <strong>{cost} credits</strong>. Only {rules.partialCost} if one of them can’t answer, nothing if neither can,
              and repeating a search within {rules.replayHours} hours is free.
            </p>
            {!embedded && <Examples onPick={(x) => { setQuery(x.text); setFocus(x.focus); inputRef.current?.focus() }} />}
            <Saved onOpen={(id) => (embedded ? follow(openSavedSearch(id), null) : setParams({ id }))} />
          </>
        )}
        {phase === 'loading' && <Working request={asked} />}
        {phase === 'error' && <Problem error={error} cost={cost} onRetry={asked ? () => run(asked) : null} />}
        {phase === 'results' && search && (
          <Results key={shownId.current || search.result.meta?.generatedAt} search={search} cost={cost} onSuggest={suggest} onRefresh={refresh} />
        )}
      </div>
    </div>
  )
}

// ── The box ───────────────────────────────────────────────────────────────────

function SearchBox({ query, setQuery, focus, setFocus, level, setLevel, model, setModel, attached, setAttached, inputRef, cost, short, credits, compact, busy, onRun }) {
  const [open, setOpen] = useState(!compact)
  const models = useTextModels(open)
  const canRun = !busy && query.trim().length > 1

  // Grow with the text instead of scrolling inside a tiny box.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [query, inputRef])

  return (
    <form className={`ss-box ${compact ? 'is-compact' : ''}`} onSubmit={(e) => { e.preventDefault(); if (canRun && !short) onRun() }}>
      <div className="ss-box__row">
        <Search size={20} aria-hidden="true" className="ss-box__icon" />
        <textarea
          ref={inputRef}
          className="ss-box__input"
          rows={1}
          maxLength={MAX_QUERY}
          aria-label="What do you want to find?"
          placeholder="What do you need? A topic, a course code, a whole assignment question…"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (canRun && !short) onRun() } }}
        />
        {query && <button type="button" className="ss-icon-btn" aria-label="Clear" onClick={() => { setQuery(''); inputRef.current?.focus() }}><X size={16} /></button>}
      </div>

      {open && (
        <>
          <div className="ss-chips" role="radiogroup" aria-label="What is it for?">
            {FOCUSES.map(({ key, label, hint }) => {
              const Icon = FOCUS_ICON[key]
              return (
                <button key={key} type="button" role="radio" aria-checked={focus === key} title={hint} className={`ss-chip ${focus === key ? 'is-on' : ''}`} onClick={() => setFocus(key)}>
                  <Icon size={14} aria-hidden="true" /> {label}
                </button>
              )
            })}
          </div>
          <div className="ss-box__foot">
            <label className="ss-select">
              <span className="ss-sr">Level</span>
              <select value={level} onChange={(e) => setLevel(e.target.value)}>
                {LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
              </select>
            </label>
            <label className="ss-select">
              <span className="ss-sr">AI model</span>
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="auto">Best AI (auto)</option>
                {models.map(([name, value]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            {attached ? (
              <span className="ss-attached"><FileText size={13} /> {attached.name}
                <button type="button" className="ss-icon-btn" aria-label={`Remove ${attached.name}`} onClick={() => setAttached(null)}><X size={13} /></button>
              </span>
            ) : (
              <AttachButton label="Attach question or notes" note="" onText={(text, name) => setAttached({ name: name || 'Your notes', text: text.slice(0, 2000) })} />
            )}
            {short ? (
              <Link className="ss-go" to="/payment" target="_blank" rel="noopener noreferrer"><Zap size={15} /> Top up to search</Link>
            ) : (
              <button type="submit" className="ss-go" disabled={!canRun}>Search <span className="ss-go__cost"><Zap size={12} /> {cost}</span></button>
            )}
          </div>
          {short && <p className="ss-short" role="status">You have {Number(credits) || 0} credits. Smart Search needs {cost}. Saved searches below are always free to open.</p>}
        </>
      )}
    </form>
  )
}

// The model list is only fetched once the options are open, and only once.
let modelsCache = null
function useTextModels(wanted) {
  const [models, setModels] = useState(modelsCache || [])
  useEffect(() => {
    if (!wanted || modelsCache) return undefined
    let live = true
    fetch(`${LocalApiPath}/api/files/models`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((all) => {
        const text = groupModels(Object.entries(all || {})).find((s) => s.kind === 'text')?.items || []
        modelsCache = text.filter(([, value]) => value !== 'auto')
        if (live) setModels(modelsCache)
      })
      .catch(() => { /* "auto" is always there */ })
    return () => { live = false }
  }, [wanted])
  return models
}

// ── Home extras ───────────────────────────────────────────────────────────────

function Examples({ onPick }) {
  return (
    <section className="ss-section" aria-label="Examples">
      <h3 className="ss-h">Try one of these</h3>
      <div className="ss-examples">
        {EXAMPLES.map((x) => {
          const Icon = FOCUS_ICON[x.focus]
          return (
            <button key={x.text} type="button" className="ss-example" onClick={() => onPick(x)}>
              <Icon size={18} aria-hidden="true" /> <span>{x.text}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

const ago = (iso) => {
  // The server writes UTC without saying so.
  const s = (Date.now() - new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`).getTime()) / 1000
  if (!Number.isFinite(s)) return ''
  if (s < 90) return 'just now'
  if (s < 5400) return `${Math.round(s / 60)} min ago`
  if (s < 129600) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} days ago`
}

function Saved({ onOpen }) {
  const [state, setState] = useState({ items: null, hasNext: false, page: 1 })
  const load = useCallback((page) => {
    fetchSearchHistory({ page })
      .then(({ items, hasNext }) => setState((s) => ({ items: page === 1 ? items : [...(s.items || []), ...items], hasNext, page })))
      .catch(() => setState((s) => ({ ...s, items: s.items || [] })))
  }, [])
  useEffect(() => { load(1) }, [load])

  const remove = async (item) => {
    if (!window.confirm(`Delete “${item.query}” from your searches?`)) return
    try {
      await deleteSavedSearch(item.id)
      setState((s) => ({ ...s, items: s.items.filter((x) => x.id !== item.id) }))
    } catch { /* still there; they can try again */ }
  }

  if (!state.items?.length) return null
  return (
    <section className="ss-section" aria-label="Your searches">
      <h3 className="ss-h"><History size={15} aria-hidden="true" /> Your searches <span className="ss-dim">free to reopen</span></h3>
      <ul className="ss-saved">
        {state.items.map((item) => (
          <li key={item.id}>
            <button type="button" className="ss-saved__open" onClick={() => onOpen(item.id)}>
              <Thumb src={item.thumbnail} />
              <span className="ss-saved__text">
                <span className="ss-saved__query">{item.query}</span>
                <span className="ss-dim">{[item.intentLabel, `${item.optionCount} sources`, ago(item.dateCreated)].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
            <button type="button" className="ss-icon-btn" aria-label={`Delete ${item.query}`} onClick={() => remove(item)}><Trash2 size={15} /></button>
          </li>
        ))}
      </ul>
      {state.hasNext && <button type="button" className="ss-link" onClick={() => load(state.page + 1)}>Show older</button>}
    </section>
  )
}

function Thumb({ src }) {
  const [broken, setBroken] = useState(false)
  if (!src || broken) return <span className="ss-saved__thumb"><Search size={16} aria-hidden="true" /></span>
  return <img className="ss-saved__thumb" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
}

// ── While it works ────────────────────────────────────────────────────────────

const STEPS = [
  'Reading your request and fixing any typos',
  'Searching scholarly papers, lessons, books and the web',
  'Matching your past papers',
  'Ranking everything and writing your answer',
]

function Working({ request }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="ss-working" role="status">
      <div className="ss-orbit" aria-hidden="true"><i /><i /><i /></div>
      <p className="ss-working__title">{request?.query ? `Working on “${request.query}”` : 'Opening your saved search'}</p>
      {request && (
        <>
          <ul className="ss-steps">{STEPS.map((s, i) => <li key={s} style={{ '--i': i }}>{s}</li>)}</ul>
          <p className="ss-dim">
            {seconds < 45 ? 'Usually takes under a minute.' : 'Taking longer than usual, still going.'} You can leave this page: the result is saved to your searches.
          </p>
        </>
      )}
    </div>
  )
}

function Problem({ error, cost, onRetry }) {
  const poor = error?.code === 'INSUFFICIENT_CREDITS'
  return (
    <div className="ss-card ss-problem" role="alert">
      <h3>{poor ? 'Not enough credits' : error?.status === 404 ? 'That search is no longer here' : 'That didn’t work'}</h3>
      <p>{poor ? `Smart Search needs ${error.body?.error?.required ?? cost} credits and you have ${error.body?.error?.balance ?? 0}. Browsing past papers is still free.` : error?.message || 'Please try again.'}</p>
      <div className="ss-actions">
        {poor
          ? <Link className="ss-go" to="/payment" target="_blank" rel="noopener noreferrer"><Zap size={15} /> Top up</Link>
          : onRetry && <button type="button" className="ss-go" onClick={onRetry}>Try again</button>}
      </div>
    </div>
  )
}
