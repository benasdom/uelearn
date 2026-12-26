// AI image/video generator — talks to the Django backend's dedicated media
// generation endpoints (NOT the /solutions/extension endpoint aiGenerator.js
// uses). Mirrors aiGenerator.js's auth/refresh handling and error surfacing
// so the two features feel identical from the UI's perspective, but this
// backend returns plain JSON envelopes (no SSE), so the body handling here
// is simpler.
//
// Backend contract (see ImageGenerationAPIView / VideoGenerationAPIView /
// VideoGenerationStatusAPIView / AIGenerationHistoryAPIView in views.py):
//
//   POST /api/v1/ai/image/generate      { prompt, selectedVal?, style?, aspectRatio?, enhance? }
//   POST /api/v1/ai/video/generate      { prompt, selectedVal?, aspectRatio?, enhance? }
//   GET  /api/v1/ai/video/status/:id
//   GET  /api/v1/ai/history?type=IMAGE|VIDEO&page=&pageSize=
//
// Success envelope:  { status: true,  message, statusCode, data: {...} }
// Error envelope:    { status: false, message, statusCode, error: { code, message, details, ... } }
// Bad/expired token: { status: false, message: 'Bad token', statusCode: 401 }  (no `error` key)
//
// A "generation" object always looks like:
//   { id, generationType: 'IMAGE'|'VIDEO', prompt, modelName, status: 'PROCESSING'|'SUCCESS'|'FAILED',
//     resultUrl, creditsCharged, dateCreated }

import { domain, refreshTokens, getUserState, AuthError, shouldRefreshAfter401, friendlyErrorMessage } from '../menu/authfetch'
import { emitCredits } from './creditsBus'

const IMAGE_GENERATE_ENDPOINT = `${domain}/api/v1/ai/image/generate`
const VIDEO_GENERATE_ENDPOINT = `${domain}/api/v1/ai/video/generate`
const VIDEO_STATUS_ENDPOINT = (id) => `${domain}/api/v1/ai/video/status/${id}`
const HISTORY_ENDPOINT = `${domain}/api/v1/ai/history`

// Prices are shown from lib/pricing.js, which reads them from the backend.

export const IMAGE_STYLES = [
  { key: 'auto', label: 'Auto' },
  { key: 'diagram', label: 'Labelled diagram' },
  { key: 'illustration', label: 'Illustration' },
  { key: 'realistic', label: 'Realistic' },
  { key: 'poster', label: 'Study poster' },
  { key: 'sketch', label: 'Textbook sketch' },
]
export const IMAGE_RATIOS = [
  { key: '1:1', label: 'Square' },
  { key: '16:9', label: 'Wide (slides)' },
  { key: '4:3', label: 'Landscape' },
  { key: '3:4', label: 'Portrait' },
  { key: '9:16', label: 'Phone' },
]
export const VIDEO_RATIOS = [
  { key: '16:9', label: 'Wide' },
  { key: '9:16', label: 'Phone' },
]

const options = ({ selectedVal, style, aspectRatio, enhance }) =>
  Object.fromEntries(Object.entries({ selectedVal, style, aspectRatio, enhance }).filter(([, v]) => v !== undefined && v !== ''))

// How often to poll an in-flight video job, and how long to keep trying
// before giving up client-side (the job may still finish server-side —
// the user can just reopen History later to check).
const VIDEO_POLL_INTERVAL_MS = 6000
const VIDEO_POLL_TIMEOUT_MS = 12 * 60 * 1000 // 12 minutes
const VIDEO_POLL_MAX_MISSES = 5 // checks in a row that may fail before we say so

// `message` is the user-safe text. `error.details` is only ever surfaced for
// validation errors (handled inside friendlyErrorMessage) and never on 5xx.
function extractErrorMessage(parsed, fallback, httpStatus = 0) {
  if (!parsed || typeof parsed !== 'object') return fallback
  return friendlyErrorMessage(parsed, httpStatus, fallback)
}

// ===== AUTHENTICATED REQUEST =====
// Not routed through a generic fetchWithAuth helper, mirroring aiGenerator.js's
// reasoning: we want full control over how the 401/refresh retry and the
// backend's specific envelope shapes are handled for this feature.
async function authedRequest(url, { method = 'GET', body, signal, _retryCount = 0 } = {}) {
  const stored = getUserState()
  if (!stored?.accessToken) {
    throw new AuthError('No access token found — please sign in.')
  }

  const response = await fetch(url, {
    method,
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${stored.accessToken}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  })

  // Refresh only when the token itself is bad (401 INVALID_TOKEN) — not for
  // other 401s — and only once.
  if (_retryCount === 0 && (await shouldRefreshAfter401(response))) {
    await refreshTokens()
    return authedRequest(url, { method, body, signal, _retryCount: 1 })
  }

  let parsed = null
  try {
    parsed = await response.json()
  } catch {
    // fall through — parsed stays null, handled below
  }

  if (!response.ok || parsed?.status === false) {
    throw new Error(extractErrorMessage(parsed, `Request failed (${response.status}): ${response.statusText}`, response.status))
  }

  if (!parsed) {
    throw new Error('The server returned an unexpected empty response. Please try again.')
  }

  return parsed
}

