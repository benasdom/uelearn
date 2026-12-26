// The study assistant: tutor, chat, podcast scripts and summaries.
//
// These used to be squeezed out of the quiz generator (there was no other
// endpoint), which answered every question with quiz explanations and charged
// once per 1500 characters. They now have their own endpoint,
// POST /api/v1/ai/assist, which answers properly and counts any length of
// material as ONE request.

import { AuthError, domain, fetchWithAuth } from '../menu/authfetch'
import { emitCredits } from './creditsBus'

const ENDPOINT = `${domain}/api/v1/ai/assist`

async function assist(mode, body) {
  let data
  try {
    data = await fetchWithAuth(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, ...body }),
    })
  } catch (err) {
    if (err instanceof TypeError && !(err instanceof AuthError)) throw new Error('Could not connect. Check your internet and try again.')
    throw err
  }
  emitCredits(data.remaining_credits)
  return { answer: data.answer, remainingCredits: data.remaining_credits }
}

/**
 * AI Tutor. Returns { lesson }:
 *   { title, bigIdea, sections[{heading,body}], analogy, workedExample, mistakes[], checks[{question,answer}], next[] }
 */
export async function askTutor(topic, { level = '', context = '', model } = {}) {
  const { answer, remainingCredits } = await assist('tutor', { topic, level, context, selectedVal: model })
  return { lesson: answer, remainingCredits }
}

/** AI Chat: one more turn. `history` is [{ role: 'user'|'assistant', content }], newest last. */
export async function askChat(history, { context = '', model } = {}) {
  const messages = history.slice(-16).map(({ role, content }) => ({ role, content }))
  const { answer } = await assist('chat', { messages, context: context.trim().slice(0, 12_000), selectedVal: model })
  return { reply: answer.reply, followUps: answer.followUps || [] }
}

/** Two-host podcast script: { title, lines[{ speaker: 'Host A'|'Host B', text }], takeaways[] }. */
export async function generatePodcastScript(topic, { context = '', model } = {}) {
  const { answer } = await assist('podcast', { topic, context, selectedVal: model })
  return answer
}

/** Revision summary: { title, overview, sections[{heading,points[]}], keyTerms[{term,meaning}], likelyQuestions[{question,answer}] }. */
export async function summarise(text, { level = '', model } = {}) {
  const { answer } = await assist('summary', { topic: text, level, selectedVal: model })
  return answer
}
