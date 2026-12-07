import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus, Trash2, Play, RotateCcw, Lock, Check, Flag, Target, Trophy, ArrowLeft, Sparkles, X, Flame, BookOpen,
} from 'lucide-react'
import { loadState, saveState, makeId } from '../../lib/localStore'
import {
  listCampaigns, getCampaign, createCampaign, deleteCampaign, getProgress, saveProgress, updateMeta,
  isUnlocked, mastery, sectorStats, sectorCount, LEVEL_SIZES, DEFAULT_LEVEL_SIZE,
} from '../../lib/campaignStore'
import { sliceSource, plan, TARGETS, DIFFICULTIES } from '../../lib/courseGenerator'
import { startBuild, getRunningBuild, finalizeCampaign } from '../../lib/campaignBuilder'
import { recordAnswer, mistakesAsGameQuestions, countOpen, subscribeMistakes } from '../../lib/mistakeBank'
import SourceInput, { wordCount } from '../SourceInput'
import ArcadeOverdrive, { SHIPS, SHIP_ICONS } from './ArcadeOverdrive'
import '../styles/hub.css'
import '../styles/studio.css'
import '../styles/campaign.css'

// The Course Campaign: upload slides / notes (or paste them), get 300+ hard
// exam-style questions split into levels, then play them in Arcade Overdrive
// with checkpoints, extra lives, lifelines and saved progress.

const SHIP_KEY = 'game-overdrive-ship'

function Skel({ w = '100%', h = 12 }) {
  return <span className="st-skel" style={{ width: w, height: h }} aria-hidden="true" />
}

export default function CampaignHub({ sfx, active = true, seedText = '', seedName = '', onPractice, onClose }) {
  const [view, setView] = useState('list') // list | build | levels | play | done
  const [campaigns, setCampaigns] = useState(() => listCampaigns())
  const [openId, setOpenId] = useState(null)
  const refresh = useCallback(() => setCampaigns(listCampaigns()), [])

  const open = (id) => { setOpenId(id); setView('levels') }
  const toList = () => { refresh(); setOpenId(null); setView('list') }

  if (view === 'build') {
    return <Builder seedText={seedText} seedName={seedName} onCancel={toList} onStarted={(id) => { refresh(); setOpenId(id); setView('levels') }} />
  }
  if (view === 'list' || !openId) {
    return (
      <CampaignList
        campaigns={campaigns} onNew={() => setView('build')} onOpen={open}
        onDelete={(id) => { deleteCampaign(id); refresh() }} onClose={onClose} refresh={refresh}
      />
    )
  }
  return <Campaign key={openId} id={openId} sfx={sfx} active={active} onList={toList} onPractice={onPractice} initialView={view} />
}

// ─── Saved campaigns ──────────────────────────────────────────────────────────

function CampaignList({ campaigns, onNew, onOpen, onDelete, onClose, refresh }) {
  useEffect(() => {
    const t = setInterval(refresh, 4000) // pick up builds that finish in the background
    return () => clearInterval(t)
  }, [refresh])

  return (
    <div className="cp">
      <div className="hub-card cp-hero">
        <div className="cp-hero__icon"><Flame size={22} /></div>
        <div>
          <h3 className="cp-h">Course Campaign</h3>
          <p className="cp-sub">Upload your slides or notes. Get hundreds of hard, exam-style questions split into levels — clear them all and you will know the course.</p>
        </div>
        <button type="button" className="hub-btn cp-cta" onClick={onNew}><Plus size={15} /> New campaign from a document</button>
      </div>

      {campaigns.length === 0 && (
        <div className="hub-empty">No campaigns yet. Upload a PDF, Word file or PowerPoint — or paste your notes — to build your first.</div>
      )}

      {campaigns.map((c) => {
        const prog = getProgress(c.id)
        const sectors = sectorCount(c.total, c.levelSize)
        const cleared = Object.keys(prog.cleared).length
        const live = c.status === 'building' && getRunningBuild(c.id)
        return (
          <div key={c.id} className="hub-card cp-item">
            <button type="button" className="cp-item__main" onClick={() => onOpen(c.id)}>
              <span className="cp-item__name">{c.name}</span>
              <span className="cp-item__meta">
                {c.status === 'ready'
                  ? `${c.total} questions · ${sectors} levels · ${cleared}/${sectors} cleared · ${mastery(prog, c.total)}% mastered`
                  : c.status === 'building' && live ? `Building… ${c.total} questions so far`
                  : c.status === 'failed' ? 'Build failed — no questions came back'
                  : `Build paused · ${c.total} questions saved`}
              </span>
              {c.status === 'ready' && (
                <span className="cp-bar"><i style={{ width: `${sectors ? (cleared / sectors) * 100 : 0}%` }} /></span>
              )}
            </button>
            <button
              type="button" className="gm-icon-btn" aria-label={`Delete ${c.name}`}
              onClick={() => { if (window.confirm(`Delete “${c.name}” and its progress?`)) onDelete(c.id) }}
            ><Trash2 size={15} /></button>
          </div>
        )
      })}
      {onClose && <button type="button" className="hub-btn hub-btn-ghost" onClick={onClose}>Back to games</button>}
    </div>
  )
}

