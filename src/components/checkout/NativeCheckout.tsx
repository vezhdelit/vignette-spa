import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  loadStripe,
  type Appearance,
  type Stripe,
  type StripeExpressCheckoutElementConfirmEvent,
  type StripeExpressCheckoutElementReadyEvent,
} from "@stripe/stripe-js"
import {
  Elements,
  ExpressCheckoutElement,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js"
import { loadScript, type PayPalNamespace } from "@paypal/paypal-js"
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FlaskConical,
  Lock,
  Share2,
  ShieldCheck,
  TriangleAlert,
  Wallet,
} from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { MethodButton } from "@/components/checkout/MethodButton"
import { useT, type MessageKey } from "@/i18n"
import { apiErrorMessage } from "@/lib/api"
import { usableDisplay, usableMethods } from "@/lib/checkout-methods"
import { countryLabel, Flag, FlagCircle, FlagRect } from "@/lib/countries"
import { formatCents, formatDotDate, formatDotDateTime, periodLabel } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  useCheckoutConfig,
  useCreateMonobankInvoice,
  usePayPalCapture,
  useSimulateCheckout,
  useSyncCheckout,
} from "@/queries/checkout"
import { useCheckoutOrders } from "@/queries/orders"
import type {
  Checkout,
  CheckoutMethod,
  CheckoutRouting,
  MonobankCheckoutMethod,
  Order,
  PayPalCheckoutMethod,
  Policy,
  StripeCheckoutMethod,
  StripeOffer,
} from "@/types/api"

/**
 * The native payment sheet (docs/checkout/README.md), laid out like the iOS
 * app's sheet: one white card, no tabs.
 *
 *   1. what is being paid for — the plate, the total, and a line that opens
 *      into the vignettes, the Green Card and Flex;
 *   2. the server's FIRST method, in full: for Stripe the Apple Pay /
 *      Google Pay buttons (Stripe's own, as Apple's and Google's rules ask),
 *      "or pay by card", the card form and the Pay button; for Monobank its
 *      button;
 *   3. "Other ways to pay": every other method — a local one (Monobank) as
 *      the server styles it (`display`, MethodButton), PayPal and Link side
 *      by side as their own official buttons — then the link to pay on
 *      another device (orders only).
 *
 * Nothing here decides that money arrived: a confirmed card or a captured
 * PayPal order asks the server to re-read the checkout (`sync`), and the
 * caller's poll of the checkout / the order status / the top-up is what
 * flips the sheet to its success screen. A decline is reported through
 * `onAttemptFailed` so the caller can log it with its own context.
 *
 * In sandbox the sheet also offers to simulate a method's outcome
 * (`…/simulate`), so every branch is testable without a card.
 *
 * Payment routing (docs/checkout/payment-routing.md): the server decides, the
 * sheet only follows. `methods` keep the server's order (the first is the one
 * it wants up front), an entry this app does not know — Hutko, before its
 * pane exists — is skipped, Stripe's `offers` without "card" shows the wallet
 * buttons with no card form, and `routing` is a caption for whoever is
 * testing, never an input.
 */
