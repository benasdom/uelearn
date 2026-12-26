// Small pieces shared by every AI screen, so answers look and behave the same
// in Smart Search, the tutor, chat, summaries and podcasts.

import { useMemo } from 'react'
import { Zap } from 'lucide-react'
import { loadState, makeId, saveState } from '../lib/localStore'
import { markdownToText, renderMarkdown } from '../lib/safeHtml'
import { initialCardState } from '../lib/spacedRepetition'
import './styles/aiText.css'

/** An AI answer, as safe formatted text. `citations` = how many numbered sources [^n] may point to. */
export function Md({ text, citations = 0, className = '', ...rest }) {
  const html = useMemo(() => renderMarkdown(text, { citations }), [text, citations])
  return <div className={`ai-md ${className}`} {...rest} dangerouslySetInnerHTML={{ __html: html }} />
}

/** "⚡ 10 credits a message" */
export function Cost({ children }) {
  return <span className="ai-cost"><Zap size={12} aria-hidden="true" /> {children}</span>
}

/** Questions that open to show their answer. `test` numbers them and says "Show answer". */
export function QuestionList({ items = [], test = false, citations = 0 }) {
  return items.map((x, i) => (
    <details key={x.question + i} className="ai-qa">
      <summary><Md text={test ? `**${i + 1}.** ${x.question}` : x.question} />{test && <em>Show answer</em>}</summary>
      <Md text={x.answer} citations={citations} />
      {x.url && <a href={x.url} target="_blank" rel="noopener noreferrer">Read more</a>}
    </details>
  ))
}

/** Saves { question, answer } pairs as a flashcard deck on this device. Free. Returns how many cards. */
export function saveAsDeck(name, pairs) {
  const cards = pairs.map((p) => ({ id: makeId(), front: markdownToText(p.question), back: markdownToText(p.answer), srs: initialCardState() }))
  saveState('flashcard-decks', [{ id: makeId(), name: name.slice(0, 80), cards, source: 'ai' }, ...loadState('flashcard-decks', [])])
  return cards.length
}
