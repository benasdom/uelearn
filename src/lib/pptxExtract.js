// Reads the text (and speaker notes) out of a PowerPoint .pptx entirely in the
// browser, with no extra dependency. A .pptx is a zip of XML files, so this
// walks the zip's directory, inflates only the slide parts with the browser's
// built-in DecompressionStream, and pulls the text runs out of each slide in
// presentation order.

const td = new TextDecoder('utf-8')

function entities(s) {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

function listEntries(buffer) {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('not a valid .pptx file')
  const count = view.getUint16(eocd + 10, true)
  let p = view.getUint32(eocd + 16, true)
  const entries = new Map()
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break
    const method = view.getUint16(p + 10, true)
    const compSize = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const localOff = view.getUint32(p + 42, true)
    const name = td.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    entries.set(name, { method, compSize, localOff })
    p += 46 + nameLen + extraLen + commentLen
  }
  return { entries, view, bytes }
}

async function readEntry(zip, name) {
  const e = zip.entries.get(name)
  if (!e) return ''
  const { view, bytes } = zip
  const start = e.localOff + 30 + view.getUint16(e.localOff + 26, true) + view.getUint16(e.localOff + 28, true)
  const data = bytes.subarray(start, start + e.compSize)
  if (e.method === 0) return td.decode(data)
  if (e.method !== 8) throw new Error('unsupported compression in .pptx')
  if (typeof DecompressionStream === 'undefined') throw new Error('this browser is too old to open .pptx — update it, or save the slides as PDF')
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return td.decode(await new Response(stream).arrayBuffer())
}

function paragraphsOf(xml) {
  const out = []
  const paras = xml.match(/<a:p[ >][\s\S]*?<\/a:p>/g) || []
  paras.forEach((p) => {
    const runs = [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => entities(m[1]))
    const line = runs.join('').replace(/\s+/g, ' ').trim()
    if (line) out.push(line)
  })
  return out
}

/** Slide parts in presentation order (falls back to numeric file order). */
async function slideOrder(zip) {
  const numeric = [...zip.entries.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml/)[1]) - Number(b.match(/(\d+)\.xml/)[1]))
  try {
    const pres = await readEntry(zip, 'ppt/presentation.xml')
    const rels = await readEntry(zip, 'ppt/_rels/presentation.xml.rels')
    const ids = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => m[1])
    const target = {}
    ;[...rels.matchAll(/<Relationship\b[^>]*>/g)].forEach((m) => {
      const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
      const t = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
      if (id && t) target[id] = t.startsWith('/') ? t.slice(1) : `ppt/${t.replace(/^\.\//, '')}`
    })
    const ordered = ids.map((id) => target[id]).filter((t) => t && zip.entries.has(t))
    return ordered.length ? ordered : numeric
  } catch {
    return numeric
  }
}

async function notesFor(zip, slidePath) {
  const relPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels'
  const rels = await readEntry(zip, relPath)
  const m = /Target="([^"]*notesSlides\/[^"]+)"/.exec(rels)
  if (!m) return []
  const notePath = `ppt/${m[1].replace(/^\.\.\//, '')}`
  const xml = await readEntry(zip, notePath)
  // notes pages also carry the slide-number / thumbnail placeholders; keep real text only
  return paragraphsOf(xml).filter((l) => !/^\d+$/.test(l))
}

/**
 * @param {ArrayBuffer} buffer
 * @param {(p:number)=>void} [onProgress]
 * @returns {Promise<string>} "Slide 1 … Slide 2 …" plain text
 */
export async function extractPptxText(buffer, onProgress) {
  const zip = listEntries(buffer)
  const slides = await slideOrder(zip)
  if (!slides.length) throw new Error('no slides found in this file')
  const parts = []
  for (let i = 0; i < slides.length; i++) {
    const xml = await readEntry(zip, slides[i])
    const lines = paragraphsOf(xml)
    const notes = await notesFor(zip, slides[i]).catch(() => [])
    if (lines.length || notes.length) {
      parts.push([`Slide ${i + 1}`, ...lines, ...(notes.length ? [`Speaker notes: ${notes.join(' ')}`] : [])].join('\n'))
    }
    onProgress?.((i + 1) / slides.length)
    if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0)) // keep the page responsive on big decks
  }
  return parts.join('\n\n').trim()
}