// ─── Builder ──────────────────────────────────────────────────────────────────

function Builder({ seedText, seedName, onCancel, onStarted }) {
  const [name, setName] = useState(seedName || '')
  const [text, setText] = useState(seedText || '')
  const [target, setTarget] = useState(300)
  const [difficulty, setDifficulty] = useState('exam')
  const [levelSize, setLevelSize] = useState(DEFAULT_LEVEL_SIZE)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')

  const chunks = useMemo(() => sliceSource(text), [text])
  const est = useMemo(() => plan(chunks, target), [chunks, target])
  const ready = chunks.length > 0

  const begin = () => {
    setError('')
    try {
      const meta = createCampaign({ name: name.trim() || seedName || 'My course', chunks, target, difficulty, levelSize })
      startBuild(meta.id)
      onStarted(meta.id)
    } catch (e) { setError(e.message) }
  }

  return (
    <div className="cp">
      <button type="button" className="hub-btn hub-btn-ghost cp-back" onClick={onCancel}><ArrowLeft size={14} /> Campaigns</button>
      <div className="hub-card">
        <h3 className="cp-h">1 · Your material</h3>
        <input className="hub-input" placeholder="Name this course (e.g. AWS Cloud Practitioner)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} style={{ marginBottom: 10 }} />
        <SourceInput value={text} onChange={(t) => { setText(t); setConfirm(false) }} defaultTab={seedText ? 'paste' : 'upload'} minHeight={130} />
      </div>

      <div className="hub-card">
        <h3 className="cp-h">2 · How hard, how many</h3>
        <p className="cp-label">Difficulty</p>
        <div className="ts-chips" role="radiogroup" aria-label="Difficulty">
          {DIFFICULTIES.map((d) => (
            <button key={d.key} type="button" role="radio" aria-checked={difficulty === d.key} className={`ts-chip ${difficulty === d.key ? 'is-on' : ''}`} onClick={() => setDifficulty(d.key)}>{d.label}</button>
          ))}
        </div>
        <p className="cp-note">{DIFFICULTIES.find((d) => d.key === difficulty)?.note}</p>
        <p className="cp-label">Questions to aim for</p>
        <div className="ts-chips" role="radiogroup" aria-label="Question target">
          {TARGETS.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={target === t} className={`ts-chip ${target === t ? 'is-on' : ''}`} onClick={() => setTarget(t)}>{t}</button>
          ))}
        </div>
        <p className="cp-label">Questions per level</p>
        <div className="ts-chips" role="radiogroup" aria-label="Level size">
          {LEVEL_SIZES.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={levelSize === n} className={`ts-chip ${levelSize === n ? 'is-on' : ''}`} onClick={() => setLevelSize(n)}>{n}</button>
          ))}
        </div>
      </div>

      <div className="hub-card cp-plan">
        <h3 className="cp-h">3 · Build</h3>
        {!ready ? (
          <p className="cp-note">Add some material above ({wordCount(text)} words so far).</p>
        ) : (
          <>
            <p className="cp-note">
              Your material becomes <b>{chunks.length}</b> section{chunks.length === 1 ? '' : 's'}. To reach about <b>{target}</b> questions it needs roughly <b>{est.requests}</b> AI request{est.requests === 1 ? '' : 's'}
              {est.maxRequests > est.requests ? ` (up to ${est.maxRequests} if more passes are needed)` : ''}. <b>Each request uses a credit.</b>
            </p>
            <p className="cp-note">How many questions you actually get depends on how much the material covers. It saves as it goes, so you can stop any time and keep what was made.</p>
            {!confirm ? (
              <button type="button" className="hub-btn cp-cta" onClick={() => setConfirm(true)}><Sparkles size={15} /> Build my campaign</button>
            ) : (
              <div className="cp-confirm">
                <span>Use about {est.requests} credits?</span>
                <button type="button" className="hub-btn" onClick={begin}>Yes, build it</button>
                <button type="button" className="hub-btn hub-btn-ghost" onClick={() => setConfirm(false)}>Not yet</button>
              </div>
            )}
          </>
        )}
        {error && <div className="hub-error">{error}</div>}
      </div>
    </div>
  )
}