// ===== PUBLIC API =====

/**
 * Generates an image from a text prompt. Synchronous — resolves once the
 * image is ready (or throws). Credits are only deducted server-side on
 * confirmed success, so a thrown error here means the user was NOT charged.
 * @param {string} prompt
 * @param {{ selectedVal?: string, style?: string, aspectRatio?: string, enhance?: boolean, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ generation: object, promptUsed?: string, remainingCredits: number }>}
 */
export async function generateImage(prompt, opts = {}) {
  const trimmed = (prompt || '').trim()
  if (!trimmed) throw new Error('Please describe the image you want to generate.')

  const body = { prompt: trimmed, ...options(opts) }

  const parsed = await authedRequest(IMAGE_GENERATE_ENDPOINT, { method: 'POST', body, signal: opts.signal })
  const generation = parsed?.data?.generation
  if (!generation) throw new Error('Unexpected response shape from server — no generation returned.')

  emitCredits(parsed?.data?.remaining_credits)
  return { generation, promptUsed: parsed?.data?.promptUsed, remainingCredits: parsed?.data?.remaining_credits }
}

/**
 * Starts a video generation job. Resolves as soon as the job is queued
 * (status: PROCESSING) — call pollVideoUntilDone() or checkVideoStatus()
 * to find out when it finishes. Credits are NOT deducted at this point.
 * @param {string} prompt
 * @param {{ selectedVal?: string, aspectRatio?: string, enhance?: boolean, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ generation: object }>}
 */
export async function startVideoGeneration(prompt, opts = {}) {
  const trimmed = (prompt || '').trim()
  if (!trimmed) throw new Error('Please describe the video you want to generate.')

  const body = { prompt: trimmed, ...options(opts) }

  const parsed = await authedRequest(VIDEO_GENERATE_ENDPOINT, { method: 'POST', body, signal: opts.signal })
  const generation = parsed?.data?.generation
  if (!generation) throw new Error('Unexpected response shape from server — no generation returned.')

  return { generation }
}

/**
 * Single status check for a video job. Safe to call repeatedly — once the
 * job resolves server-side, this just returns the stored record without
 * re-contacting the AI backend or re-charging credits.
 * @param {string|number} generationId
 * @returns {Promise<{ generation: object, remainingCredits?: number }>}
 */
export async function checkVideoStatus(generationId, opts = {}) {
  const parsed = await authedRequest(VIDEO_STATUS_ENDPOINT(generationId), { signal: opts.signal })
  const generation = parsed?.data?.generation
  if (!generation) throw new Error('Unexpected response shape from server — no generation returned.')

  if (generation.status === 'SUCCESS') emitCredits(parsed?.data?.remaining_credits)
  return { generation, remainingCredits: parsed?.data?.remaining_credits }
}

/**
 * Polls a video job until it resolves (SUCCESS/FAILED) or the client-side
 * timeout is hit. Calls onTick with each intermediate status so the UI can
 * show "still processing" feedback.
 * @param {string|number} generationId
 * @param {{ onTick?: (generation: object) => void, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ generation: object, remainingCredits?: number }>}
 */
export async function pollVideoUntilDone(generationId, opts = {}) {
  const startedAt = Date.now()
  let misses = 0

  while (true) {
    if (opts.signal?.aborted) throw new DOMException('Polling cancelled', 'AbortError')

    try {
      const { generation, remainingCredits } = await checkVideoStatus(generationId, { signal: opts.signal })
      misses = 0
      opts.onTick?.(generation)
      if (generation.status !== 'PROCESSING') return { generation, remainingCredits }
    } catch (err) {
      // A dropped connection is not a failed video. It is still being made.
      misses += 1
      if (err.name === 'AbortError' || err instanceof AuthError || misses >= VIDEO_POLL_MAX_MISSES) throw err
    }

    if (Date.now() - startedAt > VIDEO_POLL_TIMEOUT_MS) {
      throw new Error(
        'This is taking longer than usual. The video may still finish — check History in a few minutes.'
      )
    }

    await new Promise((resolve) => setTimeout(resolve, VIDEO_POLL_INTERVAL_MS))
  }
}

/**
 * Fetches the user's own generation history (successful + in-flight only —
 * failed attempts are never written server-side in the first place).
 * @param {{ type?: 'IMAGE'|'VIDEO', page?: number, pageSize?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ items: object[], pagination: object }>}
 */
export async function fetchGenerationHistory(opts = {}) {
  const params = new URLSearchParams()
  if (opts.type) params.set('type', opts.type)
  if (opts.page) params.set('page', String(opts.page))
  if (opts.pageSize) params.set('pageSize', String(opts.pageSize))

  const url = params.toString() ? `${HISTORY_ENDPOINT}?${params}` : HISTORY_ENDPOINT
  const parsed = await authedRequest(url, { signal: opts.signal })

  return {
    items: Array.isArray(parsed?.data) ? parsed.data : [],
    // Paging info lives in meta.pagination (top-level `pagination` is the old shape).
    pagination: parsed?.meta?.pagination ?? parsed?.pagination ?? null,
  }
}
