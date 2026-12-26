// Every price in the app, in one place. The numbers come from the backend
// (GET /api/v1/pricing), so changing a price there changes it on screen too.
// The values below only show until that answer arrives, or if it can't be reached.

import { useEffect, useState } from 'react'
import { domain, safeJson } from '../menu/authfetch'

const FALLBACK = {
  currency: 'GHS',
  costs: { solution: 10, quiz: 10, assistant: 10, smartSearch: 20, image: 40, video: 250 },
  tiers: [
    { name: 'Credit Pack', credits: 200, priceGhs: 25 },
    { name: 'Premium User', credits: 600, priceGhs: 50 },
    { name: 'Affiliate', credits: 1500, priceGhs: 500 },
  ],
  customTopUp: {
    tierName: 'Custom Top-up',
    minGhs: 5,
    maxGhs: 5000,
    rates: [{ fromGhs: 0, creditsPerGhs: 8 }, { fromGhs: 50, creditsPerGhs: 12 }],
    suggestions: [10, 50, 100, 200, 500],
  },
  smartSearch: { replayHours: 24, partialCost: 10 },
}

let current = FALLBACK
let request = null
const listeners = new Set()

function load() {
  if (request) return request
  request = fetch(`${domain}/api/v1/pricing`)
    .then(async (res) => {
      const body = res.ok ? await safeJson(res) : null
      if (!body?.data?.costs) throw new Error('No pricing')
      current = { ...FALLBACK, ...body.data }
      listeners.forEach((fn) => fn(current))
    })
    .catch(() => { request = null }) // offline: keep the fallback, try again next time
  return request
}

/** Live prices: { costs, tiers, customTopUp, smartSearch, currency }. */
export function usePricing() {
  const [pricing, setPricing] = useState(current)
  useEffect(() => {
    listeners.add(setPricing)
    setPricing(current)
    load()
    return () => listeners.delete(setPricing)
  }, [])
  return pricing
}

// ── Custom top-up arithmetic ────────────────────────────────────────────────
// Mirrors billing.py so the preview matches what the server will add. Done in
// whole pesewas: 0.1 + 0.2 style rounding must never cost someone a credit.
// The server recalculates from the amount actually paid, so this is display only.

const pesewas = (ghs) => Math.round(Number(ghs) * 100)
const milli = (rate) => Math.round(rate * 1000)

export function rateFor(amountGhs, topUp) {
  let rate = topUp.rates[0].creditsPerGhs
  for (const band of topUp.rates) if (pesewas(amountGhs) >= pesewas(band.fromGhs)) rate = band.creditsPerGhs
  return rate
}

export function creditsForAmount(amountGhs, topUp) {
  const p = pesewas(amountGhs)
  if (!Number.isFinite(p) || p <= 0) return 0
  return Math.floor((p * milli(rateFor(amountGhs, topUp))) / 100_000)
}

/** The cheapest amount in GHS that buys at least `credits`. */
export function amountForCredits(credits, topUp) {
  const n = Math.floor(Number(credits))
  if (!Number.isFinite(n) || n <= 0) return 0
  const options = []
  topUp.rates.forEach((band, i) => {
    const amount = Math.max(Math.ceil((n * 100_000) / milli(band.creditsPerGhs)), pesewas(band.fromGhs))
    const ceiling = topUp.rates[i + 1] ? pesewas(topUp.rates[i + 1].fromGhs) : Infinity
    if (amount < ceiling) options.push(amount)
  })
  return Math.max(Math.min(...options), pesewas(topUp.minGhs)) / 100
}

/** The next band up, when paying a little more gets a better rate. */
export function betterRate(amountGhs, topUp) {
  const now = rateFor(amountGhs, topUp)
  const next = topUp.rates.find((b) => pesewas(b.fromGhs) > pesewas(amountGhs) && b.creditsPerGhs > now)
  return next ? { ...next, credits: creditsForAmount(next.fromGhs, topUp) } : null
}

export const formatGhs = (n) => `GHS ${Number(n).toLocaleString('en-GH', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`
