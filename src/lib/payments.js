// Buying credits.
//
//   1. startCheckout()  our server opens the payment, so it decides the price
//   2. payInPopup()     Paystack takes the money
//   3. claim()          our server checks with Paystack and adds the credits
//
// Step 3 can be repeated safely: a payment is only ever turned into credits
// once, whoever asks first (this page, another tab, or Paystack's own webhook).

import PaystackPop from '@paystack/inline-js'
import { ApiError, domain, fetchWithAuth, fetchWithAuthEnvelope } from '../menu/authfetch'
import { emitCredits } from './creditsBus'

const CREDITS = `${domain}/api/v1/user/credits`
const JSON_HEADERS = { 'Content-Type': 'application/json' }

/**
 * @param {{ tierName: string } | { amountGhs: number } | { credits: number }} product
 * @returns {Promise<{ reference, accessCode, authorizationUrl, tierName, amountGhs, credits }>}
 */
export const startCheckout = (product) =>
  fetchWithAuth(`${CREDITS}/checkout`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(product) })

/** Opens Paystack's window. Resolves 'paid' or 'closed'; rejects if the window can't open. */
export function payInPopup(accessCode) {
  return new Promise((resolve, reject) => {
    new PaystackPop().resumeTransaction(accessCode, {
      onSuccess: () => resolve('paid'),
      onCancel: () => resolve('closed'),
      onError: (error) => reject(new Error(error?.message || 'The payment window could not open.')),
    })
  })
}

/** Turns a finished payment into credits. → { credits, added, tier_name, reference } */
export async function claim(reference) {
  const data = await fetchWithAuth(CREDITS, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ reference }) })
  emitCredits(data.credits)
  return data
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Claims, waiting for slow confirmations. Mobile money is often approved on the
 * phone but takes a little while to reach Paystack.
 * @param {{ patience?: number, onWaiting?: () => void }} [opts] patience in milliseconds
 */
export async function claimWhenReady(reference, { patience = 120_000, onWaiting } = {}) {
  const giveUp = Date.now() + patience
  for (;;) {
    try {
      return await claim(reference)
    } catch (err) {
      const notYet = !(err instanceof ApiError) || err.code === 'PAYMENT_PENDING' || err.isTransient
      if (!notYet || Date.now() >= giveUp) throw err
      onWaiting?.()
      await wait(4000)
    }
  }
}

/** This student's payments, newest first. */
export async function fetchPurchases({ page = 1, pageSize = 10, status = '' } = {}) {
  const { data, meta } = await fetchWithAuthEnvelope(`${CREDITS}/purchases?page=${page}&pageSize=${pageSize}${status ? `&status=${status}` : ''}`)
  return { items: Array.isArray(data) ? data : [], hasNext: !!meta?.pagination?.hasNext }
}
