import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeftOutlined, CloseOutlined, StarFilled, CrownFilled, ThunderboltFilled, WalletFilled, RocketFilled } from '@ant-design/icons'
import { getUserState } from './authfetch'
import { onCredits } from '../lib/creditsBus'
import { claimWhenReady, fetchPurchases, payInPopup, startCheckout } from '../lib/payments'
import { amountForCredits, betterRate, creditsForAmount, formatGhs, rateFor, usePricing } from '../lib/pricing'
import mainlogo from '/imgs/titled.png'
import stat1 from '/imgs/bob.jpg'
import stat2 from '/imgs/jessy.jpg'
import stat3 from '/imgs/jess.jpg'
import stat4 from '/imgs/jude.jpg'

import LoadComponent from "../Loadcomponent";
import './styles/Payment.css'

// Set this to a future date to show a countdown on the page. Once it has
// passed the badge disappears by itself.
const PROMO_ENDS = new Date("Jan 2, 2026 00:00:00").getTime();

const Payment = ({ setcredits }) => {
  const pricing = usePricing();
  const navigate = useNavigate();
  const [credits, setCreditsDisplay] = useState(() => getUserState().credits || 0);
  const [busy, setBusy] = useState("");           // what is happening, shown over the page
  const [notice, setNotice] = useState(null);     // { tone: 'good' | 'bad' | 'wait', text }
  const [manual, setManual] = useState(null);     // { url, reference } when the popup can't open
  const [historyKey, refreshHistory] = useState(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Any balance change, here or from another feature, shows straight away.
  useEffect(() => onCredits((n) => { setCreditsDisplay(n); setcredits?.(n); }), [setcredits]);

  const finish = useCallback(async (reference, { closed = false } = {}) => {
    setBusy(closed ? "Checking your payment" : "Adding your credits");
    try {
      const done = await claimWhenReady(reference, {
        // After closing the window, one look is enough unless Paystack says it's on its way.
        onWaiting: () => mounted.current && setBusy("Waiting for your payment to be confirmed. If you paid with mobile money, approve it on your phone."),
      });
      if (!mounted.current) return;
      setManual(null);
      setNotice({ tone: 'good', text: `${done.added.toLocaleString()} credits added. You now have ${done.credits.toLocaleString()}.` });
    } catch (err) {
      if (!mounted.current) return;
      setNotice(closed && err.code === 'PAYMENT_FAILED'
        ? { tone: 'wait', text: "No payment was made. Nothing was charged." }
        : { tone: err.code === 'PAYMENT_PENDING' ? 'wait' : 'bad', text: err.code === 'PAYMENT_PENDING' ? "Your payment is still being confirmed. Your credits will appear here once it goes through; you can close this page." : err.message });
    } finally {
      if (mounted.current) { setBusy(""); refreshHistory((n) => n + 1); }
    }
  }, []);

  const pay = async (product) => {
    setBusy("Opening the payment window");
    setNotice(null);
    setManual(null);
    let checkout;
    try {
      checkout = await startCheckout(product);
    } catch (err) {
      setBusy("");
      setNotice({ tone: 'bad', text: err.message || "Could not start the payment. Please try again." });
      return;
    }
    try {
      setBusy("");
      const outcome = await payInPopup(checkout.accessCode);
      await finish(checkout.reference, { closed: outcome === 'closed' });
    } catch {
      setManual({ url: checkout.authorizationUrl, reference: checkout.reference });
    }
  };

  // A payment finished after the page was closed (common with mobile money) is
  // picked up quietly the next time they come here.
  useEffect(() => {
    let live = true;
    (async () => {
      const { items } = await fetchPurchases({ status: 'PENDING', pageSize: 3 });
      const recent = items.filter((p) => Date.now() - new Date(`${p.dateCreated}Z`).getTime() < 3 * 24 * 3600 * 1000);
      let added = 0;
      for (const p of recent) {
        const done = await claimWhenReady(p.reference, { patience: 0 }).catch(() => null);
        added += done?.added || 0;
      }
      if (live && added) {
        setNotice({ tone: 'good', text: `We found a payment you finished earlier: ${added.toLocaleString()} credits added.` });
        refreshHistory((n) => n + 1);
      }
    })().catch(() => { /* offline or signed out: nothing to pick up */ });
    return () => { live = false; };
  }, []);

  // This page usually opens in its own tab, so "back" closes it when it can.
  const leave = () => {
    if (window.history.length > 1) { navigate(-1); return; }
    window.close();
    setTimeout(() => navigate('/dashboard'), 200); // the browser didn't allow closing
  };

  return (
    <div className="pay-page">
      <div className="pay-card">
        <div className="pay-dotgrid" aria-hidden="true" />
        <div className="pay-glow" aria-hidden="true" />

        <button
          type="button"
          className="pay-return"
          onClick={leave}
          aria-label="Go back"
          style={{
            position: "fixed",
            top: 16,
            left: 16,
            zIndex: 1000,
          }}
        >
          <ArrowLeftOutlined />
        </button>

        <div className="pay-header">
          <h2 className="pay-title">Top up credits</h2>
          <Promo />
          <p className="pay-credits">
            <span className="pay-icon-chip"><ThunderboltFilled style={{ color: "#FFD700" }} /></span>
            Your credits <strong>{Number(credits).toLocaleString()}</strong>
          </p>
        </div>

        {notice && (
          <div className={`pay-notice is-${notice.tone}`} role={notice.tone === 'bad' ? 'alert' : 'status'}>
            <span>{notice.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><CloseOutlined /></button>
          </div>
        )}
        {manual && (
          <div className="pay-notice is-wait" role="status">
            <span>The payment window was blocked. You can pay on Paystack’s own page, then come back and press “I’ve paid”.</span>
            <a className="pay-mini" href={manual.url} target="_blank" rel="noopener noreferrer">Open payment page</a>
            <button type="button" className="pay-mini" onClick={() => finish(manual.reference)}>I’ve paid</button>
          </div>
        )}

        <AnyAmount pricing={pricing} disabled={!!busy} onPay={pay} />

        <h3 className="pay-subtitle">Or pick a pack</h3>
        <div className="pay-grid">
          {PACKS.map((pack) => {
            const live = pricing.tiers.find((t) => t.name === pack.name);
            return (
              <div key={pack.name} className="pay-tier">
                <div className="pay-tier-image-wrap">
                  <img src={pack.image} className="pay-tier-image" alt="" />
                </div>
                <div className="pay-tier-name">
                  <span className="pay-tier-icon">{pack.icon}</span>
                  {pack.name}
                </div>
                <div className="pay-tier-price">
                  {pack.oldPrice && <span className="pay-tier-price-old">{pack.oldPrice}</span>}
                  <span className="pay-tier-price-new">{live ? `${formatGhs(live.priceGhs)}${pack.suffix || ''}` : 'Free'}</span>
                </div>
                <ul className="pay-tier-features">
                  {live && <li className="pay-tier-feature"><span className="pay-check">✔</span> {live.credits.toLocaleString()} credits</li>}
                  {pack.description.map((item) => (
                    <li key={item} className="pay-tier-feature">
                      <span className="pay-check">✔</span> {item}
                    </li>
                  ))}
                </ul>
                <button
                  className={`pay-cta${live ? '' : ' pay-cta-active'}`}
                  onClick={() => live && pay({ tierName: pack.name })}
                  disabled={!live || !!busy}
                >
                  {live ? pack.button : "Active"}
                </button>
              </div>
            );
          })}
        </div>

        <History key={historyKey} onCheck={(reference) => finish(reference)} />
      </div>

      {busy && <div className="pay-busy" role="status">{busy}{/[.!?]$/.test(busy) ? '' : '…'}</div>}
      <LoadComponent opacity={busy ? 1 : 0} indexed={busy ? 100 : -100} mainlogo={mainlogo} />
    </div>
  );
};

// ─── any amount ──────────────────────────────────────────────────────────────

// Type cedis or credits; the other box follows. The server works the price out
// again from what is actually paid, so nothing here can be tampered with.
function AnyAmount({ pricing, disabled, onPay }) {
  const topUp = pricing.customTopUp;
  const [params] = useSearchParams();
  const [edited, setEdited] = useState(() => (Number(params.get('credits')) > 0 ? { credits: params.get('credits') } : { ghs: params.get('amount') || '100' }));

  const ghsText = edited.ghs ?? (Number(edited.credits) > 0 ? String(amountForCredits(edited.credits, topUp)) : '');
  const amount = /^\d+(\.\d{1,2})?$/.test(ghsText.trim()) ? Number(ghsText) : NaN;
  const credits = Number.isFinite(amount) ? creditsForAmount(amount, topUp) : 0;
  const creditsText = edited.credits ?? (credits ? String(credits) : '');

  const problem = ghsText.trim() === '' ? null
    : !Number.isFinite(amount) ? "Enter an amount like 75 or 75.50."
    : amount < topUp.minGhs ? `The smallest top-up is ${formatGhs(topUp.minGhs)}.`
    : amount > topUp.maxGhs ? `The largest single top-up is ${formatGhs(topUp.maxGhs)}. You can pay more than once.`
    : null;
  const ready = Number.isFinite(amount) && !problem;
  const better = ready ? betterRate(amount, topUp) : null;

  const submit = (e) => {
    e.preventDefault();
    if (ready && !disabled) onPay({ amountGhs: amount });
  };

  return (
    <form className="pay-any" onSubmit={submit} aria-label="Pay any amount">
      <div className="pay-any__intro">
        <h3>Pay any amount</h3>
        <p>Type what you want to pay, or how many credits you need.</p>
      </div>

      <div className="pay-any__fields">
        <label className="pay-field">
          <span>You pay</span>
          <span className="pay-field__box"><b>GHS</b>
            <input inputMode="decimal" autoComplete="off" value={ghsText} aria-invalid={!!problem} aria-describedby="pay-any-help" onChange={(e) => setEdited({ ghs: e.target.value.replace(/[^\d.]/g, '').slice(0, 8) })} />
          </span>
        </label>
        <span className="pay-any__eq" aria-hidden="true">=</span>
        <label className="pay-field">
          <span>You get</span>
          <span className="pay-field__box"><ThunderboltFilled style={{ color: "#FFD700" }} />
            <input inputMode="numeric" autoComplete="off" value={creditsText} aria-describedby="pay-any-help" onChange={(e) => setEdited({ credits: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
            <b>credits</b>
          </span>
        </label>
        <button type="submit" className="pay-cta pay-any__go" disabled={!ready || disabled}>{ready ? `Pay ${formatGhs(amount)}` : 'Pay'}</button>
      </div>

      <div className="pay-any__quick" role="group" aria-label="Quick amounts">
        {topUp.suggestions.map((n) => (
          <button key={n} type="button" className={amount === n ? 'is-on' : ''} aria-pressed={amount === n} onClick={() => setEdited({ ghs: String(n) })}>{formatGhs(n)}</button>
        ))}
      </div>

      <p id="pay-any-help" className={`pay-any__help ${problem ? 'is-bad' : ''}`} role={problem ? 'alert' : undefined}>
        {problem || (ready ? (
          <>
            {rateFor(amount, topUp)} credits per cedi. That covers about {Math.floor(credits / pricing.costs.solution).toLocaleString()} solved papers or {Math.floor(credits / pricing.costs.smartSearch).toLocaleString()} Smart Searches.
            {better && <> <button type="button" className="pay-any__better" onClick={() => setEdited({ ghs: String(better.fromGhs) })}>Pay {formatGhs(better.fromGhs)} and get {better.credits.toLocaleString()} credits ({better.creditsPerGhs} per cedi)</button></>}
          </>
        ) : `From ${formatGhs(topUp.minGhs)} to ${formatGhs(topUp.maxGhs)}.`)}
      </p>
    </form>
  );
}

// ─── history ─────────────────────────────────────────────────────────────────

const STATUS = { VERIFIED: 'Paid', PENDING: 'Not finished', FAILED: 'Failed' };

function History({ onCheck }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let live = true;
    fetchPurchases({ pageSize: 10 }).then((r) => { if (live) setItems(r.items); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!items.length) return null;
  return (
    <details className="pay-history">
      <summary>Your payments</summary>
      <ul>
        {items.map((p) => (
          <li key={p.reference}>
            <span className="pay-history__what">
              <strong>{formatGhs(p.priceGhs)}</strong>
              <span>{Number(p.credits_purchased).toLocaleString()} credits, {new Date(`${p.dateCreated}Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </span>
            <span className={`pay-status is-${p.status}`}>{STATUS[p.status] || p.status}</span>
            {p.status !== 'VERIFIED' && <button type="button" className="pay-mini" onClick={() => onCheck(p.reference)}>I paid this</button>}
          </li>
        ))}
      </ul>
    </details>
  );
}

// ─── promo countdown ─────────────────────────────────────────────────────────

function Promo() {
  const [left, setLeft] = useState(() => PROMO_ENDS - Date.now());
  const on = left > 0;
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setLeft(PROMO_ENDS - Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  if (!on) return null;
  const s = Math.floor(left / 1000);
  return <p className="pay-promo">🎟️ {Math.floor(s / 86400)}d {Math.floor(s / 3600) % 24}h {Math.floor(s / 60) % 60}m {s % 60}s left</p>;
}

// ─── packs ───────────────────────────────────────────────────────────────────
// Prices and credits come from the backend (TIER_CONFIG in constants.py). This is
// only how each pack looks. "Normal User" isn't for sale, so it has no price there.

const gold = { color: "#FFD700" };
const PACKS = [
  { name: "Normal User", icon: <StarFilled style={gold} />, image: stat1, description: ["Access to referral tools", "Basic analytics"] },
  { name: "Credit Pack", icon: <WalletFilled style={gold} />, image: stat2, description: ["Standard support", "No expiry"], button: "Buy now" },
  { name: "Premium User", icon: <CrownFilled style={gold} />, image: stat3, oldPrice: "GHS 20/month", suffix: " lifetime", description: ["Access to referral tools", "Priority support"], button: "Upgrade" },
  { name: "Affiliate", icon: <RocketFilled style={gold} />, image: stat4, oldPrice: "GHS 70/month", suffix: " lifetime", description: ["All Premium features", "Monthly earns: 1.5k-2k cedis"], button: "Go Pro" },
];

export default Payment;