// ─── One campaign: building → levels → play ───────────────────────────────────

function Campaign({ id, sfx, active, onList, onPractice }) {
  const [rec, setRec] = useState(() => getCampaign(id))
  const [build, setBuild] = useState(() => getRunningBuild(id)?.state || null)
  const [mode, setMode] = useState('levels') // levels | play | done
  const [play, setPlay] = useState(null) // { sector, resume, runId }
  const [pick, setPick] = useState(null) // sector awaiting continue/restart choice
  const [ship, setShip] = useState(() => { const v = loadState(SHIP_KEY, 0); return Number.isInteger(v) && SHIPS[v] ? v : 0 })
  const [openMist, setOpenMist] = useState(() => countOpen(`campaign:${id}`))
  const progRef = useRef(rec ? rec.progress : getProgress(id))
  const runIdRef = useRef('')
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  useEffect(() => subscribeMistakes(() => setOpenMist(countOpen(`campaign:${id}`))), [id])

  const reload = useCallback(() => {
    const r = getCampaign(id)
    setRec(r)
    if (r) progRef.current = r.progress
  }, [id])

  // Attach to a running build (it keeps going if we leave and come back).
  useEffect(() => {
    const run = getRunningBuild(id)
    if (!run) return undefined
    const off = run.subscribe((st) => {
      if (!alive.current) return
      setBuild(st)
      if (st.status !== 'running') { reload() }
    })
    return off
  }, [id, reload, rec?.meta.status])

  if (!rec) return <div className="hub-empty">This campaign was deleted.</div>
  const { meta, questions } = rec
  const progress = progRef.current
  const trackKey = `campaign:${id}`

  const persist = (patch) => { progRef.current = saveProgress(id, patch) }

  // ── building / paused ──
  if (meta.status !== 'ready') {
    const run = getRunningBuild(id)
    const st = build || run?.state
    const live = !!run
    const pct = st ? Math.min(100, Math.round((st.requests / Math.max(1, st.planned)) * 100)) : 0
    return (
      <div className="cp">
        <button type="button" className="hub-btn hub-btn-ghost cp-back" onClick={onList}><ArrowLeft size={14} /> Campaigns</button>
        <div className="hub-card" aria-live="polite">
          <h3 className="cp-h">{meta.name}</h3>
          {live ? (
            <>
              <p className="cp-note"><b>Building your campaign…</b> You can leave this screen — it keeps going and saves as it goes.</p>
              <div className="cp-big"><b>{st?.questions ?? meta.total}</b><span>/ {meta.target} questions</span></div>
              <div className="st-bar" style={{ height: 8 }}><i style={{ width: `${Math.max(4, pct)}%` }} /></div>
              <p className="cp-note">Request {st?.requests ?? 0} of about {st?.planned ?? '…'} · pass {(st?.pass ?? 0) + 1}{st?.errors ? ` · ${st.errors} failed (skipped)` : ''}</p>
              <div className="cp-skels">{[0, 1, 2].map((i) => <div key={i} className="st-skel-card"><Skel w="85%" h={13} /><Skel w="60%" /><Skel w="72%" /></div>)}</div>
              <button type="button" className="hub-btn hub-btn-ghost" onClick={() => run.cancel()}><X size={14} /> Stop and keep what’s done</button>
            </>
          ) : (
            <>
              <p className="cp-note">
                {meta.status === 'failed' ? 'No questions came back for this material. Try a more detailed document.'
                  : `The build stopped with ${meta.total} questions saved.${build?.message ? ` ${build.message}` : ''}`}
              </p>
              <div className="ao-row">
                {meta.status !== 'failed' && meta.total < meta.target && (
                  <button type="button" className="hub-btn" onClick={() => { startBuild(id); reload(); setBuild(getRunningBuild(id)?.state || null) }}><RotateCcw size={14} /> Resume build (uses credits)</button>
                )}
                {meta.total >= 10 && (
                  <button type="button" className="hub-btn hub-btn-ghost" onClick={() => { finalizeCampaign(id); reload() }}>Play with {meta.total} questions</button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  const size = meta.levelSize
  const total = questions.length
  const sectors = sectorCount(total, size)
  const clearedCount = Object.keys(progress.cleared).length
  const cur = progress.current
  const pctMastered = mastery(progress, total)
  const totalScore = Object.values(progress.cleared).reduce((a, c) => a + (c.best || 0), 0)

  const pickShip = (i) => { setShip(i); saveState(SHIP_KEY, i) }

  const startSector = (sector, fresh) => {
    runIdRef.current = makeId()
    if (fresh && cur && cur.sector === sector) persist({ current: null })
    const resume = !fresh && progRef.current.current && progRef.current.current.sector === sector ? progRef.current.current : null
    setPick(null)
    setPlay({ sector, resume, runId: runIdRef.current })
    setMode('play')
  }

  const leavePlay = () => { reload(); setMode('levels'); setPlay(null) }

  if (mode === 'play' && play) {
    const campaign = {
      sectorSize: size,
      startSector: play.sector,
      resume: play.resume,
      statusOf: (i) => progRef.current.answers[i],
      onSave: (snap) => persist({ current: snap }),
      onAnswer: (qi, st) => persist({ answers: { ...progRef.current.answers, [qi]: st } }),
      onSectorCleared: (sector, info) => {
        const prev = progRef.current.cleared[sector]
        persist({
          current: null,
          cleared: { ...progRef.current.cleared, [sector]: { best: Math.max(prev?.best || 0, info.gain), perfect: !!(info.perfect || prev?.perfect), at: Date.now() } },
        })
      },
      onExit: leavePlay,
    }
    return (
      <div className="cp cp--play">
        <ArcadeOverdrive
          key={play.runId} questions={questions} active={active} sfx={sfx} best={0} campaign={campaign}
          onAnswer={(q, ok) => recordAnswer({ key: trackKey, label: meta.name }, q, ok, play.runId)}
          onComplete={(r) => {
            if (r.won) { reload(); setMode('done') } else { persist({ current: null }); leavePlay() }
          }}
        />
      </div>
    )
  }

  if (mode === 'done') {
    return (
      <div className="cp">
        <div className="hub-card cp-win">
          <Trophy size={34} />
          <h3 className="cp-h">Campaign complete!</h3>
          <p className="cp-sub">{meta.name} — all {sectors} levels cleared.</p>
          <div className="cp-big"><b>{pctMastered}%</b><span>of the course mastered</span></div>
          <p className="cp-note">{pctMastered < 90 ? 'Replay any level marked “Review” until it is solid — mistakes are saved so you can practise just those.' : 'Excellent. Revisit your mistakes now and then to keep it fresh.'}</p>
          <button type="button" className="hub-btn" onClick={leavePlay}>Back to levels</button>
        </div>
      </div>
    )
  }

  // ── level select ──
  return (
    <div className="cp">
      <button type="button" className="hub-btn hub-btn-ghost cp-back" onClick={onList}><ArrowLeft size={14} /> Campaigns</button>

      <div className="hub-card cp-summary">
        <div className="cp-summary__top">
          <h3 className="cp-h">{meta.name}</h3>
          <span className="hub-badge-pill">{total} Qs · {sectors} levels</span>
        </div>
        <div className="cp-stats">
          <div><b>{pctMastered}%</b><span>Mastered</span></div>
          <div><b>{clearedCount}/{sectors}</b><span>Levels cleared</span></div>
          <div><b>{totalScore}</b><span>Best score</span></div>
        </div>
        <div className="cp-bar cp-bar--lg"><i style={{ width: `${pctMastered}%` }} /></div>
        <p className="cp-note">Mastered = questions you have answered correctly. Aim for 100% and you will know the whole course.</p>
      </div>

      {cur && cur.sector < sectors && (
        <button type="button" className="hub-btn cp-continue" onClick={() => startSector(cur.sector, false)}>
          <Play size={15} /> Continue — level {cur.sector + 1}, question {Math.min(size, cur.qi - cur.sector * size + 1)}/{Math.min(size, total - cur.sector * size)}
        </button>
      )}

      <div className="hub-card">
        <p className="cp-label" style={{ marginTop: 0 }}>Fighter craft</p>
        <div className="cp-ships" role="radiogroup" aria-label="Fighter craft">
          {SHIPS.map((s, i) => {
            const Icon = SHIP_ICONS[i]
            return (
              <button key={s.key} type="button" role="radio" aria-checked={ship === i} className={`cp-ship ${ship === i ? 'is-on' : ''}`} style={{ '--ship': s.color }} onClick={() => pickShip(i)}>
                <Icon size={20} strokeWidth={1.8} /><span>{s.name.split(' ')[0]}</span><small>{s.lives} shields</small>
              </button>
            )
          })}
        </div>
        <label className="hub-checkline" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={!!progress.unlockAll} onChange={(e) => { persist({ unlockAll: e.target.checked }); reload() }} />
          Unlock every level (study any topic in any order)
        </label>
      </div>

      <div className="cp-grid" role="list" aria-label="Levels">
        {Array.from({ length: sectors }, (_, k) => {
          const unlocked = isUnlocked(progress, k)
          const done = progress.cleared[k]
          const stats = sectorStats(progress, k, size, total)
          const hasSave = cur && cur.sector === k
          const weak = done && stats.accuracy < 70
          return (
            <button
              key={k} type="button" role="listitem" disabled={!unlocked}
              className={`cp-tile ${done ? 'is-done' : ''} ${hasSave ? 'is-current' : ''} ${weak ? 'is-weak' : ''}`}
              onClick={() => (hasSave ? setPick(k) : startSector(k, true))}
              aria-label={`Level ${k + 1}${done ? ', cleared' : unlocked ? '' : ', locked'}`}
            >
              <span className="cp-tile__n">{unlocked ? k + 1 : <Lock size={18} />}</span>
              {done && <span className="cp-tile__badge"><Check size={12} /></span>}
              {hasSave && !done && <span className="cp-tile__badge is-cp"><Flag size={11} /></span>}
              {unlocked && <span className="cp-tile__acc">{stats.seen ? `${stats.accuracy}%` : '—'}</span>}
              {weak && <span className="cp-tile__weak">Review</span>}
            </button>
          )
        })}
      </div>

      {openMist > 0 && onPractice && (
        <div className="hub-card cp-mist">
          <Target size={18} />
          <div><b>{openMist} missed question{openMist === 1 ? '' : 's'}</b><span>Practise just the ones you got wrong.</span></div>
          <button type="button" className="hub-btn" onClick={() => onPractice(mistakesAsGameQuestions(trackKey, questions))}>Practise</button>
        </div>
      )}

      {pick !== null && (
        <div className="cp-sheet" role="dialog" aria-label={`Level ${pick + 1}`} onClick={() => setPick(null)}>
          <div className="cp-sheet__card" onClick={(e) => e.stopPropagation()}>
            <h4>Level {pick + 1}</h4>
            <p>You have a saved run here.</p>
            <button type="button" className="hub-btn" onClick={() => startSector(pick, false)}><Play size={14} /> Continue where I stopped</button>
            <button type="button" className="hub-btn hub-btn-ghost" onClick={() => startSector(pick, true)}><RotateCcw size={14} /> Restart this level</button>
            <button type="button" className="hub-btn hub-btn-ghost" onClick={() => setPick(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}
