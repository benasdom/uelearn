// Course campaigns: a whole document turned into hundreds of exam-style
// questions, split into levels (sectors), with progress saved so a student can
// stop and carry on exactly where they left off.
//
// Everything lives in localStorage via localStore (namespaced per user):
//   campaign-index        → light list for the menu
//   campaign-q:<id>       → the questions
//   campaign-src:<id>     → source chunks, so an interrupted build can resume
//   campaign-prog:<id>    → progress (cleared sectors, answers, mid-run save)

import { loadState, saveState, removeState, makeId } from './localStore'

const INDEX = 'campaign-index'
const MAX_CAMPAIGNS = 12

export const LEVEL_SIZES = [10, 15, 20]
export const DEFAULT_LEVEL_SIZE = 15

const emptyProgress = () => ({ cleared: {}, answers: {}, current: null, unlockAll: false, updatedAt: 0 })

export function listCampaigns() {
  const idx = loadState(INDEX, [])
  return Array.isArray(idx) ? idx.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)) : []
}

function writeIndex(list) {
  return saveState(INDEX, list.slice(0, MAX_CAMPAIGNS))
}

export function getCampaign(id) {
  const meta = listCampaigns().find((c) => c.id === id)
  if (!meta) return null
  return { meta, questions: loadState(`campaign-q:${id}`, []), progress: getProgress(id) }
}

/** Creates the record for a build in progress. Throws if storage is full. */
export function createCampaign({ name, chunks, target, difficulty, levelSize }) {
  const id = makeId()
  const meta = {
    id, name: (name || 'My course').slice(0, 80), status: 'building', target, difficulty, levelSize: levelSize || DEFAULT_LEVEL_SIZE,
    chunkCount: chunks.length, chunksDone: 0, pass: 0, total: 0, createdAt: Date.now(), updatedAt: Date.now(),
  }
  const list = listCampaigns()
  // Make room: drop the oldest campaigns beyond the limit.
  list.slice(MAX_CAMPAIGNS - 1).forEach((c) => deleteCampaign(c.id))
  if (!saveState(`campaign-src:${id}`, chunks)) throw new Error('Not enough storage on this device. Delete an old campaign and try again.')
  saveState(`campaign-q:${id}`, [])
  if (!writeIndex([meta, ...listCampaigns()])) throw new Error('Not enough storage on this device. Delete an old campaign and try again.')
  return meta
}

export function updateMeta(id, patch) {
  const list = listCampaigns().map((c) => (c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c))
  writeIndex(list)
  return list.find((c) => c.id === id)
}

export function saveQuestions(id, questions) {
  const ok = saveState(`campaign-q:${id}`, questions)
  if (!ok) throw new Error('Storage is full — your questions could not be saved. Delete an old campaign to make room.')
  updateMeta(id, { total: questions.length })
}

export const loadSource = (id) => loadState(`campaign-src:${id}`, [])
export const loadQuestions = (id) => loadState(`campaign-q:${id}`, [])

export function deleteCampaign(id) {
  ;['campaign-q:', 'campaign-src:', 'campaign-prog:'].forEach((p) => removeState(`${p}${id}`))
  writeIndex(listCampaigns().filter((c) => c.id !== id))
}

// ── progress ────────────────────────────────────────────────────────────────

export function getProgress(id) {
  const p = loadState(`campaign-prog:${id}`, null)
  return { ...emptyProgress(), ...(p && typeof p === 'object' ? p : {}) }
}

export function saveProgress(id, patch) {
  const next = { ...getProgress(id), ...patch, updatedAt: Date.now() }
  saveState(`campaign-prog:${id}`, next)
  return next
}

export const sectorCount = (total, size) => Math.max(1, Math.ceil(total / size))

export const isUnlocked = (progress, sector) =>
  sector === 0 || progress.unlockAll || !!progress.cleared[sector - 1]

/** Share of the course answered correctly at least once (the "do I know it?" number). */
export function mastery(progress, total) {
  if (!total) return 0
  const known = Object.values(progress.answers).filter((a) => a === 'c').length
  return Math.round((known / total) * 100)
}

export function sectorStats(progress, sector, size, total) {
  const a = sector * size
  const b = Math.min(total, a + size)
  let c = 0
  let seen = 0
  for (let i = a; i < b; i++) {
    const st = progress.answers[i]
    if (st) seen++
    if (st === 'c') c++
  }
  return { correct: c, seen, size: b - a, accuracy: b - a ? Math.round((c / (b - a)) * 100) : 0 }
}
