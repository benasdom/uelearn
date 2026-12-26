import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, CalendarPlus, Check, Copy, FolderOpen, Info, Layers, ListChecks, MessagesSquare, RefreshCw, Search, Square, Volume2, Zap,
} from 'lucide-react'
import { copyText, markdownToText, plainCitations } from '../../lib/safeHtml'
import { loadState, makeId, saveState } from '../../lib/localStore'
import { useTextToSpeech } from '../../lib/textToSpeech'
import { usePricing } from '../../lib/pricing'
import { Md, QuestionList, saveAsDeck } from '../aiParts'
import ChatInterface from '../ChatInterface'
import OptionCard from './OptionCard'

const TYPE_PLURAL = { paper: 'Papers', book: 'Books', video: 'Videos', course: 'Courses', notes: 'Notes', article: 'Articles', scholarship: 'Scholarships', tool: 'Tools' }
const SORTS = {
  priority: { label: 'Best first', by: (a, b) => a.priority - b.priority },
  newest: { label: 'Newest first', by: (a, b) => (b.year || 0) - (a.year || 0) || a.priority - b.priority },
  cited: { label: 'Most cited', by: (a, b) => (b.citedBy || 0) - (a.citedBy || 0) || a.priority - b.priority },
}
const FIRST_PAGE = 8
const CONFIDENCE = { high: 'Well supported by the sources below', medium: 'Partly supported: check the sources', low: 'Little evidence found: treat with care' }

// How far to trust the answer, in words that are true for how it was made.
function trustNote(answer, sourceCount) {
  if (answer.provider === 'google') return { level: 'medium', text: 'Quick answer from Google' }
  if (!sourceCount) return { level: 'low', text: 'From AI knowledge, not checked against live sources' }
  return { level: answer.confidence, text: CONFIDENCE[answer.confidence] }
}

// A citation in the answer, or in a question's answer, was pressed.
const citePressed = (onCite) => (e) => {
  const cite = e.target.closest?.('[data-cite]')
  if (cite) onCite(Number(cite.dataset.cite))
}

