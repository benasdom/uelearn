import { useEffect, useRef, useState } from 'react'
import { askTutor } from '../lib/aiConversation'
import { bumpGenerations } from '../lib/activity'
import { loadState, saveState } from '../lib/localStore'
import { getPending, trackPending } from '../lib/pendingRequests'
import { usePricing } from '../lib/pricing'
import { LEVELS } from '../lib/smartSearch'
import { Cost, Md, QuestionList, saveAsDeck } from './aiParts'
import SaveToSolutions from './SaveToSolutions'
import { AttachButton } from './SourceInput'

function restoreTutor(storageKey, initialText) {
  const saved = storageKey ? loadState(storageKey, null) : null
  if (saved && (saved.lesson || (Array.isArray(saved.qa) && saved.qa.length))) {
    // Lessons saved before the new tutor only have `qa`.
    return { topic: typeof saved.topic === 'string' ? saved.topic : initialText, lesson: saved.lesson || { sections: saved.qa.map((x) => ({ heading: x.q, body: x.a })) } }
  }
  return { topic: initialText, lesson: null }
}

/** The lesson as Markdown, for Save to Solutions. */
function lessonToMarkdown(l) {
  const block = (heading, body) => (body ? `### ${heading}\n\n${body}` : '')
  const list = (items) => (items || []).map((x) => `- ${x}`).join('\n')
  const w = l.workedExample
  return [
    block(l.title || 'Lesson', l.bigIdea),
    ...(l.sections || []).map((s) => block(s.heading, s.body)),
    block('Think of it like this', l.analogy),
    w && block('Worked example', `${w.problem}\n\n${(w.steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}${w.answer ? `\n\n**Answer:** ${w.answer}` : ''}`),
    block('Mistakes to avoid', list(l.mistakes)),
    block('Check yourself', (l.checks || []).map((c, i) => `**${i + 1}. ${c.question}**\n\n${c.answer}`).join('\n\n')),
  ].filter(Boolean).join('\n\n')
}

