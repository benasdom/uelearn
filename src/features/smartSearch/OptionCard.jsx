import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight, Award, BookOpen, Bookmark, BookmarkCheck, CirclePlay, FileDown, FileText, GraduationCap, Newspaper, NotebookText, Quote, Wrench,
} from 'lucide-react'
import { loadState, makeId, saveState } from '../../lib/localStore'
import { STYLES as CITE, nameToAuthor } from '../../lib/research/citations'
import { copyText } from '../../lib/safeHtml'

const ICON = { paper: FileText, book: BookOpen, video: CirclePlay, course: GraduationCap, notes: NotebookText, article: Newspaper, scholarship: Award, tool: Wrench }
const BOOKMARKS = 'bookmarks'

const compact = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

/** One ranked resource. `flash` changes when a citation in the answer points here. */
export default function OptionCard({ option: o, flash, say }) {
  const [playing, setPlaying] = useState(false)
  const [broken, setBroken] = useState(false)
  const [saved, setSaved] = useState(() => loadState(BOOKMARKS, []).some((b) => b.url === o.url))
  const ref = useRef(null)
  const Icon = ICON[o.type] || Newspaper

  useEffect(() => {
    const el = ref.current
    if (!flash || !el) return undefined
    el.classList.add('is-flash')
    const id = setTimeout(() => el.classList.remove('is-flash'), 1800)
    return () => clearTimeout(id)
  }, [flash])

  const facts = [
    o.authors?.length ? `${o.authors.slice(0, 2).join(', ')}${o.authors.length > 2 ? ' and others' : ''}` : null,
    o.source, o.year || o.publishedDate, o.duration,
    o.views ? `${compact(o.views)} views` : null,
    o.citedBy ? `cited ${compact(o.citedBy)} times` : null,
  ].filter(Boolean)
  // The facts line already says these.
  const badges = (o.badges || []).filter((b) => !/views|cited/i.test(b)).slice(0, 3)
  const citable = (o.type === 'paper' || o.type === 'book') && o.title

  const cite = async () => {
    const text = CITE.APA({ authors: (o.authors || []).map(nameToAuthor), year: o.year, title: o.title, venue: o.source && o.source !== o.domain ? o.source : '' })
    say(await copyText(`${text} ${o.url}`) ? 'Reference copied (APA). Check it against the source.' : 'Your browser blocked copying.')
  }
  const save = () => {
    const list = loadState(BOOKMARKS, [])
    const next = saved ? list.filter((b) => b.url !== o.url) : [{ id: makeId(), course: o.typeLabel || 'Source', label: o.title, url: o.url, createdAt: Date.now() }, ...list]
    saveState(BOOKMARKS, next)
    setSaved(!saved)
    say(saved ? 'Removed from your Library.' : 'Saved to your Library.')
  }

  return (
    <li ref={ref} className={`ss-option is-${o.tier}`} data-option={o.priority}>
      <span className="ss-option__rank" title={o.tierLabel}>{o.priority}</span>
      <div className="ss-option__body">
        <div className="ss-option__kind"><Icon size={13} aria-hidden="true" /> {o.typeLabel} {o.tier === 'best' && <b>{o.tierLabel}</b>}</div>
        <a className="ss-option__title" href={o.url} target="_blank" rel="noopener noreferrer">{o.title} <ArrowUpRight size={14} aria-hidden="true" /></a>
        <p className="ss-dim">{facts.join(' · ')}</p>
        {o.why && <p className="ss-option__why">{o.why}</p>}
        {o.snippet && <p className="ss-option__snippet">{o.snippet}</p>}
        {playing && o.videoId && (
          <div className="ss-player">
            <iframe
              title={o.title}
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(o.videoId)}?autoplay=1&rel=0`}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
        )}
        <div className="ss-actions">
          {badges.map((b) => <span key={b} className="ss-tag ss-tag--soft">{b}</span>)}
          {o.videoId && !playing && <button type="button" className="ss-act" onClick={() => setPlaying(true)}><CirclePlay size={14} /> Watch here</button>}
          {o.pdfUrl && <a className="ss-act" href={o.pdfUrl} target="_blank" rel="noopener noreferrer"><FileDown size={14} /> PDF</a>}
          {citable && <button type="button" className="ss-act" onClick={cite}><Quote size={13} /> Cite</button>}
          <button type="button" className="ss-act" aria-pressed={saved} onClick={save}>{saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />} {saved ? 'Saved' : 'Save'}</button>
        </div>
      </div>
      {o.thumbnail && !broken && !playing && (
        <a className="ss-option__thumb" href={o.url} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true">
          <img src={o.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        </a>
      )}
    </li>
  )
}