export function NativeCheckout({
  checkout,
  paymentLink,
  onAttemptFailed,
}: {
  checkout: Checkout
  /** the hosted page — always offered as the fallback */
  paymentLink: string | null
  /** a decline or a provider failure, with a stable reason ("declined", "provider_error") */
  onAttemptFailed?: (reason: string, provider: CheckoutMethod["provider"]) => void
}) {
  const { t } = useT()
  const methods = usableMethods(checkout.methods)
  const amount = formatCents(checkout.amount.due, checkout.amount.currency)
  // the link to hand on: an order's hosted page (a top-up is the buyer's own
  // wallet, nobody else's to pay)
  const shareable = checkout.kind === "order_batch" ? (paymentLink ?? checkout.hosted?.url ?? null) : null
  const sandbox = checkout.env === "sandbox"
  const [linkOpen, setLinkOpen] = useState(false)
  // whether Stripe has a Link button for this device and intent (null: not known yet)
  const [linkAvailable, setLinkAvailable] = useState<boolean | null>(null)

  const failed = (provider: CheckoutMethod["provider"]) => (reason: string) =>
    onAttemptFailed?.(reason, provider)

  const [primary, ...rest] = methods
  const stripe = methods.find((m): m is StripeCheckoutMethod => m.provider === "stripe") ?? null
  const paypal = methods.find((m): m is PayPalCheckoutMethod => m.provider === "paypal") ?? null
  // PayPal and Link are the small official buttons, paired on one row; every
  // other method after the first takes the full width
  const others = rest.filter((m) => m.provider !== "paypal")
  const paypalBelow = paypal !== null && primary?.provider !== "paypal"
  const linkOffered = stripe !== null && offers(stripe, "link") && Boolean(stripe.publishable_key)
  const pairRow = paypalBelow || (linkOffered && linkAvailable !== false)

  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
      <div className="flex flex-col gap-4 rounded-[26px] bg-white p-4 shadow-[0_12px_32px_rgba(15,28,63,0.18)]">
        <OrderSummary checkout={checkout} />

        {!primary && (
          <div className="flex items-center justify-center py-6">
            <Spinner className="size-8 text-brand" />
          </div>
        )}
        {primary && (
          <MethodBlock
            key={methodKey(primary)}
            checkoutId={checkout.id}
            method={primary}
            amount={amount}
            onFailed={failed(primary.provider)}
          />
        )}

        {(others.length > 0 || pairRow || shareable) && (
          <section className="space-y-2.5">
            <h3 className="text-[12px] font-bold tracking-[0.06em] text-navy-soft uppercase">
              {t("payment.otherWays")}
            </h3>
            {others.map((m) => (
              <MethodBlock
                key={methodKey(m)}
                checkoutId={checkout.id}
                method={m}
                amount={amount}
                onFailed={failed(m.provider)}
              />
            ))}
            {pairRow && (
              <div className="flex gap-2">
                {paypalBelow && paypal && (
                  <div className="min-w-0 flex-1">
                    <PayPalPane
                      key={paypal.order_id}
                      checkoutId={checkout.id}
                      method={paypal}
                      onFailed={failed("paypal")}
                    />
                  </div>
                )}
                {linkOffered && stripe && (
                  <div className={cn("min-w-0 flex-1", linkAvailable === false && "hidden")}>
                    <StripeExpress
                      key={stripe.client_secret}
                      checkoutId={checkout.id}
                      method={stripe}
                      wallets={["link"]}
                      onFailed={failed("stripe")}
                      onAvailable={setLinkAvailable}
                    />
                  </div>
                )}
              </div>
            )}
            {shareable && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={linkOpen}
                  onClick={() => setLinkOpen((v) => !v)}
                  className="flex w-full items-center justify-center gap-1.5 py-1.5 text-[13px] font-bold text-brand"
                >
                  <Share2 className="size-3.5" />
                  {t("payment.link.toggle")}
                  <ChevronDown className={cn("size-4 transition-transform", linkOpen && "rotate-180")} />
                </button>
                {linkOpen && (
                  <div className="mt-2 rounded-2xl bg-[#F3F5F8] p-3">
                    <LinkPane url={shareable} expiresAt={checkout.expires_at} amount={amount} />
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {sandbox && methods.length > 0 && <SandboxSimulate checkoutId={checkout.id} methods={methods} />}

        <div className="space-y-1">
          <p className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-navy-soft">
            <Lock className="size-3" />
            {t("payment.secureNote")}
          </p>
          {checkout.routing && <RoutingCaption routing={checkout.routing} />}
        </div>
      </div>

      {paymentLink && (
        <a
          href={paymentLink}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-1.5 py-1 text-[13px] font-semibold text-white/80 underline-offset-2 hover:underline"
        >
          <ExternalLink className="size-3.5" />
          {t("payment.hosted.open")}
        </a>
      )}
    </div>
  )
}

/** a method's own identity: a new intent / order / invoice remounts its block */
function methodKey(method: CheckoutMethod): string {
  if (method.provider === "stripe") return `stripe:${method.client_secret}`
  if (method.provider === "paypal") return `paypal:${method.order_id ?? ""}`
  return method.provider
}

function MethodBlock({
  checkoutId,
  method,
  amount,
  onFailed,
}: {
  checkoutId: string
  method: CheckoutMethod
  amount: string
  onFailed: (reason: string) => void
}) {
  if (method.provider === "stripe") {
    return <StripeBlock checkoutId={checkoutId} method={method} amount={amount} onFailed={onFailed} />
  }
  if (method.provider === "paypal") {
    return <PayPalPane checkoutId={checkoutId} method={method} onFailed={onFailed} />
  }
  return <MonobankPane checkoutId={checkoutId} method={method} onFailed={onFailed} />
}

const METHOD_LABEL: Record<CheckoutMethod["provider"], MessageKey> = {
  stripe: "payment.method.card",
  paypal: "payment.method.paypal",
  monobank: "payment.method.monobank",
}

/**
 * The Stripe ways this method may show, known values only; null when the
 * server set no limit (everything).
 */
function stripeOffers(method: StripeCheckoutMethod): StripeOffer[] | null {
  if (!Array.isArray(method.offers)) return null
  const known = method.offers.filter((o): o is StripeOffer =>
    ["card", "apple_pay", "google_pay", "link"].includes(o)
  )
  // a list of nothing we know is no instruction we can follow: show it all
  return known.length ? known : null
}

/** whether the server lets this Stripe method show `offer` */
function offers(method: StripeCheckoutMethod, offer: StripeOffer): boolean {
  const list = stripeOffers(method)
  return list === null || list.includes(offer)
}

/**
 * Who the payment routing took the customer for — display only (the
 * decision is already in the order of the methods). Signals and the rules'
 * version sit in the tooltip for support and testing.
 */
function RoutingCaption({ routing }: { routing: CheckoutRouting }) {
  const { t } = useT()
  const profile =
    routing.profile === "ua" ? t("payment.routing.profileUa") : t("payment.routing.profileDefault")
  return (
    <p
      className="text-center text-[11px] font-medium text-navy-soft/70"
      title={`${routing.signals.join(", ") || routing.reason} · v${routing.version}`}
    >
      {t("payment.routing.caption", { profile, reason: routing.reason })}
    </p>
  )
}

/* --------------------------------------------------------------- summary */

const flexOn = (order: Order) => {
  const flex = order.flex
  if (!flex || typeof flex !== "object") return flex === true
  return flex.enabled ?? Boolean(flex.type)
}

/** "27.12" from either end_date form (unix seconds or "YYYY-MM-DD 23:59") */
function endDay(end: Order["end_date"]): string {
  if (typeof end === "number") return formatDotDate(end)
  const match = String(end ?? "").match(/^\d{4}-(\d{2})-(\d{2})/)
  return match ? `${match[2]}.${match[1]}` : "—"
}

/**
 * What the money is for, on top of the sheet: the plate, the amount due,
 * and a one-line summary ("3 vignettes, Green Card, Flex × 3") that opens
 * into one line per item. The orders are read by id (the checkout carries
 * only their ids); a vignette's own price is not in the order read, so only
 * the Green Card, which carries its price, shows one.
 */
function OrderSummary({ checkout }: { checkout: Checkout }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const { orders, loading } = useCheckoutOrders(checkout.kind === "order_batch" ? checkout.orders : [])
  const currency = checkout.amount.currency
  const due = formatCents(checkout.amount.due, currency)
  const wallet = checkout.amount.wallet?.applied ?? 0

  if (checkout.kind === "top_up") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#F3F5F8] px-3.5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-white text-brand">
            <Wallet className="size-5" />
          </span>
          <div>
            <p className="text-[15px] font-extrabold text-navy">{t("payment.summary.topUp")}</p>
            {checkout.amount.bonus ? (
              <p className="text-[12px] font-semibold text-mint-deep">
                {t("payment.summary.bonus", { amount: formatCents(checkout.amount.bonus, currency) })}
              </p>
            ) : null}
          </div>
        </div>
        <span className="text-[24px] font-extrabold text-navy">{due}</span>
      </div>
    )
  }

  const plates = [
    ...new Map(
      orders.flatMap((o) => o.cars).map((c) => [`${c.country}:${c.plate}`.toUpperCase(), c])
    ).values(),
  ]
  const countries = [...new Set(orders.map((o) => o.country.toLowerCase()))]
  const policies = [
    ...new Map(
      orders
        .flatMap((o) => o.insurance ?? [])
        .filter((p) => p.product === "green_card")
        .map((p) => [p.id, p] as const)
    ).values(),
  ]
  const flexCount = orders.filter(flexOn).length
  const summary = [
    orders.length ? t("payment.summary.vignettes", { count: orders.length }) : null,
    policies.length
      ? policies.length > 1
        ? `${t("payment.summary.greenCard")} × ${policies.length}`
        : t("payment.summary.greenCard")
      : null,
    flexCount ? t("payment.summary.flex", { count: flexCount }) : null,
  ]
    .filter(Boolean)
    .join(", ")

  return (
    <div className="rounded-2xl bg-[#F3F5F8] px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          {plates[0] ? (
            <PlateChip plate={plates[0].plate} country={plates[0].country} />
          ) : (
            loading && <Spinner className="size-4 text-navy-soft" />
          )}
          {plates.length > 1 && (
            <span className="text-[13px] font-bold text-navy-soft">+{plates.length - 1}</span>
          )}
        </div>
        <span className="shrink-0 text-[24px] font-extrabold text-navy">{due}</span>
      </div>

      {orders.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={t("payment.summary.toggle")}
          onClick={() => setOpen((v) => !v)}
          className="mt-2 flex w-full items-center gap-2 text-left"
        >
          <span className="flex shrink-0 -space-x-1.5">
            {countries.slice(0, 5).map((c) => (
              <FlagCircle key={c} code={c} className="size-5 ring-2 ring-[#F3F5F8]" />
            ))}
            {policies.length > 0 && <FlagCircle code="ua" className="size-5 ring-2 ring-[#F3F5F8]" />}
          </span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-navy-soft">{summary}</span>
          <ChevronDown
            className={cn("size-4 shrink-0 text-navy-soft transition-transform", open && "rotate-180")}
          />
        </button>
      )}

      {open && (
        <ul className="mt-3 space-y-3 border-t border-navy/10 pt-3">
          {orders.map((order) => (
            <SummaryLine
              key={order.id}
              icon={<FlagRect code={order.country} className="h-5 w-7 rounded-[4px]" />}
              title={countryLabel(order.country)}
              detail={`${periodLabel(order.period)} · ${formatDotDate(order.start_date)} — ${endDay(order.end_date)}`}
            />
          ))}
          {policies.map((policy) => (
            <PolicyLine key={policy.id} policy={policy} />
          ))}
          {flexCount > 0 && (
            <SummaryLine
              icon={<ShieldCheck className="size-5 text-brand" />}
              title={t("payment.summary.flex", { count: flexCount })}
              detail={t("payment.summary.flexNote")}
            />
          )}
          {wallet > 0 && (
            <SummaryLine
              icon={<Wallet className="size-5 text-brand" />}
              title={t("payment.summary.wallet")}
              price={`−${formatCents(wallet, currency)}`}
            />
          )}
        </ul>
      )}
    </div>
  )
}

