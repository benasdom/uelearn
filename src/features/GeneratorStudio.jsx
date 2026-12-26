import { useState } from 'react'
import AIGenerator from './AIGenerator'
import AITutor from './AITutor'
import SummaryStudio from './SummaryStudio'
import PodcastStudio from './PodcastStudio'
import ChatInterface from './ChatInterface'
import MediaStudio from './MediaStudio'

const TABS = [
  { key: 'quiz', label: 'Quiz Generator' },
  { key: 'tutor', label: 'AI Tutor' },
  { key: 'summary', label: 'Revision Notes' },
  { key: 'podcast', label: 'Create Podcast' },
  { key: 'chat', label: 'AI Chat' },
  { key: 'video', label: 'Video Generation' },
]

export default function GeneratorStudio({ initialText = '', initialSourceLabel = '', initialTab = 'quiz', onNavigate }) {
  const [tab, setTab] = useState(initialTab)
  // Tools stay mounted once opened: switching tabs must not throw away a quiz
  // or lesson that has just been paid for.
  const [opened, setOpened] = useState(() => new Set([initialTab]))
  const open = (key) => { setTab(key); setOpened((prev) => new Set(prev).add(key)) }
  const pane = (key, tool) => opened.has(key) && <div hidden={tab !== key} className="gs-tabpanel">{tool}</div>

  return (
    <div className="gs-wrap">
      <div className="gs-tabbar-outer">
        <p className="hub-eyebrow">GENERATOR STUDIO</p>
        <h2 className="hub-title" style={{ marginBottom: 12 }}>Create with AI</h2>
        <div className="hub-tabs">
          {TABS.map((t) => (
            <button key={t.key} className={`hub-tab ${tab === t.key ? 'active' : ''}`} onClick={() => open(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {pane('quiz', <AIGenerator initialText={initialText} initialSourceLabel={initialSourceLabel} onNavigate={onNavigate} />)}
      {pane('tutor', <AITutor initialText={initialSourceLabel ? '' : initialText} />)}
      {pane('summary', <SummaryStudio initialText={initialTab === 'summary' ? initialText : ''} />)}
      {pane('podcast', <PodcastStudio />)}
      {pane('chat', <ChatInterface />)}
      {pane('video', <MediaStudio />)}
    </div>
  )
}
