# Smart Search: frontend guide

One request gives a student a written answer, sources in priority order, images,
matching UE Learn past papers, a study plan and practice questions. It combines
live search (SerpAPI: Google, Google Scholar, YouTube, Google Images) with AI
(Gemini or DeepSeek), so it costs **2× a normal request: 20 credits**.

The web app already has the full screen ([section 9](#9-what-the-web-app-already-has)).
Use this guide to change it, or to build the same feature in another client such
as the mobile app.

This file is the same in all three projects. Paths such as `src/lib/smartSearch.js`
are in the frontend project. Server setup is in the README of each backend.

---

## 1. The request

```
POST {domain}/api/v1/ai/search
Authorization: Bearer <access token>
Content-Type: application/json

{ "query": "stat331 normal distribution notes", "focus": "exam" }
```

| Field | Required | Values |
|---|---|---|
| `query` | yes | What the student typed, 2 to 500 characters. Send it as typed: spelling, course codes and missing detail are handled on the server. |
| `focus` | no | `auto` (default), `explain`, `exam`, `assignment`, `research`, `videos`, `books`, `scholarships` |
| `level` | no | `secondary`, `undergraduate`, `postgraduate`, or `""` |
| `context` | no | Text they are working on, such as an open solution. It helps the AI understand the request. Anything past 2,000 characters is ignored. |
| `selectedVal` | no | An AI model id from the model list, or `auto` (default) |
| `refreshOf` | no | The `searchId` of a result to run again. See [credits](#5-credits). |

Call Django only. Never call SerpAPI, Gemini or the Node service from a browser:
that would expose the keys and skip the credit check.

## 2. The reply

Every reply uses the app's usual envelope (`status`, `statusCode`, `message`,
`data`, `error`, `meta`). For a search, `data` is:

```jsonc
{
  "result": { /* section 3 */ },
  "credits_charged": 20,     // taken for THIS request: 20, 10 or 0
  "remaining_credits": 80,   // show this as the new balance
  "refresh_cost": 20,        // what running this search again would cost
  "searchId": 35,            // reopen it later with this id (null if saving failed)
  "replayed": false          // true = an earlier saved result, no charge
}
```

One request does several lookups and a long AI answer, so it can take up to a
minute (the server stops itself at about 50 seconds). Show progress, and use a
client timeout of at least 100 seconds.

## 3. `result`, field by field

Lists can be empty and any field marked "or null" can be null. Hide a section
that has nothing in it.

```jsonc
{
  "version": 1,
  "query": "stat331 normal distribution notes",   // as typed

  "understanding": {
    "intent": "exam_prep",
    "intentLabel": "Prepare for an exam",
    "enhancedQuery": "Normal distribution in STAT 331: properties, z-scores and solved questions",
    "summary": "You want to revise the normal distribution for STAT 331.",   // or null
    "corrections": ["distribtion → distribution"],
    "topics": ["normal distribution", "z-score"],
    "courseCodes": ["STAT 331"],
    "courses": [{ "code": "STAT 331", "title": "Probability Distributions" }],
    "level": "undergraduate"
  },

  "answer": {                                      // or null
    "markdown": "The normal distribution is symmetric about its mean [^2]. ...",
    "keyPoints": ["About 68% of values lie within one standard deviation [^1]."],
    "confidence": "high",                          // high | medium | low
    "gaps": null,                                  // or a sentence on what the sources could not confirm
    "model": "gemini-3.8-flash", "provider": "gemini"
  },

  "options": [{                                    // the sources, best first, up to 14
    "id": "s2", "priority": 1,
    "tier": "best", "tierLabel": "Best match",     // best | strong | useful
    "score": 76,
    "why": "Clear 28-minute walkthrough with exam questions",
    "type": "video", "typeLabel": "Video lesson",  // see the list below
    "title": "...", "url": "https://...",
    "source": "Channel, journal or site name", "domain": "youtube.com",
    "snippet": "...",
    "authors": [], "year": null, "publishedDate": "4 years ago",
    "citedBy": null, "citedByUrl": null, "pdfUrl": null,
    "thumbnail": "https://...", "videoId": "GFQaEYEc8_8", "duration": "28:34", "views": 3100000,
    "badges": ["3.1M views"]
  }],

  "images": [{ "id": "i1", "priority": 1, "title": "...", "thumbnail": "https://...",
               "original": "https://...", "width": 1200, "height": 700,
               "sourceUrl": "https://...", "source": "cs.uni.edu" }],

  "pastPapers": [{                                 // our own papers, best match first
    "priority": 1,
    "folderPath": "DEPARTMENT OF STATISTICS/STAT 331- Probability Distributions",
    "courseName": "STAT 331: Probability Distributions",
    "department": "DEPARTMENT OF STATISTICS", "driveFolderId": "...",
    "paperCount": 3, "examYears": ["2017", "2019", "2020"],
    "match": "course_code",                        // course_code | topic
    "papers": [{ "id": "7762", "driveFileId": "...", "examYear": "2020",
                 "semester": "First Semester", "campus": "Main Campus" }]   // newest 4
  }],

  "anticipated": [{ "question": "...", "answer": "...", "url": "https://..." }],  // url is optional
  "studyPlan":   [{ "title": "...", "detail": "...", "minutes": 28, "sources": [1, 3] }],  // sources = option priorities
  "practice":    [{ "question": "...", "answer": "..." }],
  "followUps":   ["z-score questions with answers"],

  "counts":   { "video": 1, "paper": 2 },          // options per type, for filter chips
  "services": { "serp": true, "ai": true },        // which of the two really delivered
  "notices":  [{ "code": "AI_UNAVAILABLE", "message": "..." }],
  "meta":     { "generatedAt": "2026-12-26T11:36:56.474Z", "tookMs": 14200,
                "creditsCharged": 20, "focus": "exam", "level": "undergraduate" }
}
```

`options[].type` is one of `paper`, `book`, `video`, `course`, `notes`,
`article`, `scholarship`, `tool`. Give unknown types a default icon so new ones
don't break the page.

## 4. Showing it

**Order.** `options`, `images` and `pastPapers` arrive sorted. Keep that order by
default and show `priority` as the number, because the answer refers to it.

**Citations.** In `answer.markdown`, `answer.keyPoints` and the `answer` of
`anticipated` and `practice`, `[^2]` means the option whose `priority` is 2. Turn
it into a small button that scrolls to that source. Only this form is a
citation: plain `[5, 2, 4]` in an answer is ordinary text, such as an array.

```js
html.replace(/\[\^(\d{1,2})\]/g, (_, n) => `<button data-cite="${n}">${n}</button>`)
```

**Markdown.** Answers are built from web pages, so clean the HTML after turning
Markdown into it. In the web app, `renderMarkdown()` in `src/lib/safeHtml.js` does
both, and citations too.

**How far to trust it.** Show `answer.confidence`, but check two cases first:

| Case | Say |
|---|---|
| `answer.provider` is `google` | "Quick answer from Google", linked to `answer.sourceUrl` when there is one |
| `options` is empty | "From AI knowledge, not checked against live sources" |
| otherwise | `high` "Well supported", `medium` "Partly supported", `low` "Little evidence found" |

**Images.** They are only sent when a picture helps the topic. Load `thumbnail`,
link to `sourceUrl`, set `referrerPolicy="no-referrer"`, and hide any that fail.

**Videos.** With a `videoId`, play in the page at
`https://www.youtube-nocookie.com/embed/{videoId}`.

**Past papers.** In the web app, open a folder with
`navigate('/dashboard', { state: { openFolder: folder } })`. In another client,
call `GET /api/v1/papers/folder-contents?folderPath=...`. Browsing is free.

**Follow-ups.** Each one is a new paid search. Put it in the box and let the
student press Search; don't run it on tap.

**Notices.** Show `notices[].message` above the answer, as is.

## 5. Credits

| What happened | Charged |
|---|---|
| Live search and AI both delivered | 20 |
| Only one of them delivered | 10 |
| Neither delivered, or any error | 0 |
| Same search again within 24 hours | 0, `replayed: true` |
| Opening a saved search | 0 |

- "Same search" means the same words, focus, level and context. Capitals, extra
  spaces and end punctuation don't matter.
- **Search again:** send the original `query`, `result.meta.focus`,
  `result.meta.level` and `refreshOf: searchId`. Put `refresh_cost` on the button.
  It is 20 for a full result. For one that only half worked it is the difference
  (10), so nobody pays more than 20 for one complete result.
- Read the prices from `GET /api/v1/pricing` (public) instead of typing them in:
  `costs.smartSearch`, `smartSearch.partialCost`, `smartSearch.replayHours`.

## 6. Errors

Read `error.code`; show `message`, which is written for students.

| HTTP | `error.code` | What to do |
|---|---|---|
| 400 | `BAD_REQUEST` | Query too short or too long. Show the message. |
| 400 | `INSUFFICIENT_CREDITS` | `error.required` and `error.balance` hold the numbers. Offer a top-up. |
| 401 | `INVALID_TOKEN` | Refresh the token, then sign in again if that fails. |
| 403 | `ACCOUNT_SUSPENDED` | Show the message. |
| 409 | `ALREADY_RUNNING` | The same search is still running, for example after a double tap. Wait 3 to 4 seconds and send it again. |
| 503 | `SERVICE_UNAVAILABLE` | Nothing worked, nothing was charged. Offer "Try again". |

**Dropped connection?** Send exactly the same request again. If the first one
finished, its saved result comes back without a second charge, and
`result.meta.creditsCharged` says what it cost. This holds for `refreshOf` too.

## 7. Saved searches (free)

| Request | Returns |
|---|---|
| `GET /api/v1/ai/search/history?page=1&pageSize=12` | `data`: a list of `{ id, query, enhancedQuery, intentLabel, optionCount, thumbnail, dateCreated }`; paging is in `meta.pagination` |
| `GET /api/v1/ai/search/history/{id}` | The same `data` as a search, with `replayed: true` |
| `DELETE /api/v1/ai/search/history/{id}` | `{ "id": 35 }` |

Saved searches also appear in the student's Saved solutions as readable text.
Their `solution` starts with `<!--uelearn:smart-search:v1:`; open those with the
history endpoint to get the full result back.

## 8. The smallest working client

```jsx
import { useState } from 'react'
import { ApiError, domain, fetchWithAuth } from '../menu/authfetch'
import { renderMarkdown } from '../lib/safeHtml'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function search(body, tries = 20) {
  for (;;) {
    try {
      return await fetchWithAuth(`${domain}/api/v1/ai/search`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
    } catch (err) {
      const again = err.code === 'ALREADY_RUNNING' || err instanceof TypeError // TypeError: the connection dropped
      if (!again || --tries <= 0) throw err
      await wait(4000)
    }
  }
}

export default function MiniSearch() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { setData(await search({ query: new FormData(e.target).get('q') })) }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Please check your internet and try again.') }
    setBusy(false)
  }

  const r = data?.result
  return (
    <form onSubmit={submit}>
      <input name="q" maxLength={500} /> <button disabled={busy}>{busy ? 'Searching…' : 'Search (20 credits)'}</button>
      {error && <p role="alert">{error}</p>}
      {r && <>
        <h2>{r.understanding.enhancedQuery}</h2>
        {r.notices.map((n) => <p key={n.code}>{n.message}</p>)}
        {r.answer && <div dangerouslySetInnerHTML={{ __html: renderMarkdown(r.answer.markdown, { citations: r.options.length }) }} />}
        <ol>{r.options.map((o) => <li key={o.id}><a href={o.url} target="_blank" rel="noopener noreferrer">{o.title}</a><br />{o.why}</li>)}</ol>
      </>}
    </form>
  )
}
```

## 9. What the web app already has

| File | What it does |
|---|---|
| `src/lib/smartSearch.js` | The client: `smartSearch()`, `openSavedSearch()`, `fetchSearchHistory()`, `deleteSavedSearch()`. Handles retries and keeps a running search alive if the student changes page. |
| `src/features/SmartSearch.jsx` | The screen: box, focus chips, progress, errors, history |
| `src/features/smartSearch/Results.jsx`, `OptionCard.jsx` | The results |
| `src/features/styles/smartSearch.css` | Styles. Colours come from the `--hub-*` variables. |
| `src/lib/safeHtml.js` | Markdown to safe HTML, citations, copying as text |
| `src/lib/pricing.js` | `usePricing()`: every price, from the server |

**Opening it from elsewhere**

| Do this | To |
|---|---|
| `navigate('/dashboard/search?q=osmosis&focus=explain')` | Fill in a search. Nothing is charged until the student presses Search. Pass the text through `encodeURIComponent`. |
| `navigate('/dashboard/search?id=35')` | Open a saved one |
| `<SmartSearch embedded courseName={name} context={text} />` | Place it inside another screen, as the solution viewer does |

No packages were added.
