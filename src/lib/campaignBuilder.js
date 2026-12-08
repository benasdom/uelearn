// Runs campaign builds OUTSIDE any screen. A build can take minutes (one paid
// request per document section), so it must survive the student switching tabs
// or leaving the page: it keeps running, saves after every batch, and the UI
// simply re-attaches to it. Never starts a second build for the same campaign —
// that would pay twice for the same questions.

import { buildQuestionBank, orderForLevels, plan } from './courseGenerator'
import { getCampaign, loadSource, loadQuestions, saveQuestions, updateMeta } from './campaignStore'
import { bumpGenerations } from './activity'

const running = new Map()

export const getRunningBuild = (id) => running.get(id) || null

/** Sort along the document and mark the campaign playable. */
export function finalizeCampaign(id) {
  const questions = orderForLevels(loadQuestions(id))
  if (!questions.length) { updateMeta(id, { status: 'failed' }); return 0 }
  saveQuestions(id, questions)
  updateMeta(id, { status: 'ready', total: questions.length })
  return questions.length
}

export function startBuild(id) {
  if (running.has(id)) return running.get(id)
  const rec = getCampaign(id)
  if (!rec) throw new Error('That campaign no longer exists.')
  const { meta } = rec
  const chunks = loadSource(id)
  const existing = loadQuestions(id)
  const controller = new AbortController()
  const subs = new Set()

  let startPass = meta.pass || 0
  let startChunk = meta.chunksDone || 0
  if (startChunk >= chunks.length) { startPass += 1; startChunk = 0 }

  const state = {
    status: 'running', requests: 0, planned: plan(chunks, meta.target).requests,
    questions: existing.length, target: meta.target, pass: startPass, errors: 0, message: '',
  }
  const emit = () => subs.forEach((fn) => fn({ ...state }))

  const run = {
    id,
    get state() { return { ...state } },
    subscribe(fn) { subs.add(fn); fn({ ...state }); return () => subs.delete(fn) },
    cancel() { controller.abort() },
  }
  running.set(id, run)
  updateMeta(id, { status: 'building' })

  run.promise = buildQuestionBank(chunks, {
    target: meta.target, difficulty: meta.difficulty, existing, startPass, startChunk, signal: controller.signal,
    onBatch: (all, info) => {
      try { saveQuestions(id, all) } catch (e) { state.message = e.message; controller.abort() }
      updateMeta(id, { pass: info.pass, chunksDone: info.chunk + 1 })
      state.requests += 1
      state.questions = all.length
      state.pass = info.pass
      state.errors = info.errors
      emit()
    },
  })
    .then((res) => {
      if (res.cancelled) {
        state.status = 'paused'
        updateMeta(id, { status: 'paused' })
      } else {
        const n = finalizeCampaign(id)
        state.status = n ? 'done' : 'failed'
        state.questions = n
        if (n) bumpGenerations()
      }
    })
    .catch((err) => {
      state.status = 'paused'
      state.message = err.message || 'The build stopped.'
      updateMeta(id, { status: 'paused' })
    })
    .finally(() => { running.delete(id); emit() })

  return run
}