function PolicyLine({ policy }: { policy: Policy }) {
  const { t } = useT()
  return (
    <SummaryLine
      icon={<FlagCircle code="ua" className="size-6" />}
      title={t("payment.summary.greenCard")}
      detail={
        policy.valid_from
          ? `${formatDotDate(policy.valid_from)} — ${formatDotDate(policy.valid_to)}`
          : undefined
      }
      price={formatCents(policy.price_cents, "EUR")}
    />
  )
}

function SummaryLine({
  icon,
  title,
  detail,
  price,
}: {
  icon: ReactNode
  title: string
  detail?: string
  price?: string
}) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex w-7 shrink-0 justify-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-extrabold text-navy">{title}</span>
        {detail && <span className="block truncate text-[12px] font-medium text-navy-soft">{detail}</span>}
      </span>
      {price && <span className="shrink-0 text-[15px] font-extrabold text-navy">{price}</span>}
    </li>
  )
}

/** the plate as a small white chip with its country band */
function PlateChip({ plate, country }: { plate: string; country: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 rounded-lg bg-white py-1 pr-2.5 pl-1 shadow-[0_1px_2px_rgba(15,28,63,0.1)]">
      <span className="flex h-6 w-5 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[3px] bg-[#173A7A]">
        <Flag code={country} className="h-2 w-3 rounded-[1px]" />
        <span className="text-[6px] leading-none font-bold text-white">{country.toUpperCase()}</span>
      </span>
      <span className="truncate text-[15px] font-extrabold tracking-[0.12em] text-navy uppercase">
        {plate}
      </span>
    </span>
  )
}

