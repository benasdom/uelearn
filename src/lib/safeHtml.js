// Turns Markdown written by an AI model into HTML that is safe to put on the page.
//
// `marked` passes raw HTML straight through, and these answers are built from
// web pages anybody can write, so nothing is trusted: the result is parsed in a
// document that isn't on screen, and only the tags below survive, with no
// attributes except http(s) links. Scripts, styles, frames and event handlers
// never reach the page.

import { marked } from 'marked'

const KEEP = new Set('P BR HR H1 H2 H3 H4 H5 H6 UL OL LI STRONG B EM I DEL CODE PRE BLOCKQUOTE TABLE THEAD TBODY TR TH TD A SUP SUB'.split(' '))
const DROP = new Set('SCRIPT STYLE IFRAME OBJECT EMBED TEMPLATE NOSCRIPT SVG MATH FORM TEXTAREA SELECT TITLE HEAD LINK META BASE'.split(' '))

function clean(node) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === 3) continue
    const tag = child.nodeType === 1 ? child.tagName.toUpperCase() : ''
    if (!tag || DROP.has(tag)) { child.remove(); continue }
    clean(child)
    if (!KEEP.has(tag)) { child.replaceWith(...child.childNodes); continue }
    const href = tag === 'A' ? child.getAttribute('href') || '' : ''
    for (const { name } of [...child.attributes]) child.removeAttribute(name)
    if (/^https?:\/\//i.test(href)) {
      child.setAttribute('href', href)
      child.setAttribute('target', '_blank')
      child.setAttribute('rel', 'noopener noreferrer nofollow')
    }
  }
}

// Replaces every match of `pattern` (one capture group) in the text, outside code and links.
function replaceInText(doc, pattern, make) {
  const walker = doc.createTreeWalker(doc.body, 4 /* text */)
  const texts = []
  while (walker.nextNode()) texts.push(walker.currentNode)
  for (const text of texts) {
    if (text.parentElement.closest('code, pre, a, .ai-cite')) continue
    const parts = text.data.split(pattern)
    if (parts.length > 1) text.replaceWith(...parts.flatMap((part, i) => (i % 2 ? make(part) : part)))
  }
}

// "[^2]" becomes a small button that jumps to source 2. Plain "[5, 2, 4]" stays
// text: in a computing answer that is an array, not a list of sources.
const CITATION = /\[\^(\d{1,2})\]/
const EVERY_CITATION = /\[\^(\d{1,2})\]/g
const citeButtons = (doc, max) => (number) => {
  const n = Number(number)
  if (n < 1 || n > max) return []
  const b = doc.createElement('button')
  b.type = 'button'
  b.className = 'ai-cite'
  b.dataset.cite = n
  b.setAttribute('aria-label', `Go to source ${n}`)
  b.textContent = n
  return [b]
}

// Symbols like x̄ and p̂ are a letter plus an accent. The reading font puts the
// accent beside the letter, so these get a font that places it on top.
const ACCENTED = /(\p{L}\p{M}+)/u
const mathSpan = (doc) => (symbol) => {
  const span = doc.createElement('span')
  span.className = 'ai-sym'
  span.textContent = symbol
  return [span]
}

/**
 * Safe HTML for dangerouslySetInnerHTML.
 * @param {string} markdown
 * @param {{ citations?: number }} [opts] how many numbered sources exist; turns [^n] into buttons
 */
export function renderMarkdown(markdown, { citations = 0 } = {}) {
  const text = String(markdown ?? '')
  try {
    const doc = new DOMParser().parseFromString(marked.parse(text, { gfm: true, breaks: true }), 'text/html')
    clean(doc.body)
    if (citations) replaceInText(doc, CITATION, citeButtons(doc, citations))
    if (/\p{M}/u.test(text)) replaceInText(doc, ACCENTED, mathSpan(doc))
    return doc.body.innerHTML
  } catch {
    return text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  }
}

/** "[^2]" as "[2]", for text that leaves the page. */
export const plainCitations = (text) => String(text ?? '').replace(EVERY_CITATION, '[$1]')

/**
 * The same Markdown as plain words, for reading aloud, copying or feeding a quiz.
 * Source numbers are left out, or written as [2] if `citations` is true.
 */
export function markdownToText(markdown, { citations = false } = {}) {
  const source = String(markdown ?? '')
  const doc = new DOMParser().parseFromString(renderMarkdown(citations ? plainCitations(source) : source.replace(/\s?\[\^\d{1,2}\]/g, '')), 'text/html')
  doc.querySelectorAll('li').forEach((li) => li.prepend('• '))
  doc.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,tr,br,pre,blockquote').forEach((el) => el.after('\n'))
  doc.querySelectorAll('td,th').forEach((el) => el.after('  '))
  return doc.body.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Copies text, also where the async clipboard is blocked (http, older webviews). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.cssText = 'position:fixed;opacity:0'
    document.body.append(area)
    area.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { /* not allowed */ }
    area.remove()
    return ok
  }
}
