import { useEffect, useRef, useState } from 'react'
import { askChat } from '../lib/aiConversation'
import { bumpGenerations } from '../lib/activity'
import { loadState, saveState, removeState } from '../lib/localStore'
import { getPending, trackPending } from '../lib/pendingRequests'
import { usePricing } from '../lib/pricing'
import { copyText } from '../lib/safeHtml'
import { Cost, Md } from './aiParts'
import SaveToSolutions from './SaveToSolutions'
import { AttachButton } from './SourceInput'

const MAX_SAVED_MESSAGES = 80

const isMsg = (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
const capped = (list) => list.slice(-MAX_SAVED_MESSAGES)

// Rebuilds a saved conversation. A trailing user message with no reply means the
// student left before the answer arrived (and it isn't still on its way), so
// it goes back into the box to be sent again rather than hanging unanswered.
function restoreChat(storageKey) {
  if (!storageKey) return { messages: [], draft: '' }
  const saved = loadState(storageKey, [])
  const list = Array.isArray(saved) ? saved.filter(isMsg) : []
  const last = list[list.length - 1]
  if (last && last.role === 'user' && !getPending(storageKey)) {
    return { messages: list.slice(0, -1), draft: last.content }
  }
  return { messages: list, draft: '' }
}

// `persistKey` is opt-in: screens tied to one solution or one search pass it so
// the conversation survives leaving the page; the general Learning Hub doesn't,
// and keeps its original start-fresh behaviour.
export default function ChatInterface({ context = '', saveTitle = 'AI chat transcript', persistKey = '' }) {
  const storageKey = persistKey ? `chat:${persistKey}` : null
  const restored = useRef(null)
  if (restored.current === null) restored.current = restoreChat(storageKey)

  const [messages, setMessages] = useState(restored.current.messages) // { role: 'user'|'assistant', content, followUps? }
  const [draft, setDraft] = useState(restored.current.draft)
  const [sending, setSending] = useState(() => !!(storageKey && getPending(storageKey)))
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(-1)
  const { costs } = usePricing()
  const boxRef = useRef(null)
  const lastRef = useRef(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Keep the conversation on the device.
  useEffect(() => {
    if (storageKey) saveState(storageKey, capped(messages))
  }, [storageKey, messages])

  // We came back while a reply was still on its way — wait for it.
  useEffect(() => {
    const inflight = storageKey ? getPending(storageKey) : null
    if (!inflight) return
    inflight
      .then((done) => { if (mountedRef.current) setMessages(done) })
      .catch((err) => { if (mountedRef.current) setError(err.message || 'Could not get a reply. Please try again.') })
      .finally(() => { if (mountedRef.current) setSending(false) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const clearChat = () => {
    if (!window.confirm('Clear this conversation? This can’t be undone.')) return
    setMessages([])
    setError(null)
    if (storageKey) removeState(storageKey)
  }

  // Bring the newest message into view — but only once there is a conversation,
  // so opening a chat inside a longer page doesn't make the page jump.
  useEffect(() => {
    if (messages.length || sending) lastRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }, [messages, sending])

  const send = async () => {
    const text = draft.trim()
    if (!text || sending) return
    const before = messages
    const next = [...messages, { role: 'user', content: text }]
    setMessages(next)
    setDraft('')
    setSending(true)
    setError(null)
    // The reply is saved the moment it arrives, even if the student has left the
    // page by then — it's been paid for, so it shouldn't vanish with the screen.
    const request = askChat(next, { context }).then(({ reply, followUps }) => {
      const done = [...next, { role: 'assistant', content: reply, followUps }]
      if (storageKey) saveState(storageKey, capped(done))
      bumpGenerations()
      return done
    })
    if (storageKey) trackPending(storageKey, request)
    try {
      const done = await request
      if (mountedRef.current) setMessages(done)
    } catch (err) {
      if (mountedRef.current) {
        // Nothing was charged; put their words back so they can just press Send again.
        setMessages(before)
        setDraft(text)
        setError(err.message || 'Could not get a reply. Please try again.')
      }
    } finally {
      if (mountedRef.current) setSending(false)
    }
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  const copy = async (i, text) => {
    if (await copyText(text)) { setCopied(i); setTimeout(() => setCopied(-1), 1800) }
  }

  const transcript = messages.map((m) => `**${m.role === 'user' ? 'You' : 'Tutor'}:** ${m.content}`).join('\n\n')
  const last = messages[messages.length - 1]
  const suggestions = !sending && last?.role === 'assistant' ? last.followUps || [] : []

  return (
    <div className="hub-page hub-page--chat">
      <div className="ai-foot" style={{ margin: '0 0 8px' }}>
        <p className="hub-eyebrow">AI CHAT</p>
        {messages.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            {storageKey && (
              <button type="button" className="hub-btn hub-btn-ghost" onClick={clearChat}>Clear chat</button>
            )}
            <SaveToSolutions title={saveTitle} content={transcript} modelName="ai-chat" />
          </div>
        )}
      </div>

      <div className="hub-chat-scroll" aria-live="polite">
        {messages.length === 0 && (
          <div className="hub-empty">Ask anything about your course — this stays a normal conversation, so you can follow up.</div>
        )}
        {messages.map((m, i) => (
          <div key={i} ref={i === messages.length - 1 && !sending ? lastRef : null} className={`hub-chat-bubble hub-chat-bubble--${m.role}`}>
            {m.role === 'assistant' ? (
              <>
                <Md text={m.content} />
                <button type="button" className="hub-chat-copy" onClick={() => copy(i, m.content)}>{copied === i ? 'Copied' : 'Copy'}</button>
              </>
            ) : m.content}
          </div>
        ))}
        {sending && (
          <div ref={lastRef} className="hub-chat-bubble hub-chat-bubble--assistant hub-chat-bubble--typing" role="status" aria-label="Writing a reply"><i /><i /><i /></div>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="ai-chips" style={{ marginTop: 10 }}>
          {suggestions.map((s) => <button key={s} type="button" className="ai-chip" onClick={() => { setDraft(s); boxRef.current?.focus() }}>{s}</button>)}
        </div>
      )}

      {error && <div className="hub-error" role="alert">{error}</div>}

      <div className="hub-chat-input-row">
        <textarea
          ref={boxRef}
          className="hub-textarea"
          placeholder="Type a message…"
          aria-label="Your message"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
        />
        <button className="hub-btn" onClick={send} disabled={sending || !draft.trim()}>Send</button>
      </div>
      <div className="ai-foot">
        <AttachButton
          label="Attach file"
          note="adds its text to your message"
          onText={(t) => setDraft((prev) => `${prev.trim() ? `${prev.trim()}\n\n` : ''}${t.slice(0, 7000)}${t.length > 7000 ? '\n…' : ''}`)}
        />
        <Cost>{costs.assistant} credits a message</Cost>
      </div>
    </div>
  )
}