/* ------------------------------------------------------------------ link */

/**
 * The hosted page's URL, to be paid somewhere else: copy, the system share
 * sheet where the browser has one (phones), and a QR code on wide screens —
 * a laptop's sheet scanned by the phone in your hand. Nothing here waits for
 * the payment: the sheet's checkout poll does.
 */
function LinkPane({
  url,
  expiresAt,
  amount,
}: {
  url: string
  expiresAt: number | null
  amount: string
}) {
  const { t } = useT()
  const field = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function"

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    setCopyFailed(false)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // no clipboard (an insecure context, a denied permission): the text
      // is selected so a long-press or Ctrl+C copies it
      field.current?.select()
      setCopyFailed(true)
    }
  }

  const share = async () => {
    try {
      await navigator.share({
        title: t("payment.link.shareTitle"),
        text: t("payment.link.shareText", { amount }),
        url,
      })
    } catch {
      // dismissed, or the share target failed: nothing to report
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] font-medium text-navy-soft">{t("payment.link.body")}</p>

      <div className="flex gap-2">
        <input
          ref={field}
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={t("payment.link.title")}
          className="min-w-0 flex-1 rounded-xl border border-navy/15 bg-white px-3 py-2.5 text-[13px] font-semibold text-navy outline-none focus:border-brand"
        />
        <Button variant="outline" size="lg" className="shrink-0 gap-1.5" onClick={() => void copy()}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? t("payment.link.copied") : t("payment.link.copy")}
        </Button>
      </div>
      {copyFailed && (
        <p className="text-[12px] font-semibold text-navy-soft">{t("payment.link.copyFailed")}</p>
      )}

      {canShare && (
        <Button variant="brand" size="xl" className="w-full gap-2" onClick={() => void share()}>
          <Share2 className="size-5" />
          {t("payment.link.share")}
        </Button>
      )}

      <LinkQr url={url} />

      {expiresAt ? (
        <p className="text-center text-[12px] font-medium text-navy-soft">
          {t("payment.link.validUntil", { date: formatDotDateTime(expiresAt) })}
        </p>
      ) : null}
    </div>
  )
}

/**
 * The link as a QR code, wide screens only (on a phone the share sheet is
 * the way). The encoder is loaded when the code is first shown, so the
 * checkout pays nothing for it until then.
 */
