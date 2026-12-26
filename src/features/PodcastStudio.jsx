import { useEffect, useRef, useState } from 'react'
import { generatePodcastScript } from '../lib/aiConversation'
import { bumpGenerations } from '../lib/activity'
import { loadState, saveState } from '../lib/localStore'
import { getPending, trackPending } from '../lib/pendingRequests'
import { usePricing } from '../lib/pricing'
import { isSpeechSupported } from '../lib/textToSpeech'
import { getVoicesAsync, pickPair, prepareSpeech, splitSpeech } from '../lib/voice'
import { Cost, Md } from './aiParts'
import { AttachButton } from './SourceInput'
import SaveToSolutions from './SaveToSolutions'

// `context` is material to base the episode on, e.g. the open solution.
// `persistKey` keeps the last episode, so leaving the page doesn't lose it.
export default function PodcastStudio({ initialTopic = '', context = '', persistKey = '' }) {
  const storageKey = persistKey ? `podcast:${persistKey}` : null
  const [topic, setTopic] = useState(initialTopic)
  const [episode, setEpisode] = useState(() => (storageKey ? loadState(storageKey, null) : null)) // { title, lines, takeaways }
  const [status, setStatus] = useState(() => (storageKey && getPending(storageKey) ? 'loading' : episode ? 'ready' : 'idle')) // idle | loading | ready | error
  const lines = episode?.lines || []
  const { costs } = usePricing()
  const [error, setError] = useState(null)
  const [playingIdx, setPlayingIdx] = useState(-1)
  const [isPlaying, setIsPlaying] = useState(false)
  const voicesRef = useRef([null, null])
  const stopRef = useRef(false)
  const liveRef = useRef(true)

  // Leaving the page stops the voices.
  useEffect(() => {
    liveRef.current = true
    return () => {
      liveRef.current = false
      stopRef.current = true
      if (isSpeechSupported()) window.speechSynthesis.cancel()
    }
  }, [])

  // Came back while the script was still being written — wait for it.
  useEffect(() => {
    const running = storageKey && getPending(storageKey)
    if (running) follow(running)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!isSpeechSupported()) return
    // Best natural voices on the device: one feminine + one masculine so the hosts are distinct.
    let live = true
    getVoicesAsync().then((v) => { if (live) voicesRef.current = pickPair(v) })
    return () => { live = false }
  }, [])

  const follow = async (request) => {
    setStatus('loading')
    setError(null)
    try {
      const done = await request
      if (liveRef.current) { setEpisode(done); setStatus('ready') }
    } catch (err) {
      if (liveRef.current) { setError(err.message || 'Could not script this episode.'); setStatus('error') }
    }
  }

  const generate = () => {
    const trimmed = topic.trim()
    if (!trimmed) return
    stopPlayback()
    const request = generatePodcastScript(trimmed, { context }).then((done) => {
      if (storageKey) saveState(storageKey, done)
      bumpGenerations()
      return done
    })
    if (storageKey) trackPending(storageKey, request)
    follow(request)
  }

  const stopPlayback = () => {
    stopRef.current = true
    if (isSpeechSupported()) window.speechSynthesis.cancel()
    setIsPlaying(false)
    setPlayingIdx(-1)
  }

  const play = async () => {
    if (!isSpeechSupported() || lines.length === 0) return
    stopRef.current = false
    setIsPlaying(true)
    for (let i = 0; i < lines.length; i++) {
      if (stopRef.current) break
      setPlayingIdx(i)
      const voice = lines[i].speaker === 'Host A' ? voicesRef.current[0] : voicesRef.current[1]
      // Sentence by sentence, so each gets fresh intonation and long turns never cut off.
      for (const piece of splitSpeech(prepareSpeech(lines[i].text))) {
        if (stopRef.current) break
        await new Promise((resolve) => {
          const utter = new SpeechSynthesisUtterance(piece)
          if (voice) { utter.voice = voice; utter.lang = voice.lang }
          utter.rate = 1.02
          utter.pitch = lines[i].speaker === 'Host A' ? 1.04 : 0.94
          utter.onend = resolve
          utter.onerror = resolve
          window.speechSynthesis.speak(utter)
        })
      }
    }
    setIsPlaying(false)
    setPlayingIdx(-1)
  }

  const script = [`### ${episode?.title || 'Podcast'}`, ...lines.map((l) => `**${l.speaker}:** ${l.text}`)].join('\n\n')

  return (
    <div className="hub-page">
      <p className="hub-eyebrow" style={{ marginBottom: 6 }}>CREATE PODCAST CONVERSATION</p>
      <div className="hub-card">
        <textarea
          className="hub-textarea"
          placeholder="What should the two hosts discuss? e.g. 'The causes of World War I'"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          rows={3}
        />
        <AttachButton
          label="Attach slides / notes"
          note="or paste above"
          onText={(t) => setTopic((prev) => `${prev.trim() ? `${prev.trim()}\n\n` : ''}${t.slice(0, 20_000)}${t.length > 20_000 ? '\n…' : ''}`)}
        />
        <div className="ai-foot"><span /><Cost>{costs.assistant} credits an episode</Cost></div>
        <button
          className="hub-btn"
          style={{ marginTop: 10, width: '100%' }}
          onClick={generate}
          disabled={status === 'loading' || !topic.trim()}
        >
          {status === 'loading' ? 'Writing script…' : 'Generate episode'}
        </button>
        {error && <div className="hub-error">{error}</div>}
        {!isSpeechSupported() && <div className="hub-error">Your browser can't read this aloud, but you can still generate and save the script.</div>}
      </div>

      {lines.length > 0 && status !== 'loading' && (
        <>
          {episode.title && <h3 style={{ marginBottom: 10, fontSize: 21, fontWeight: 700 }}>{episode.title}</h3>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {isSpeechSupported() && (
              isPlaying
                ? <button className="hub-btn hub-btn-danger" onClick={stopPlayback}>Stop</button>
                : <button className="hub-btn" onClick={play}>▶ Play episode</button>
            )}
            <SaveToSolutions title={`Podcast: ${(episode.title || topic).slice(0, 60)}`} content={script} modelName="ai-podcast-script" />
          </div>
          <div className="hub-card">
            {lines.map((l, i) => (
              <div
                key={i}
                style={{
                  padding: '8px 0',
                  borderBottom: i < lines.length - 1 ? '1px solid var(--hub-border)' : 'none',
                  opacity: playingIdx === -1 || playingIdx === i ? 1 : 0.55,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: l.speaker === 'Host A' ? 'var(--hub-accent-2)' : 'var(--hub-accent)' }}>
                  {l.speaker}{playingIdx === i && ' · speaking'}
                </div>
                <Md text={l.text} />
              </div>
            ))}
          </div>
          {episode.takeaways?.length > 0 && (
            <div className="hub-card ai-out">
              <h4>Remember</h4>
              <ul className="ai-list">{episode.takeaways.map((t, i) => <li key={i}><Md text={t} /></li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
