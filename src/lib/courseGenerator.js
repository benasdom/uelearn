// Turns a whole document (lecture slides, a textbook chapter, notes) into a
// large bank of hard, exam-style multiple-choice questions.
//
// The backend has ONE generation endpoint (see aiGenerator.js) that answers a
// chunk of text with exercises. It decides the exact mix and count per call, so
// this module:
//   • sends one chunk per request with a strong "certification exam" steer;
//   • makes extra PASSES over the same chunks, each from a different angle
//     (scenarios, "which is NOT…", trade-offs, troubleshooting, best practice)
//     until the target is reached or a pass stops producing anything new;
//   • de-duplicates, converts fill-ins/flashcards into MCQs, and keeps going
//     past individual failed requests;
//   • reports every batch as it lands, so the caller can save progress and an
//     interrupted build can resume instead of paying again.
//
// Each request costs credits — plan() tells the UI how many before it starts.

import { chunkText, generateExercisesFromText } from './aiGenerator'
import { buildGameQuestions, toGameQuestions } from './gameQuestions'

export const TARGETS = [100, 200, 300, 400, 500]
export const DIFFICULTIES = [
  { key: 'standard', label: 'Standard', note: 'Clear questions that check understanding.' },
  { key: 'hard', label: 'Hard', note: 'Application and comparison, close distractors.' },
  { key: 'exam', label: 'Exam-level', note: 'Tricky scenario questions in the style of professional certification exams.' },
]

const BASE = {
  standard: 'Write clear multiple-choice questions that test understanding of the text.',
  hard: 'Write difficult multiple-choice questions that test application and comparison, not recall. Distractors must be plausible and easy to confuse with the right answer.',
  exam:
    'You are writing questions for a professional certification exam (like an AWS Solutions Architect exam). Write HARD multiple-choice questions. ' +
    'Use realistic scenarios with constraints (cost, scale, security, reliability) where the text allows. ' +
    'Give 4 options with exactly ONE correct answer. Make every wrong option plausible, similar in length and wording, and based on a common misconception or a near-miss concept — never obviously wrong, never "all of the above". ' +
    'Vary which option is correct. In the explanation, say why the correct answer is right AND why each wrong option fails.',
}

// A different lens for each extra pass, so repeat passes yield NEW questions.
const ANGLES = [
  'Focus on definitions and the precise differences between similar concepts.',
  'Use scenario-based stems: a situation with requirements, asking for the BEST solution.',
  'Ask "which of these is NOT true / NOT a valid option" and "which would FAIL" style questions.',
  'Focus on trade-offs, limits, defaults and edge cases that people commonly get wrong.',
  'Focus on troubleshooting: given a symptom or error, what is the most likely cause or fix?',
  'Focus on best practices, ordering of steps and how components work together.',
  'Test numbers, thresholds, names and terminology exactly as stated in the text.',
]

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
const stem = (q) => clean(q.q).toLowerCase().replace(/[^a-z0-9 ]/g, '')

/** Cuts the document into the pieces that will each be one request. */
export function sliceSource(text) {
  const t = (text || '').trim()
  return t.length < 40 ? [] : chunkText(t)
}

/** What a build will cost, before the student commits. */
export function plan(chunks, target) {
  const n = chunks.length
  // A request typically yields several questions; plan for ~5, never fewer passes than needed.
  const perRequest = 5
  const passes = Math.min(ANGLES.length + 1, Math.max(1, Math.ceil(target / Math.max(1, n * perRequest))))
  return { chunks: n, passes, requests: n * passes, maxRequests: n * Math.min(ANGLES.length + 1, passes + 2) }
}

function instructionFor(difficulty, pass, perChunk) {
  const base = BASE[difficulty] || BASE.exam
  const angle = pass === 0 ? '' : ` ${ANGLES[(pass - 1) % ANGLES.length]}`
  return `${base}${angle} Create ${perChunk} multiple-choice questions only (no flashcards, no fill-in). Every question needs an explanation.`
}

/**
 * Runs (or resumes) a build.
 *
 * @param {string[]} chunks
 * @param {{
 *   target: number, difficulty: string, existing?: object[], startPass?: number, startChunk?: number,
 *   signal?: AbortSignal,
 *   onBatch?: (all: object[], info: { pass: number, chunk: number, added: number, requests: number, errors: number }) => void,
 * }} opts
 * @returns {Promise<{ questions: object[], cancelled: boolean, pass: number, chunk: number, errors: string[], requests: number }>}
 */
export async function buildQuestionBank(chunks, opts) {
  const { target, difficulty, signal, onBatch } = opts
  const all = toGameQuestions(opts.existing || [])
  const seen = new Set(all.map(stem))
  const errors = []
  const plan0 = plan(chunks, target)
  const maxPasses = Math.min(ANGLES.length + 1, plan0.passes + 2)
  let requests = 0
  let pass = opts.startPass || 0
  let chunk = opts.startChunk || 0
  let consecutiveFails = 0

  for (; pass < maxPasses; pass++) {
    if (all.length >= target) break
    const before = all.length
    const remaining = Math.max(0, target - all.length)
    const perChunk = Math.max(4, Math.min(12, Math.ceil(remaining / chunks.length) + 1))

    for (; chunk < chunks.length; chunk++) {
      if (signal?.aborted) return { questions: all, cancelled: true, pass, chunk, errors, requests }
      if (all.length >= target) break
      try {
        requests++
        const { exercises, cancelled } = await generateExercisesFromText(chunks[chunk], {
          signal,
          instruction: instructionFor(difficulty, pass, perChunk),
        })
        if (cancelled) return { questions: all, cancelled: true, pass, chunk, errors, requests }
        let added = 0
        buildGameQuestions(exercises).forEach((q) => {
          const k = stem(q)
          if (!k || seen.has(k) || q.options.length < 3) return
          seen.add(k)
          // `_c` remembers which part of the document it came from, so levels follow the course order.
          all.push({ ...q, _c: chunk, _p: pass })
          added++
        })
        consecutiveFails = 0
        onBatch?.(all, { pass, chunk, added, requests, errors: errors.length })
      } catch (err) {
        if (err.name === 'AbortError') return { questions: all, cancelled: true, pass, chunk, errors, requests }
        errors.push(err.message)
        consecutiveFails++
        onBatch?.(all, { pass, chunk, added: 0, requests, errors: errors.length })
        // Sign-in / credits problems repeat forever — stop instead of burning requests.
        if (consecutiveFails >= 4) {
          throw new Error(`Stopped after repeated errors: ${errors[errors.length - 1]}. ${all.length} questions were kept.`)
        }
      }
    }
    chunk = 0
    // A whole pass that found nothing new means the material is exhausted.
    if (all.length === before) break
  }

  return { questions: all, cancelled: false, pass, chunk: 0, errors, requests }
}

/** Orders questions along the document (then by angle) so each level covers a part of the course. */
export function orderForLevels(questions) {
  return [...questions]
    .map((q, i) => ({ q, i }))
    .sort((a, b) => (a.q._c ?? 0) - (b.q._c ?? 0) || (a.q._p ?? 0) - (b.q._p ?? 0) || a.i - b.i)
    .map((x) => x.q)
}