export default function Results({ search, cost, onSuggest, onRefresh }) {
  const { result: r, creditsCharged, refreshCost, replayed, searchId } = search
  const [toast, setToast] = useState('')
  const rootRef = useRef(null)
  const toastTimer = useRef(null)

  const say = (text) => {
    clearTimeout(toastTimer.current)
    setToast(text)
    toastTimer.current = setTimeout(() => setToast(''), 3500)
  }

  // A citation in the answer jumps to that source and marks it for a moment.
  const [target, setTarget] = useState(null)
  const jumpTo = (priority) => {
    setTarget({ priority, at: Date.now() })
    requestAnimationFrame(() => requestAnimationFrame(() => {
      rootRef.current?.querySelector(`[data-option="${priority}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }))
  }

  const understood = r.understanding || {}
  const pairs = [...(r.practice || []), ...(r.anticipated || [])]

  return (
    <div className="ss-results" ref={rootRef}>
      <Understood query={r.query} understood={understood} notices={r.notices} services={r.services} creditsCharged={creditsCharged} replayed={replayed} refreshCost={refreshCost ?? cost} onRefresh={onRefresh} />

      <div className="ss-main">
        {r.answer && <Answer r={r} pairs={pairs} onCite={jumpTo} say={say} />}
        <Options options={r.options || []} target={target} say={say} />
        <Questions title="You may also ask" items={r.anticipated} sources={r.options?.length} onCite={jumpTo} />
        <Questions title="Test yourself" items={r.practice} sources={r.options?.length} onCite={jumpTo} test />
        <AskMore r={r} searchId={searchId} />
      </div>

      <aside className="ss-side">
        <Images images={r.images} />
        <PastPapers folders={r.pastPapers} />
        <StudyPlan steps={r.studyPlan} topic={r.query} onCite={jumpTo} say={say} />
        <FollowUps items={r.followUps} onPick={onSuggest} cost={cost} />
      </aside>

      <div className="ss-toast" role="status" data-on={toast ? '' : undefined}>{toast}</div>
    </div>
  )
}

// ── What we understood ────────────────────────────────────────────────────────

function Understood({ query, understood, notices, services = {}, creditsCharged, replayed, refreshCost, onRefresh }) {
  const courses = (understood.courses || []).slice(0, 3)
  const half = !(services.serp && services.ai) // one of the two services was down
  return (
    <header className="ss-understood">
      {/* The improved request; the student's own words are in the box above. */}
      <h2>{understood.enhancedQuery || query}</h2>
      {understood.summary && <p>{understood.summary}</p>}
      <div className="ss-tags">
        {understood.intentLabel && <span className="ss-tag">{understood.intentLabel}</span>}
        {courses.map((c) => <span key={c.code} className="ss-tag">{c.code}{c.title ? `: ${c.title}` : ''}</span>)}
        {(understood.corrections || []).slice(0, 2).map((c) => <span key={c} className="ss-tag ss-tag--soft">Fixed: {c}</span>)}
        <span className="ss-tag ss-tag--cost"><Zap size={12} aria-hidden="true" /> {replayed ? 'From your saved searches, free' : `${creditsCharged} credits used`}</span>
        {(replayed || half) && <button type="button" className="ss-link" onClick={onRefresh}><RefreshCw size={13} /> {half ? 'Try again for the full result' : 'Search again'}: {refreshCost} credits</button>}
      </div>
      {(notices || []).map((n) => <p key={n.code} className="ss-notice"><Info size={15} aria-hidden="true" /> {n.message}</p>)}
    </header>
  )
}

// ── The answer ────────────────────────────────────────────────────────────────

function Answer({ r, pairs, onCite, say }) {
  const { answer } = r
  const navigate = useNavigate()
  const tts = useTextToSpeech()
  const [copied, setCopied] = useState(false)
  const sources = r.options?.length || 0
  const points = answer.keyPoints || []
  const text = () => [markdownToText(answer.markdown), points.length ? `Key points\n${points.map((p) => `• ${markdownToText(p)}`).join('\n')}` : ''].filter(Boolean).join('\n\n')

  const copy = async () => {
    const list = (r.options || []).map((o) => `[${o.priority}] ${o.title}. ${o.url}`).join('\n')
    if (await copyText(`${markdownToText(answer.markdown, { citations: true })}${list ? `\n\nSources\n${list}` : ''}`)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } else say('Your browser blocked copying.')
  }
  const quiz = () => navigate('/dashboard/hub', { state: { tool: 'ai-generator', seed: { text: `${text()}\n\n${pairs.map((p) => `${p.question} ${p.answer}`).join('\n')}`, label: r.query } } })
  const cards = () => say(`Made a deck of ${saveAsDeck(r.query, pairs)} cards. Find it under Learning Hub, Flashcards.`)
  const onClick = citePressed(onCite)
  const trust = trustNote(answer, sources)

  return (
    <section className="ss-card ss-answer" aria-label="Answer">
      <Md text={answer.markdown} citations={sources} onClick={onClick} />
      {points.length > 0 && (
        <div className="ss-points">
          <h3 className="ss-h">Key points</h3>
          <ul onClick={onClick}>{points.map((p) => <li key={p}><Md text={p} citations={sources} /></li>)}</ul>
        </div>
      )}
      {answer.gaps && <p className="ss-notice"><Info size={15} aria-hidden="true" /> {answer.gaps}</p>}
      <div className="ss-actions">
        <button type="button" className="ss-act" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</button>
        {tts.supported && (tts.speakingId === 'answer'
          ? <button type="button" className="ss-act" onClick={tts.stop}><Square size={13} /> Stop</button>
          : <button type="button" className="ss-act" onClick={() => tts.speak('answer', text())}><Volume2 size={14} /> Listen</button>)}
        <button type="button" className="ss-act" onClick={quiz}><ListChecks size={14} /> Make a quiz</button>
        {pairs.length > 1 && <button type="button" className="ss-act" onClick={cards}><Layers size={14} /> Save as flashcards</button>}
        <span className={`ss-confidence is-${trust.level}`}>
          {answer.sourceUrl ? <a href={answer.sourceUrl} target="_blank" rel="noopener noreferrer">{trust.text}</a> : trust.text}
        </span>
      </div>
    </section>
  )
}

// ── Ranked resources ──────────────────────────────────────────────────────────

function Options({ options, target, say }) {
  const [type, setType] = useState('all')
  const [sort, setSort] = useState('priority')
  const [all, setAll] = useState(false)
  const types = useMemo(() => {
    const counts = {}
    options.forEach((o) => { counts[o.type] = (counts[o.type] || 0) + 1 })
    return Object.entries(counts).sort((a, b) => b[1] - a[1])
  }, [options])
  const sorts = Object.keys(SORTS).filter((k) => k === 'priority' || options.filter((o) => (k === 'newest' ? o.year : o.citedBy)).length > 1)

  // A cited source must be on screen even if a filter had hidden it.
  const wanted = target?.priority
  const [seen, setSeen] = useState(null)
  if (target && seen !== target.at) {
    setSeen(target.at)
    setType('all')
    setSort('priority')
    if (wanted > FIRST_PAGE) setAll(true)
  }

  if (!options.length) return null
  const list = options.filter((o) => type === 'all' || o.type === type).sort(SORTS[sort].by)
  const shown = all ? list : list.slice(0, FIRST_PAGE)

  return (
    <section className="ss-sources" aria-label="Sources">
      <div className="ss-options__head">
        <h3 className="ss-h">Best sources <span className="ss-dim">in order of usefulness</span></h3>
        {sorts.length > 1 && (
          <label className="ss-select"><span className="ss-sr">Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>{sorts.map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}</select>
          </label>
        )}
      </div>
      {types.length > 1 && (
        <div className="ss-chips" role="group" aria-label="Show only">
          <button type="button" className={`ss-chip ${type === 'all' ? 'is-on' : ''}`} aria-pressed={type === 'all'} onClick={() => setType('all')}>All {options.length}</button>
          {types.map(([t, n]) => (
            <button key={t} type="button" className={`ss-chip ${type === t ? 'is-on' : ''}`} aria-pressed={type === t} onClick={() => setType(t)}>{TYPE_PLURAL[t] || t} {n}</button>
          ))}
        </div>
      )}
      <ol className="ss-options">
        {shown.map((o) => <OptionCard key={o.id} option={o} flash={wanted === o.priority ? target.at : 0} say={say} />)}
      </ol>
      {list.length > shown.length && <button type="button" className="ss-more" onClick={() => setAll(true)}>Show {list.length - shown.length} more</button>}
    </section>
  )
}

// ── Side column ───────────────────────────────────────────────────────────────

function Images({ images = [] }) {
  const [broken, setBroken] = useState(() => new Set())
  const good = images.filter((i) => (i.thumbnail || i.original) && !broken.has(i.id)).slice(0, 6)
  if (!good.length) return null
  return (
    <section className="ss-card ss-pics" aria-label="Images">
      <h3 className="ss-h">Images</h3>
      <div className="ss-images">
        {good.map((i) => (
          <a key={i.id} href={i.sourceUrl || i.original} target="_blank" rel="noopener noreferrer" title={i.title}>
            <img src={i.thumbnail || i.original} alt={i.title || ''} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((b) => new Set(b).add(i.id))} />
            <span>{i.source}</span>
          </a>
        ))}
      </div>
    </section>
  )
}

function PastPapers({ folders = [] }) {
  const navigate = useNavigate()
  if (!folders.length) return null
  return (
    <section className="ss-card ss-papers" aria-label="Past papers">
      <h3 className="ss-h"><FolderOpen size={15} aria-hidden="true" /> Past papers on UE Learn</h3>
      <ul>
        {folders.map((f) => (
          <li key={f.folderPath}>
            <button type="button" onClick={() => navigate('/dashboard', { state: { openFolder: f } })}>
              <span className="ss-papers__name">{f.courseName}</span>
              <span className="ss-dim">{f.paperCount} paper{f.paperCount === 1 ? '' : 's'}{f.examYears?.length ? `, ${years(f.examYears)}` : ''}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

const years = (list) => {
  const n = list.map((y) => parseInt(y, 10)).filter(Boolean).sort((a, b) => a - b)
  if (!n.length) return list.slice(0, 3).join(', ')
  return n[0] === n[n.length - 1] ? String(n[0]) : `${n[0]} to ${n[n.length - 1]}`
}

function StudyPlan({ steps = [], topic, onCite, say }) {
  const [added, setAdded] = useState(false)
  if (!steps.length) return null
  const total = steps.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0)
  const plan = () => {
    const items = steps.map((s) => ({ id: makeId(), title: `${s.title} (${topic.slice(0, 50)})`, remindAt: null, done: false, createdAt: Date.now() }))
    saveState('planner-items', [...loadState('planner-items', []), ...items])
    setAdded(true)
    say(`Added ${items.length} steps to your Planner.`)
  }
  return (
    <section className="ss-card ss-steps-card" aria-label="Study plan">
      <h3 className="ss-h">Study plan {total > 0 && <span className="ss-dim">about {total} min</span>}</h3>
      <ol className="ss-plan">
        {steps.map((s, i) => (
          <li key={s.title + i}>
            <strong>{s.title}</strong>
            {s.minutes ? <span className="ss-dim"> {s.minutes} min</span> : null}
            {s.detail && <p>{s.detail}</p>}
            {(s.sources || []).map((n) => <button key={n} type="button" className="ai-cite" aria-label={`Go to source ${n}`} onClick={() => onCite(n)}>{n}</button>)}
          </li>
        ))}
      </ol>
      <button type="button" className="ss-act" onClick={plan} disabled={added}>{added ? <Check size={14} /> : <CalendarPlus size={14} />} {added ? 'In your Planner' : 'Add to Planner'}</button>
    </section>
  )
}

function FollowUps({ items = [], onPick, cost }) {
  if (!items.length) return null
  return (
    <section className="ss-card ss-next-card" aria-label="Search next">
      <h3 className="ss-h">Search next <span className="ss-dim">{cost} credits each</span></h3>
      <ul className="ss-next">
        {items.map((t) => <li key={t}><button type="button" onClick={() => onPick(t)}><Search size={14} aria-hidden="true" /> {t}</button></li>)}
      </ul>
    </section>
  )
}

// ── Questions and chat ────────────────────────────────────────────────────────

function Questions({ title, items = [], test, sources = 0, onCite }) {
  if (!items.length) return null
  return (
    <section className="ss-card ss-questions" aria-label={title} onClick={citePressed(onCite)}>
      <h3 className="ss-h">{title}</h3>
      <QuestionList items={items} test={test} citations={sources} />
    </section>
  )
}

function AskMore({ r, searchId }) {
  const [open, setOpen] = useState(false)
  const { costs } = usePricing()
  const context = useMemo(() => [
    `The student searched for: ${r.query}`,
    r.answer && `Answer they were given:\n${plainCitations(r.answer.markdown)}`,
    r.options?.length && `Sources, by number:\n${r.options.slice(0, 12).map((o) => `[${o.priority}] ${o.title} (${o.source || o.domain || ''}${o.year ? `, ${o.year}` : ''}): ${o.snippet || ''}`).join('\n')}`,
  ].filter(Boolean).join('\n\n').slice(0, 11_000), [r])
  return (
    <section className="ss-card ss-ask" aria-label="Ask about these results">
      {open ? <ChatInterface context={context} saveTitle={`Search chat: ${r.query.slice(0, 60)}`} persistKey={`search:${searchId || r.query}`} /> : (
        <button type="button" className="ss-ask__open" onClick={() => setOpen(true)}>
          <MessagesSquare size={18} aria-hidden="true" />
          <span><strong>Not quite it?</strong> Chat about this answer and its sources. {costs.assistant} credits a message.</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  )
}
