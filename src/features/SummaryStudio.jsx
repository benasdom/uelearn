import { useEffect, useRef, useState } from 'react'
import { summarise } from '../lib/aiConversation'
import { bumpGenerations } from '../lib/activity'
import { loadState, saveState } from '../lib/localStore'
import { getPending, trackPending } from '../lib/pendingRequests'
import { usePricing } from '../lib/pricing'
import { Cost, Md, QuestionList, saveAsDeck } from './aiParts'
import SaveToSolutions from './SaveToSolutions'
import { AttachButton } from './SourceInput'

const MAX_TEXT = 24_000 // what the server reads in one request

function summaryToMarkdown(s) {
  return [
    `### ${s.title || 'Summary'}`, s.overview,
    ...(s.sections || []).map((x) => `### ${x.heading}\n\n${(x.points || []).map((p) => `- ${p}`).join('\n')}`),
    s.keyTerms?.length && `### Key terms\n\n${s.keyTerms.map((t) => `- **${t.term}:** ${t.meaning}`).join('\n')}`,
    s.likelyQuestions?.length && `### Likely exam questions\n\n${s.likelyQuestions.map((q, i) => `**${i + 1}. ${q.question}**\n\n${q.answer}`).join('\n\n')}`,
  ].filter(Boolean).join('\n\n')
}

/** Turns notes, slides or a solution into revision notes: summary, key terms, likely exam questions. */
export default function SummaryStudio({ initialText = '', persistKey = '' }) {
  const storageKey = persistKey ? `summary:${persistKey}` : null
  const [text, setText] = useState(initialText)
  const [result, setResult] = useState(() => (storageKey ? loadState(storageKey, null) : null))
  const [busy, setBusy] = useState(() => !!(storageKey && getPending(storageKey)))
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const { costs } = usePricing()
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  const follow = async (request) => {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const done = await request
      if (live.current) setResult(done)
    } catch (err) {
      if (live.current) setError(err.message || 'Could not summarise this. Please try again.')
    } finally {
      if (live.current) setBusy(false)
    }
  }
  useEffect(() => {
    const running = storageKey && getPending(storageKey)
    if (running) follow(running)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const run = () => {
    const request = summarise(text.trim().slice(0, MAX_TEXT)).then((s) => {
      if (storageKey) saveState(storageKey, s)
      bumpGenerations()
      return s
    })
    if (storageKey) trackPending(storageKey, request)
    follow(request)
  }

  const s = result
  const cards = s ? [...(s.keyTerms || []).map((t) => ({ question: `What is ${t.term}?`, answer: t.meaning })), ...(s.likelyQuestions || [])] : []
  return (
    <div className="hub-page">
      <p className="hub-eyebrow" style={{ marginBottom: 6 }}>REVISION NOTES</p>
      <div className="hub-card">
        <textarea className="hub-textarea" rows={5} aria-label="Material to summarise" placeholder="Paste a chapter, lecture notes or slides text…" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="ai-foot">
          <AttachButton label="Attach slides / notes" note="PDF, Word, PowerPoint or photo" onText={(t) => setText((prev) => (prev.trim() ? `${prev.trim()}\n\n${t}` : t))} />
          <Cost>{costs.assistant} credits, any length</Cost>
        </div>
        {text.length > MAX_TEXT && <p style={{ marginTop: 8, fontSize: 12, color: 'var(--hub-text-muted)' }}>Long material: the first {MAX_TEXT.toLocaleString()} of {text.length.toLocaleString()} characters will be used. Summarise the rest separately.</p>}
        <button className="hub-btn" style={{ marginTop: 10, width: '100%' }} onClick={run} disabled={busy || text.trim().length < 40}>{busy ? 'Making your notes…' : 'Make revision notes'}</button>
        {error && <div className="hub-error" role="alert">{error}</div>}
      </div>

      {s && !busy && (
        <div className="ai-out">
          <div className="ai-out__head">
            <h3>{s.title || 'Revision notes'}</h3>
            <SaveToSolutions title={`Notes: ${(s.title || 'summary').slice(0, 60)}`} content={summaryToMarkdown(s)} modelName="ai-summary" />
          </div>
          {s.overview && <div className="hub-card is-key"><h4>In short</h4><Md text={s.overview} /></div>}
          {(s.sections || []).map((x, i) => <div key={i} className="hub-card"><h4>{x.heading}</h4><ul className="ai-list">{(x.points || []).map((p, k) => <li key={k}><Md text={p} /></li>)}</ul></div>)}
          {s.keyTerms?.length > 0 && <div className="hub-card"><h4>Key terms</h4><dl className="ai-terms">{s.keyTerms.map((t) => <div key={t.term}><dt>{t.term}</dt><dd><Md text={t.meaning} /></dd></div>)}</dl></div>}
          {s.likelyQuestions?.length > 0 && <div className="hub-card"><h4>Likely exam questions</h4><QuestionList items={s.likelyQuestions} test /></div>}
          {cards.length > 0 && (
            <div className="ai-foot">
              <button type="button" className="ai-chip" onClick={() => setNote(`Saved ${saveAsDeck(s.title || 'Revision notes', cards)} cards to your Flashcards.`)}>Save {cards.length} flashcards from this</button>
              {note && <span role="status" style={{ fontSize: 12, color: 'var(--hub-success)' }}>{note}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