// `persistKey` is opt-in (solutions studio only): the last explanation is kept
// so leaving the page doesn't lose it. The Learning Hub starts fresh as before.
// `context` is material the lesson should be based on, e.g. the open solution.
export default function AITutor({ initialText = '', persistKey = '', context = '' }) {
  const storageKey = persistKey ? `tutor:${persistKey}` : null
  const restored = useRef(null)
  if (restored.current === null) restored.current = restoreTutor(storageKey, initialText)

  const [topic, setTopic] = useState(restored.current.topic)
  const [level, setLevel] = useState(() => loadState('smart-search-level', ''))
  const [status, setStatus] = useState(() => (storageKey && getPending(storageKey) ? 'loading' : restored.current.lesson ? 'done' : 'idle')) // idle | loading | done | error
  const [lesson, setLesson] = useState(restored.current.lesson)
  const [error, setError] = useState(null)
  const [note, setNote] = useState('')
  const { costs } = usePricing()
  const topRef = useRef(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Came back while an answer was still on its way — wait for it.
  useEffect(() => {
    const inflight = storageKey ? getPending(storageKey) : null
    if (!inflight) return
    inflight
      .then((saved) => { if (mountedRef.current) { setLesson(saved.lesson); setTopic(saved.topic); setStatus('done') } })
      .catch((err) => { if (mountedRef.current) { setError(err.message || 'Something went wrong. Please try again.'); setStatus('error') } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const ask = async () => {
    const trimmed = topic.trim()
    if (!trimmed) return
    setStatus('loading')
    setError(null)
    setNote('')
    // Saved on arrival even if the student has left the page by then.
    const request = askTutor(trimmed, { level, context }).then(({ lesson: result }) => {
      const saved = { topic: trimmed, lesson: result }
      if (storageKey) saveState(storageKey, saved)
      bumpGenerations()
      return saved
    })
    if (storageKey) trackPending(storageKey, request)
    try {
      const saved = await request
      if (mountedRef.current) { setLesson(saved.lesson); setStatus('done') }
    } catch (err) {
      if (mountedRef.current) {
        setError(err.message || 'Something went wrong. Please try again.')
        setStatus('error')
      }
    }
  }

  const next = (text) => {
    setTopic(text)
    topRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  const l = lesson
  return (
    <div className="hub-page" ref={topRef}>
      <p className="hub-eyebrow" style={{ marginBottom: 6 }}>AI TUTOR</p>
      <div className="hub-card">
        <textarea
          className="hub-textarea"
          placeholder="What do you want explained? e.g. 'Explain normalization in databases'"
          aria-label="What do you want explained?"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          rows={3}
        />
        <AttachButton
          label="Attach slides / notes"
          note="or paste above"
          onText={(t) => setTopic((prev) => `${prev.trim() ? `${prev.trim()}\n\n` : ''}${t.slice(0, 20_000)}${t.length > 20_000 ? '\n…' : ''}`)}
        />
        <div className="ai-foot">
          <select className="hub-select" style={{ width: 'auto' }} aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)}>
            {LEVELS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
          <Cost>{costs.assistant} credits, any length</Cost>
        </div>
        <button
          className="hub-btn"
          style={{ marginTop: 10, width: '100%' }}
          onClick={ask}
          disabled={status === 'loading' || !topic.trim()}
        >
          {status === 'loading' ? 'Preparing your lesson…' : 'Explain this'}
        </button>
        {error && <div className="hub-error" role="alert">{error}</div>}
      </div>

      {l && status !== 'loading' && (
        <div className="ai-out">
          <div className="ai-out__head">
            <h3>{l.title || 'Your lesson'}</h3>
            <SaveToSolutions title={`Tutor: ${(l.title || topic).slice(0, 60)}`} content={lessonToMarkdown(l)} modelName="ai-tutor" />
          </div>
          {l.bigIdea && <div className="hub-card is-key"><h4>The big idea</h4><Md text={l.bigIdea} /></div>}
          {(l.sections || []).map((s, i) => <div key={i} className="hub-card"><h4>{s.heading}</h4><Md text={s.body} /></div>)}
          {l.analogy && <div className="hub-card"><h4>Think of it like this</h4><Md text={l.analogy} /></div>}
          {l.workedExample && (
            <div className="hub-card">
              <h4>Worked example</h4>
              <Md text={l.workedExample.problem} />
              {l.workedExample.steps?.length > 0 && <ol className="ai-list" style={{ margin: '10px 0' }}>{l.workedExample.steps.map((s, i) => <li key={i}><Md text={s} /></li>)}</ol>}
              {l.workedExample.answer && <Md text={`**Answer:** ${l.workedExample.answer}`} />}
            </div>
          )}
          {l.mistakes?.length > 0 && <div className="hub-card is-warn"><h4>Mistakes to avoid</h4><ul className="ai-list">{l.mistakes.map((m, i) => <li key={i}><Md text={m} /></li>)}</ul></div>}
          {l.checks?.length > 0 && (
            <div className="hub-card">
              <h4>Check yourself</h4>
              <QuestionList items={l.checks} test />
              <button type="button" className="ai-chip" onClick={() => setNote(`Saved ${saveAsDeck(l.title || topic, l.checks)} cards to your Flashcards.`)}>Save these as flashcards</button>
              {note && <span role="status" style={{ marginLeft: 10, fontSize: 12, color: 'var(--hub-success)' }}>{note}</span>}
            </div>
          )}
          {l.next?.length > 0 && (
            <div>
              <p className="hub-eyebrow" style={{ margin: '4px 0 8px' }}>LEARN NEXT</p>
              <div className="ai-chips">{l.next.map((n) => <button key={n} type="button" className="ai-chip" onClick={() => next(n)}>{n}</button>)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
