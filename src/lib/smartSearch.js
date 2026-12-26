// Smart Search client: live web + AI + past papers in one request.
// The full contract is in SMART_SEARCH_README.md at the root of this project.
//
// Trying again is always safe. The server saves a result before sending it, and
// the same search within a day comes back free, so a dropped connection never
// costs a second charge. That is why this file retries on its own.

import { ApiError, AuthError, domain, fetchWithAuth, fetchWithAuthEnvelope } from '../menu/authfetch'
import { bumpGenerations } from './activity'
import { emitCredits } from './creditsBus'
import { getPending, trackPending } from './pendingRequests'

const URL_SEARCH = `${domain}/api/v1/ai/search`
const JSON_HEADERS = { 'Content-Type': 'application/json' }
const PENDING_KEY = 'smart-search'
const WAIT_MS = 4000
const MAX_WAITS = 30 // 2 minutes: longer than the server can take
const MAX_DROPS = 3

export const MAX_QUERY = 500

export const FOCUSES = [
  { key: 'auto', label: 'Auto', hint: 'Works out what you need' },
  { key: 'explain', label: 'Explain', hint: 'Understand a topic' },
  { key: 'exam', label: 'Exam prep', hint: 'Past papers, practice and what to revise' },
  { key: 'assignment', label: 'Assignment', hint: 'Sources and a plan for your write-up' },
  { key: 'research', label: 'Research', hint: 'Papers first, with citations' },
  { key: 'videos', label: 'Videos', hint: 'Lessons to watch' },
  { key: 'books', label: 'Books', hint: 'Textbooks and chapters' },
  { key: 'scholarships', label: 'Scholarships', hint: 'Funding and opportunities' },
]

export const LEVELS = [
  { key: '', label: 'Any level' },
  { key: 'secondary', label: 'Senior high' },
  { key: 'undergraduate', label: 'Undergraduate' },
  { key: 'postgraduate', label: 'Postgraduate' },
]

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function ask(body) {
  let drops = 0
  for (let waits = 0; ; waits += 1) {
    try {
      const data = await fetchWithAuth(URL_SEARCH, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
      // An earlier attempt of ours finished and paid; this one only collected it.
      const ours = waits > 0 && data.replayed
      return ours ? { ...data, replayed: false, credits_charged: data.result.meta?.creditsCharged ?? 0 } : data
    } catch (err) {
      if (err instanceof AuthError) throw err
      // The first attempt is still being worked on: wait for its result.
      const running = err instanceof ApiError && err.code === 'ALREADY_RUNNING'
      // fetch() rejects with a TypeError when the connection itself fails.
      const dropped = !(err instanceof ApiError)
      if (dropped) drops += 1
      if ((running && waits < MAX_WAITS) || (dropped && drops <= MAX_DROPS)) { await wait(WAIT_MS); continue }
      if (dropped) throw new Error('Your connection dropped. Search again when you’re back online: if this one finished, you’ll get it without paying twice.')
      throw err
    }
  }
}

/**
 * Runs a search. The promise is kept outside React, so leaving the page and
 * coming back picks up the same search (see pendingSearch).
 * `refreshOf` (a searchId) runs that search again. Resending it is safe: the
 * server charges one refresh once.
 * @returns {Promise<{ result, creditsCharged, refreshCost, remainingCredits, searchId, replayed, request }>}
 */
export function smartSearch(request) {
  const body = {
    query: request.query.trim(),
    focus: request.focus || 'auto',
    level: request.level || '',
    context: request.context || '',
    selectedVal: request.model || 'auto',
    ...(request.refreshOf ? { refreshOf: request.refreshOf } : {}),
  }
  const promise = ask(body).then((data) => {
    emitCredits(data.remaining_credits)
    if (!data.replayed) bumpGenerations()
    return toSearch(data, request)
  })
  promise.request = request
  return trackPending(PENDING_KEY, promise)
}

const toSearch = (data, request = null) => ({
  result: data.result,
  creditsCharged: data.credits_charged,
  refreshCost: data.refresh_cost,
  remainingCredits: data.remaining_credits,
  searchId: data.searchId,
  replayed: data.replayed,
  request,
})

/** A search still on its way (its `.request` is what was asked), or null. */
export const pendingSearch = () => getPending(PENDING_KEY)

/** Reopens a saved search. Free. */
export async function openSavedSearch(id) {
  const data = await fetchWithAuth(`${URL_SEARCH}/history/${encodeURIComponent(id)}`)
  emitCredits(data.remaining_credits)
  return toSearch(data)
}

/** → { items: [{ id, query, enhancedQuery, intentLabel, optionCount, thumbnail, dateCreated }], hasNext } */
export async function fetchSearchHistory({ page = 1, pageSize = 12 } = {}) {
  const { data, meta } = await fetchWithAuthEnvelope(`${URL_SEARCH}/history?page=${page}&pageSize=${pageSize}`)
  return { items: Array.isArray(data) ? data : [], hasNext: !!meta?.pagination?.hasNext }
}

export const deleteSavedSearch = (id) => fetchWithAuth(`${URL_SEARCH}/history/${encodeURIComponent(id)}`, { method: 'DELETE' })