function LinkQr({ url }: { url: string }) {
  const { t } = useT()
  const [svg, setSvg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void import("uqr")
      .then(({ renderSVG }) => {
        if (!cancelled) setSvg(renderSVG(url, { ecc: "M", border: 1 }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [url])

  if (!svg) return null
  return (
    <div className="hidden flex-col items-center gap-1.5 pt-1 sm:flex">
      <div
        role="img"
        aria-label={t("payment.link.qr")}
        className="size-40 [&_svg]:size-full"
        // our own encoder's SVG of our own URL
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="text-[12px] font-medium text-navy-soft">{t("payment.link.qr")}</p>
    </div>
  )
}

/* ---------------------------------------------------------------- stripe */

// One Stripe.js instance per publishable key: the key is the account that
// owns the intent (it may differ between a fresh and a resumed checkout
// after an account switch), so it is part of the cache key, never a global.
const stripeInstances = new Map<string, Promise<Stripe | null>>()
const stripeFor = (publishableKey: string) => {
  let instance = stripeInstances.get(publishableKey)
  if (!instance) {
    instance = loadStripe(publishableKey)
    stripeInstances.set(publishableKey, instance)
  }
  return instance
}

// grey filled fields with the label inside, like the app's sheet; the
// radius also rounds Stripe's wallet buttons
const APPEARANCE: Appearance = {
  theme: "flat",
  labels: "floating",
  variables: {
    colorPrimary: "#2f6cff",
    colorText: "#0f1c3f",
    colorTextSecondary: "#5b6785",
    colorBackground: "#ffffff",
    borderRadius: "14px",
    fontFamily: "Montserrat Variable, Geist Variable, system-ui, sans-serif",
    fontSizeBase: "16px",
  },
  rules: {
    ".Input": { backgroundColor: "#EEF1F5", border: "1px solid transparent", boxShadow: "none" },
    ".Input:focus": { borderColor: "#2f6cff", boxShadow: "none" },
    ".CheckboxInput": { backgroundColor: "#ffffff", border: "1.5px solid #c4cbd6" },
  },
}

/**
 * Stripe as one block: the Apple Pay / Google Pay buttons the server allows
 * and the device has, "or pay by card", then the card form. Each part is its
 * own Elements group on the same intent (Stripe allows one Express Checkout
 * Element per group, and Link sits elsewhere on the sheet); whichever
 * confirms first pays it.
 */
function StripeBlock({
  checkoutId,
  method,
  amount,
  onFailed,
}: {
  checkoutId: string
  method: StripeCheckoutMethod
  amount: string
  onFailed: (reason: string) => void
}) {
  const { t } = useT()
  const wallets = (["apple_pay", "google_pay"] as const).filter((o) => offers(method, o))
  const card = offers(method, "card")
  // null = still loading; false = nothing this device can show
  const [walletsShown, setWalletsShown] = useState<boolean | null>(wallets.length ? null : false)

  if (!method.publishable_key) {
    return (
      <Alert variant="destructive" className="border-0">
        <TriangleAlert className="size-5" />
        <AlertDescription>{t("payment.providerFailed", { provider: "Stripe" })}</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-3">
      {wallets.length > 0 && (
        <StripeExpress
          checkoutId={checkoutId}
          method={method}
          wallets={wallets}
          onFailed={onFailed}
          onAvailable={setWalletsShown}
        />
      )}
      {card && walletsShown && <OrDivider>{t("payment.orPayByCard")}</OrDivider>}
      {card && (
        <StripeCard checkoutId={checkoutId} method={method} amount={amount} onFailed={onFailed} />
      )}
      {!card && walletsShown === false && (
        <Alert className="border-0 bg-navy/5">
          <TriangleAlert className="size-5" />
          <AlertDescription>{t("payment.walletUnavailable")}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function OrDivider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-[13px] font-semibold text-navy-soft">
      <span className="h-px flex-1 bg-navy/10" />
      {children}
      <span className="h-px flex-1 bg-navy/10" />
    </div>
  )
}

/**
 * Stripe's Express Checkout Element limited to `wallets`: the official
 * Apple Pay / Google Pay / Link buttons. Its button is the pay button; a
 * click confirms the intent. `onAvailable` says whether the device has any
 * of them, so the sheet can drop the divider or the empty slot.
 */
function StripeExpress({
  checkoutId,
  method,
  wallets,
  onFailed,
  onAvailable,
}: {
  checkoutId: string
  method: StripeCheckoutMethod
  wallets: StripeOffer[]
  onFailed: (reason: string) => void
  onAvailable: (available: boolean) => void
}) {
  const stripePromise = useMemo(
    () => (method.publishable_key ? stripeFor(method.publishable_key) : null),
    [method.publishable_key]
  )
  if (!stripePromise) return null
  return (
    <Elements stripe={stripePromise} options={{ clientSecret: method.client_secret, appearance: APPEARANCE }}>
      <ExpressButtons
        checkoutId={checkoutId}
        method={method}
        wallets={wallets}
        onFailed={onFailed}
        onAvailable={onAvailable}
      />
    </Elements>
  )
}

function ExpressButtons({
  checkoutId,
  method,
  wallets,
  onFailed,
  onAvailable,
}: {
  checkoutId: string
  method: StripeCheckoutMethod
  wallets: StripeOffer[]
  onFailed: (reason: string) => void
  onAvailable: (available: boolean) => void
}) {
  const { t } = useT()
  const stripe = useStripe()
  const elements = useElements()
  const sync = useSyncCheckout()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async (event: StripeExpressCheckoutElementConfirmEvent) => {
    if (!stripe || !elements) return
    setBusy(true)
    setError(null)
    try {
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: method.return_url ?? window.location.href },
        redirect: "if_required",
      })
      if (result.error) {
        event.paymentFailed({ reason: "fail" })
        setError(result.error.message ?? t("payment.declined"))
        onFailed(result.error.type === "card_error" ? "declined" : "provider_error")
        return
      }
      await sync.mutateAsync({ id: checkoutId }).catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  const ready = (event: StripeExpressCheckoutElementReadyEvent) => {
    const available = event.availablePaymentMethods
    onAvailable(Boolean(available && Object.values(available).some(Boolean)))
  }

  return (
    <div className="space-y-2">
      <div className={cn(busy && "pointer-events-none opacity-60")}>
        <ExpressCheckoutElement
          onReady={ready}
          // Stripe.js could not load the element: no buttons, so no slot
          onLoadError={() => onAvailable(false)}
          onConfirm={(event) => void confirm(event)}
          options={{
            paymentMethods: {
              applePay: wallets.includes("apple_pay") ? "auto" : "never",
              googlePay: wallets.includes("google_pay") ? "auto" : "never",
              link: wallets.includes("link") ? "auto" : "never",
              paypal: "never",
              amazonPay: "never",
              klarna: "never",
            },
            buttonType: { applePay: "plain", googlePay: "plain" },
            buttonTheme: { applePay: "black", googlePay: "black" },
            buttonHeight: 50,
            layout: { maxColumns: 1, overflow: "never" },
          }}
        />
      </div>
      {error && (
        <Alert variant="destructive" className="border-0">
          <TriangleAlert className="size-5" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

/**
 * The card form: Stripe's Payment Element with the wallets turned off (they
 * are the buttons above), saved cards and "save this card" from the
 * customer session, and our own Pay button.
 */
function StripeCard({
  checkoutId,
  method,
  amount,
  onFailed,
}: {
  checkoutId: string
  method: StripeCheckoutMethod
  amount: string
  onFailed: (reason: string) => void
}) {
  const stripePromise = useMemo(
    () => (method.publishable_key ? stripeFor(method.publishable_key) : null),
    [method.publishable_key]
  )
  // The customer session secret is short-lived and the checkout is re-read
  // every 2s with a fresh one; the Elements instance is keyed on the intent
  // (the block's `key`), so the first session secret it saw is the one it
  // keeps — remounting the element on every poll would wipe what was typed.
  const [customerSession] = useState(method.customer_session_client_secret)
  if (!stripePromise) return null

  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret: method.client_secret,
        ...(customerSession ? { customerSessionClientSecret: customerSession } : {}),
        appearance: APPEARANCE,
      }}
    >
      <CardForm checkoutId={checkoutId} method={method} amount={amount} onFailed={onFailed} />
    </Elements>
  )
}

function CardForm({
  checkoutId,
  method,
  amount,
  onFailed,
}: {
  checkoutId: string
  method: StripeCheckoutMethod
  amount: string
  onFailed: (reason: string) => void
}) {
  const { t } = useT()
  const stripe = useStripe()
  const elements = useElements()
  const sync = useSyncCheckout()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pay = async () => {
    if (!stripe || !elements) return
    setBusy(true)
    setError(null)
    try {
      const submitted = await elements.submit()
      if (submitted.error) {
        setError(submitted.error.message ?? t("payment.declined"))
        return
      }
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: {
          // only reached by a method that must leave the page (none today:
          // order intents are card-only, and 3-D Secure runs in an overlay);
          // the server's own return_url applies when the client sent one
          return_url: method.return_url ?? window.location.href,
        },
        redirect: "if_required",
      })
      if (result.error) {
        // card_error / validation_error carry Stripe's own localized text
        setError(result.error.message ?? t("payment.declined"))
        onFailed(result.error.type === "card_error" ? "declined" : "provider_error")
        return
      }
      // succeeded (or processing): tell the server now rather than waiting
      // for its next poll, so the success screen follows within a second
      await sync.mutateAsync({ id: checkoutId }).catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <PaymentElement
        onReady={() => setReady(true)}
        options={{
          layout: "tabs",
          wallets: { applePay: "never", googlePay: "never" },
        }}
      />
      {!ready && (
        <div className="flex items-center justify-center py-4">
          <Spinner className="size-7 text-brand" />
        </div>
      )}
      {error && (
        <Alert variant="destructive" className="border-0">
          <TriangleAlert className="size-5" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button
        variant="mint"
        size="xl"
        className="h-14 w-full rounded-2xl text-[17px] tracking-[0.04em] uppercase disabled:opacity-60"
        disabled={!ready || busy || !stripe}
        onClick={() => void pay()}
      >
        {busy ? <Spinner className="size-5" /> : t("payment.payAmount", { amount })}
      </Button>
    </div>
  )
}

/* ---------------------------------------------------------------- paypal */

/**
 * PayPal's own button (gold, PayPal only: its card and Pay Later buttons
 * are switched off — the card form is ours). It sits half-width beside Link
 * under "Other ways to pay", or full width when it is the first method.
 */
function PayPalPane({
  checkoutId,
  method,
  onFailed,
}: {
  checkoutId: string
  method: PayPalCheckoutMethod
  onFailed: (reason: string) => void
}) {
  const { t } = useT()
  const container = useRef<HTMLDivElement>(null)
  const capture = usePayPalCapture()
  // a simulated sandbox method has no order and no SDK: the simulate panel
  // is the whole flow, so it starts (and stays) "ready"
  const real = !method.simulated && Boolean(method.client_id && method.order_id)
  // "loading" until the SDK rendered its buttons; the pane is keyed on the
  // PayPal order, so a new order starts over from here
  const [state, setState] = useState<"loading" | "ready" | "capturing" | "failed">(
    real ? "loading" : "ready"
  )
  const [error, setError] = useState<string | null>(null)
  // the latest callbacks and copy, read by the buttons the SDK rendered once
  const latest = useRef({ capture, onFailed, t })
  useEffect(() => {
    latest.current = { capture, onFailed, t }
  })

  useEffect(() => {
    if (!real || !method.client_id || !method.order_id) return
    let cancelled = false
    let buttons: { close: () => Promise<void> } | null = null
    const copy = (key: "payment.providerFailed") => latest.current.t(key, { provider: "PayPal" })
    const orderId = method.order_id

    loadScript({
      clientId: method.client_id,
      currency: "EUR",
      intent: "capture",
      components: "buttons",
      disableFunding: ["card", "credit", "paylater"],
    })
      .then((paypal: PayPalNamespace | null) => {
        if (cancelled || !paypal?.Buttons || !container.current) return
        container.current.replaceChildren()
        const rendered = paypal.Buttons({
          fundingSource: "paypal",
          style: {
            layout: "horizontal",
            color: "gold",
            shape: "rect",
            label: "paypal",
            tagline: false,
            height: 50,
            borderRadius: 14,
          },
          // the server minted the PayPal order with the checkout; the
          // buttons only approve it
          createOrder: () => Promise.resolve(orderId),
          onApprove: async () => {
            setState("capturing")
            try {
              await latest.current.capture.mutateAsync(checkoutId)
            } catch (e) {
              setError(apiErrorMessage(e, copy("payment.providerFailed")))
              setState("failed")
              latest.current.onFailed("declined")
            }
          },
          onError: () => {
            setError(copy("payment.providerFailed"))
            setState("failed")
            latest.current.onFailed("provider_error")
          },
          onCancel: () => setState("ready"),
        })
        buttons = rendered
        return rendered.render(container.current).then(() => {
          if (!cancelled) setState("ready")
        })
      })
      .catch(() => {
        if (cancelled) return
        setError(copy("payment.providerFailed"))
        setState("failed")
      })

    return () => {
      cancelled = true
      void buttons?.close().catch(() => undefined)
    }
    // the buttons are bound to one PayPal order; a new order remounts the pane
  }, [real, checkoutId, method.client_id, method.order_id])

  return (
    <div className="space-y-2">
      {method.simulated && (
        <p className="flex h-[50px] items-center justify-center rounded-[14px] border border-dashed border-navy/25 px-2 text-center text-[12px] font-semibold text-navy-soft">
          PayPal · {t("payment.sandbox.title")}
        </p>
      )}
      {(state === "loading" || state === "capturing") && (
        <div className="flex h-[50px] items-center justify-center gap-2 text-[13px] font-semibold text-navy-soft">
          <Spinner className="size-4 text-brand" />
          {state === "capturing" ? t("payment.confirming") : null}
        </div>
      )}
      <div
        ref={container}
        className={cn(
          state === "loading" && "h-0 overflow-hidden",
          state === "capturing" && "pointer-events-none opacity-50"
        )}
      />
      {error && (
        <Alert variant="destructive" className="border-0">
          <TriangleAlert className="size-5" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

/* -------------------------------------------------------------- monobank */

function MonobankPane({
  checkoutId,
  method,
  onFailed,
}: {
  checkoutId: string
  method: MonobankCheckoutMethod
  onFailed: (reason: string) => void
}) {
  const { t } = useT()
  const create = useCreateMonobankInvoice()
  const sync = useSyncCheckout()
  const config = useCheckoutConfig()
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Only a host the client's allowlist names may be a return_url; anything
  // else is refused before the invoice is minted. Without it the buyer
  // returns to the hosted page, and this screen still sees the payment.
  const returnUrl = useMemo(() => {
    const hosts = config.data?.return_url.hosts ?? []
    return hosts.includes(window.location.host)
      ? `${window.location.origin}${window.location.pathname}`
      : undefined
  }, [config.data])

  const open = async () => {
    setError(null)
    // the invoice is opened from the click itself, so the new tab survives
    // popup blockers: reserve the tab first, then point it at the invoice
    const tab = window.open("", "_blank")
    try {
      const invoice = await create.mutateAsync({ id: checkoutId, returnUrl })
      const target = invoice.app_url && isMobile() ? invoice.app_url : invoice.page_url
      if (tab) tab.location.href = target
      else window.open(target, "_blank")
      setOpened(true)
    } catch (e) {
      tab?.close()
      setError(apiErrorMessage(e, t("payment.providerFailed", { provider: "monobank" })))
      onFailed("provider_error")
    }
  }

  return (
    <div className="space-y-2">
      {!opened ? (
        // the server's look for it when there is one, our own button else
        usableDisplay(method.display) ? (
          <MethodButton display={method.display} busy={create.isPending} onClick={() => void open()} />
        ) : (
          <Button
            variant="brand"
            size="xl"
            className="h-14 w-full rounded-2xl disabled:opacity-60"
            disabled={create.isPending}
            onClick={() => void open()}
          >
            {create.isPending ? <Spinner className="size-5" /> : t("payment.monobank.open")}
          </Button>
        )
      ) : (
        <>
          <p className="flex items-center gap-2 text-[14px] font-semibold text-navy-soft">
            <Spinner className="size-4 text-brand" />
            {t("payment.monobank.opened")}
          </p>
          <Button
            variant="outline"
            size="lg"
            className="w-full"
            disabled={sync.isPending}
            onClick={() => void sync.mutateAsync({ id: checkoutId })}
          >
            {t("payment.monobank.check")}
          </Button>
        </>
      )}
      {method.simulated && (
        <p className="text-center text-[12px] font-medium text-navy-soft">{t("payment.sandbox.title")}</p>
      )}
      {error && (
        <Alert variant="destructive" className="border-0">
          <TriangleAlert className="size-5" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

/* --------------------------------------------------------------- sandbox */

/** Sandbox only: simulate any offered method's outcome without paying. */
function SandboxSimulate({ checkoutId, methods }: { checkoutId: string; methods: CheckoutMethod[] }) {
  const { t } = useT()
  const simulate = useSimulateCheckout()
  const [provider, setProvider] = useState<CheckoutMethod["provider"]>(methods[0].provider)
  const [error, setError] = useState<string | null>(null)
  const current = methods.some((m) => m.provider === provider) ? provider : methods[0].provider

  const run = async (outcome: "success" | "failure") => {
    setError(null)
    try {
      await simulate.mutateAsync({ id: checkoutId, provider: current, outcome })
    } catch (e) {
      setError(apiErrorMessage(e))
    }
  }

  return (
    <div className="rounded-2xl border border-dashed border-navy/25 p-3">
      <p className="flex items-center gap-1.5 text-[12px] font-bold tracking-wide text-navy-soft uppercase">
        <FlaskConical className="size-3.5" />
        {t("payment.sandbox.title")}
      </p>
      {methods.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup">
          {methods.map((m) => (
            <button
              key={m.provider}
              type="button"
              role="radio"
              aria-checked={m.provider === current}
              onClick={() => setProvider(m.provider)}
              className={cn(
                "rounded-full border px-3 py-1 text-[12px] font-bold transition",
                m.provider === current
                  ? "border-brand bg-brand/10 text-brand"
                  : "border-navy/15 text-navy-soft"
              )}
            >
              {m.provider === "monobank" && usableDisplay(m.display)
                ? m.display.title
                : t(METHOD_LABEL[m.provider])}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" className="h-auto min-h-8 py-1.5 whitespace-normal" disabled={simulate.isPending} onClick={() => void run("success")}>
          {t("payment.sandbox.success")}
        </Button>
        <Button variant="outline" size="sm" className="h-auto min-h-8 py-1.5 whitespace-normal" disabled={simulate.isPending} onClick={() => void run("failure")}>
          {t("payment.sandbox.failure")}
        </Button>
      </div>
      {error && <p className="mt-2 text-[12px] font-semibold text-destructive">{error}</p>}
    </div>
  )
}
