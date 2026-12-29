/**
 * DTOs for the vignette.id public API (`/api/public/*`).
 * Success envelope: { error: null, result, pages? } — failure: { error: { type, message, field? } }.
 */

export interface ApiError {
  type: string
  message: string
  field?: string
  /** promo_not_eligible only — which condition failed (e.g. "min_cars") */
  reason?: string
  /**
   * checkout_not_open only — the state that refused it: paid | paid_late |
   * expired | processing (a payment being confirmed: a cancel waits for it)
   */
  status?: string
}

export interface ApiEnvelope<T> {
  error: ApiError | null
  result: T
  /**
   * total = the PAGE count; items = the row count; limit = the page size
   * (items + limit on every list since 2026-11-23)
   */
  pages?: { total: number; current: number; items?: number; limit?: number }
  /** GET /public/me/notifications only — the badge numbers ride alongside the page */
  unread_count?: number
  total_count?: number
}

/* ------------------------------------------------------------------ auth */

export interface TokenUser {
  id: string
  email: string | null
  guest: boolean
  /** true only on the sign-in that created the account */
  created?: boolean
  /** the address is an Apple Hide My Email relay: offer to link the real one */
  private_email?: boolean
}

/**
 * One way the account signs in (GET /public/me `identities`). `email` is
 * derived from a real account address and has no id (it is the account's
 * key); apple / google are linked identities. Order: email, apple, google.
 */
export interface Identity {
  id?: string
  provider: "email" | "apple" | "google"
  email: string | null
  /** apple / google only: the identity's address is a Hide My Email relay */
  private_email?: boolean
  linked_at?: number | null
}

/** POST /public/me/identities/email — a new pair for the account the person is now in */
export interface LinkEmailResult extends TokenPayload {
  link: {
    /** linked: this account took the address · merged: moved into the account that had it */
    result: "linked" | "merged"
    /** paid vignettes that address holds */
    orders: number
  }
  identities: Identity[]
}

export interface TokenPayload {
  token_type: "Bearer"
  access_token: string
  expires_in: number
  refresh_token: string
  refresh_expires_in: number
  user: TokenUser
}

export interface OtpStartResult {
  challenge_id: string
  expires_in: number
  resend_after: number
}

/** 202 from apple/google verify when the provider didn't disclose a usable email. */
export interface EmailRequiredResult {
  status: "email_required"
  link_token: string
  expires_in: number
}

export interface SessionInfo {
  id: string
  client_id: string
  env: "live" | "sandbox"
  device_name: string | null
  ip: string | null
  user_agent: string | null
  created_at: number
  last_used_at: number | null
  current: boolean
}

/* -------------------------------------------------------------------- me */

/**
 * Server verdict on the "rate the app" sheet — the server decides WHETHER,
 * the app decides WHERE. `after_purchase`: never prompted, show once right
 * after a checkout completes. `anywhere`: prompted before and closed without
 * rating; any natural moment is fine. `none`: rated already, asked less than
 * 14 days ago, or more than a year since the first prompt.
 */
export type RatePrompt = "none" | "after_purchase" | "anywhere"

export interface Me {
  id: string
  email: string | null
  guest: boolean
  /** an Apple Hide My Email relay address (see Identity) */
  private_email?: boolean
  identities?: Identity[]
  created_at: number | null
  /** true from the first submitted rating on; never goes back */
  has_rated: boolean
  rate_prompt: RatePrompt
}

/**
 * GET /public/me/deletion — what the confirmation screen says before
 * DELETE /public/me. Vignettes stay valid either way (they belong to the
 * plate); the wallet is what deletion forfeits. Amounts are INTEGER CENTS.
 */
export interface DeletionPreview {
  email: string | null
  guest: boolean
  orders: {
    /** issued and valid today (the same rule as the Active filter) */
    active: number
    /**
     * paid but not active yet — being issued, deferred or starting later.
     * Stays valid like an active one. Absent from an older API.
     */
    upcoming?: number
    /** checkouts in progress (never paid, started in the last 30 min) — abandoned by the deletion */
    pending: number
    total: number
  }
  wallet: {
    balance: number
    bonuses: number
    cashback: number
    total: number
    currency: string
  }
  /**
   * true when deleting loses money: show `wallet`, make the person tick
   * something, and send `acknowledge_forfeit: true` — the DELETE answers
   * 409 wallet_balance_forfeit without it.
   */
  requires_forfeit_acknowledgement: boolean
}

/** DELETE /public/me — immediate and final; every session of the account is gone. */
export interface DeletionResult {
  status: "deleted"
  /** unix seconds */
  deleted_at: number
}

/** POST /public/me/rating and /rating/dismissed both answer the fresh flags. */
export interface RatingState {
  has_rated: boolean
  rate_prompt: RatePrompt
  /** rating call only — 4–5 stars: continue into the store review flow */
  store_review?: boolean
}

/* ---------------------------------------------------------------- wallet */

/**
 * GET /public/me/wallet. Every amount is INTEGER CENTS.
 *
 * Two pots: `balance` is money paid in (top-ups) plus referral rewards and
 * is withdrawable; `bonuses` is top-up bonus tiers and promo cashback and
 * can only be spent on an order. A checkout spends `bonuses` first — that
 * order is `checkout.debit_order`, not something to hardcode here.
 *
 * `env` is which wallet this session sees: a sandbox client has its own
 * sandbox wallet, topped up through Stripe test mode, and can never reach
 * the live one.
 */
export interface Wallet {
  env: "live" | "sandbox"
  balance: number
  bonuses: number
  /** balance + bonuses — what a checkout could draw on */
  total: number
  currency: string
  top_up: {
    enabled: boolean
    currency: string
    provider: "stripe"
    min_amount: number
    max_amount: number
    /** bare cent amounts — resolve each against bonus_tiers yourself */
    presets: number[]
    bonus_tiers: { from: number; bonus: number }[]
  }
  checkout: {
    /** whether `wallet: { use: true }` on an order will be accepted */
    enabled: boolean
    /** which pot is spent first, e.g. ["bonuses", "balance"] */
    debit_order: ("balance" | "bonuses")[]
  }
}

/** The app-facing vocabulary of a ledger row (services/wallet.js#LEDGER_TYPES). */
export type WalletEntryType =
  | "top_up"
  | "order_payment"
  | "referral_reward"
  | "cashback"
  | "cashback_reversal"
  | "withdrawal"
  | "refund"
  | "bonus"
  | "welcome_bonus"
  | "adjustment"
  | "other"

export type WalletEntryStatus = "pending" | "completed" | "cancelled"

/** GET /public/me/wallet/transactions — one row of the statement, in cents. */
export interface WalletTransaction {
  id: string
  type: WalletEntryType
  direction: "credit" | "debit"
  amount: number
  /** top-ups only: the bonus the tier granted on top of `amount` */
  bonus: number
  pot: "balance" | "bonuses" | "mixed"
  /** mixed rows (an order paid from both pots): how the amount split */
  split: { balance: number | null; bonuses: number | null } | null
  status: WalletEntryStatus
  currency: string
  /** the order's public id (what GET /public/me/orders/:id takes), or null */
  order_id: string | null
  description: string | null
  created_at: number | null
  updated_at: number | null
}

/**
 * POST /public/me/wallet/top-ups. Cents. Paid, polled and cancelled through
 * its `checkout` (/public/me/checkouts/{checkout.id}); the top-up's own
 * poll and cancel and its `payment` / `payment_link` fields were dropped
 * on 2026-11-23.
 */
export interface TopUp {
  id: string
  amount: number
  bonus: number
  currency: string
  status: WalletEntryStatus
  env: "live" | "sandbox"
  /** what paid it ("stripe_visa", "paypal", …) once completed, else null */
  paid_with: string | null
  created_at: number | null
  completed_at: number | null
  /**
   * The checkout object (kind "top_up", id `topup_<token>`): the hosted page
   * and every native method, exactly as an order's. Always present on create.
   */
  checkout: Checkout
}

/* ------------------------------------------------------------- referrals */

/**
 * GET /public/me/referrals. `income` is INTEGER CENTS and lands in the
 * wallet's `balance`, which is what makes a reward spendable at checkout.
 * Vocabulary: INVITER shared the link and gets the money, INVITED used it
 * and their purchases pay.
 */
export interface Referrals {
  code: string
  link: string
  invited: number
  sales: number
  income: number
  currency: string
  rewards: {
    /** cents paid to the inviter per purchase */
    level_1: number
    /** cents paid to the inviter's own inviter */
    level_2: number
    pot: "balance" | "bonuses"
  }
  /** who invited this account, if anyone */
  inviter: ReferralInviter | null
}

/** Another account as a referral may show it — the email is masked server-side. */
export interface ReferralInviter {
  code: string | null
  display_name: string | null
}

/** GET /public/me/referrals/invited — one person this account invited. */
export interface ReferralInvited {
  id: string
  display_name: string | null
  joined_at: number | null
  /** rewarded purchases they have made */
  purchases: number
  /** cents they have earned this account so far */
  earned: number
}

/** GET /public/me/referrals/earnings — one (order, level) reward paid. */
export interface ReferralEarning {
  id: string
  level: number
  amount: number
  currency: string
  invited_display_name: string | null
  source: string
  created_at: number
}

/** GET /public/referrals/:code — client credential only, before sign-in. */
export interface ReferralLookup {
  valid: boolean
  inviter: ReferralInviter
  rewards: { level_1: number; level_2: number; currency: string }
}

/**
 * GET /public/me/vehicles. Signed in: the account's saved cars. Guest: the
 * distinct plates on the orders this session placed itself. `id` is an
 * opaque string either way.
 */
export interface Vehicle {
  id: string
  plate: string
  country: string
  vin_code: string | null
  created_at: number | null
}

/**
 * The locale keys a push (and its inbox row) carries so the device renders
 * its own language — vignette.id docs/push/ios-integration.md §3. A `null`
 * field is literal only (an admin's free-text body keeps the English/what
 * they typed). Rendered by `src/lib/push-catalog.ts`.
 */
export interface PushLoc {
  title: string | null
  body: string | null
  /** raw values formatted by name: country (ISO code — also behind {for_country}/{in_country}), plate, start_date/end_date/date (unix), amount (cents), period, count; product_kind (behind {product_noun}), product_label (class or tunnel name) */
  args: Record<string, string | number>
}

/** `data` of a push payload and of an inbox row — the same object. */
export interface NotificationData {
  type?: string
  order_id?: string
  loc?: PushLoc
  catalog_version?: string
  [key: string]: unknown
}

export interface AppNotification {
  id: string
  /** English fallback — render through `renderNotification()` for the UI language */
  title: string
  body: string
  /** same shape as the push payload, e.g. { type: "order_authorized", order_id, loc } */
  data: NotificationData | null
  read: boolean
  read_at: number | null
  created_at: number
}

/** GET /public/me/notifications/summary — badge numbers + newest row, no read-state write. */
export interface NotificationsSummary {
  unread_count: number
  total_count: number
  latest: AppNotification | null
}

export interface Consent {
  partner_id: number | string
  scope: string
  granted_at: number
}

/* ---------------------------------------------------------------- orders */

export type OrderStatusLabel =
  | "CREATED"
  | "PENDING"
  | "ACTIVE"
  | "EXPIRED"
  | "DEFERRED"
  | "WILL BE ACTIVE"
  | "REFUNDED"
  | "DELETED"
  | "UNPAID DELETED"
  | "USER DELETED"
  | "UNDEFINED"

export interface OrderCar {
  plate: string
  country: string
  provider_id?: string | null
  pdf?: string | null
}

/**
 * The billing company of an "invoice for a company" order — the six fields
 * exactly as sent at creation (helpers/order-status.js#publicCompanyView), or
 * null for a personal invoice. A snapshot: it never changes once issued.
 */
export interface OrderCompany {
  name: string | null
  tax_id: string | null
  address: string | null
  city: string | null
  zip: string | null
  country: string | null
}

/**
 * GET /public/me/companies — a company the account has invoiced through, for
 * the "invoice for a company" picker. `tax_id` is the form the customer last
 * typed, ready to go straight back onto an order. `id` is an opaque string
 * (signed in or guest).
 */
export interface BillingCompany {
  id: string
  name: string | null
  tax_id: string
  address: string | null
  city: string | null
  zip: string | null
  country: string
  last_used_at: number | null
}

/**
 * GET /public/me/documents — a travel document the account saved for reuse
 * (vignette.id docs/documents/README.md): the Moldova driver details take a
 * foreign passport, the Green Card a passport and a tax id. Signed-in
 * accounts only; the owner sees `number` and `tax_id` in clear (they typed
 * them), `number_masked` ("…3456", "AB …0133") is for labels.
 */
export type SavedDocumentType = "foreign_passport" | "internal_passport" | "id_card"

export interface SavedDocument {
  id: string
  document_type: SavedDocumentType
  country: string
  first_name: string | null
  last_name: string | null
  first_name_local: string | null
  last_name_local: string | null
  /** YYYY-MM-DD */
  birth_date: string | null
  series: string | null
  number: string
  number_masked: string
  /** YYYY-MM-DD */
  issued_at: string | null
  issued_by: string | null
  tax_id: string | null
  city: string | null
  source: "manual" | "diia" | "green_card" | "moldova"
  last_used_at: number | null
  created_at: number
}

/** The Diia offers (vignette.id docs/diia.md): the foreign passport only today. */
export type DiiaDocument = "foreign_passport"

/** GET /public/me/documents/diia */
export interface DiiaAvailability {
  /** show the Diia button only when true */
  available: boolean
  documents: DiiaDocument[]
}

/** A "share from Diia" request (POST / GET /public/me/documents/diia[/:id]). */
export interface DiiaRequest {
  id: string
  document: DiiaDocument
  status: "pending" | "received" | "failed" | "expired"
  /** only in the answer that starts the request; null for a simulated one */
  deeplink: string | null
  expires_at: number
  /** the saved documents Diia filled (source "diia"), once received */
  documents: SavedDocument[]
  failure: string | null
  /** sandbox: complete it through simulate */
  simulated: boolean
  simulate: string | null
}

/** POST /public/me/documents — what a form saves. */
export interface SavedDocumentInput {
  document_type: SavedDocumentType
  country?: string
  first_name?: string | null
  last_name?: string | null
  first_name_local?: string | null
  last_name_local?: string | null
  birth_date?: string | null
  series?: string | null
  number: string
  issued_at?: string | null
  issued_by?: string | null
  tax_id?: string | null
  city?: string | null
  source?: SavedDocument["source"]
}

/**
 * The plate types the website's special-plate modal offers. Any non-empty
 * `cars[].type` makes the server skip that country's plate-format rules (the
 * hyphen rule still applies) and hold the paid order for an admin's check
 * before it is issued — it reads as PENDING meanwhile.
 */
export type PlateType =
  | "custom"
  | "diplomatic"
  | "export"
  | "government"
  | "historic"
  | "temporary"
  | "transfer"
  | "other"

export interface OrderAction {
  eligible: boolean
  available_at?: number | null
  expires_at?: number | null
  reason_code?: string | null
}

export interface RefundAction extends OrderAction {
  amount_eur?: number
  /** integer cents beside amount_eur (2026-11-23) */
  amount_cents?: number | null
  percent?: number
}

export interface Order {
  id: string
  custom_id: string | null
  product: string
  cars: OrderCar[]
  purchase_date: number | null
  start_from: number | null
  start_date: number | null
  /** unix seconds, or the string "YYYY-MM-DD 23:59" for products without a
   *  unix validity window (helpers/order-status.js#prepareDates), or null */
  end_date: number | string | null
  period: string | number
  /**
   * A tunnel pass's journeys left, 2 → 1 → 0 as each is used; at 0 the pass
   * is EXPIRED whatever its date. Null for products sold by days, and for a
   * pass whose count was never recorded.
   */
  journeys_left?: number | null
  type: string
  country: string
  status: OrderStatusLabel
  receipt: string | null
  subaccount?: string | null
  vehicle_type?: string | null
  flex?: { type?: string; enabled?: boolean } | boolean | null
  modify?: OrderAction
  full_refund?: RefundAction
  partial_refund?: RefundAction
  /**
   * @deprecated legacy — use `checkout` (resume by `checkout.id`; the hosted
   * page is the checkout's `hosted.url`). CREATED orders only.
   */
  payment_link?: string
  /**
   * CREATED (unpaid) orders only: the checkout the order is paid through.
   * `id` resumes it with GET /public/me/checkouts/:id — NOT the last segment
   * of payment_link (that is the page's own id since 2026-11-21). Absent when
   * the link belongs to another partner than this client's.
   */
  checkout?: OrderCheckoutRef | null
  /** the one promo this order carries, or null (helpers/promo-rules.js#publicPromoView) */
  promo?: OrderPromo | null
  /** the invoice's billing company, or null for a personal invoice */
  company?: OrderCompany | null
  /** the insurance policies bought with this order (Green Card today); [] when none */
  insurance?: Policy[]
}

/* -------------------------------------------------------------- insurance */

/*
 * Insurance products (docs/insurance/README.md): pricing is per product
 * (GET /public/catalog/<product>, POST /public/me/<product>/calculate — Green
 * Card today), while the order's `insurance[]` block, the policy object and
 * GET /public/me/insurances are shared by every product and keyed by
 * `product`.
 */

/**
 * GET /public/catalog/green-card — the rules an app needs before it prices a
 * Green Card: who is eligible (UA plates), the duration codes, the insurer's
 * vehicle categories and which of our vehicle classes map to them, the
 * start-date window and the policyholder requirements.
 */
/**
 * GET /public/insurance/handbooks/cities — the insurer's own cities. `name`
 * (Ukrainian) is what a Green Card's insurant.city takes; `region` tells two
 * towns of the same name apart.
 */
export interface InsuranceCity {
  id: string
  name: string
  name_en: string | null
  region: string | null
}

/** GET /public/insurance/handbooks/brands and …/brands/:id/models */
export interface InsuranceHandbookItem {
  id: string
  name: string
}

/**
 * One currency's figure of a Green Card price (`prices`, 2026-12-07): EUR
 * first — what is charged — then UAH, the euro price at the bank rate it was
 * made with (display only). EUR alone when no rate is known: find UAH by
 * `currency`, never by position.
 */
export interface PriceInCurrency {
  currency: string
  amount: number
  amount_cents: number
}

/**
 * Who an insurance policy is bought through (2026-12-09; GreenTravel today) —
 * not the insurer, which writes it. Draw the badge from this object, never a
 * hard-coded name: a second provider needs nothing in the app. `logo_url` is
 * a 3x PNG of the supplied artwork on its own background (`color`).
 */
export interface InsuranceProvider {
  id: string
  name: string
  logo_url: string
  logo_svg_url: string
  color: string
  website_url: string
}

export interface GreenCardCatalog {
  enabled: boolean
  product: "green_card"
  /** an object since 2026-12-09 (was the string "greentravel") */
  provider: InsuranceProvider | null
  plate_countries: string[]
  zones: string[]
  durations: { code: string; days?: number; months?: number }[]
  vehicle_categories: {
    id: number
    alias: string
    label: string
    /** our vehicle class codes this category covers ("2a", "2b" → car; "1m" → moto) — match a product's vehicle_class */
    vehicle_classes: string[]
  }[]
  start: { min_days_ahead: number; max_days_ahead: number }
  insurant: { min_age: number }
  vehicle: {
    total_weight: { min: number; max: number }
    seats_count: { min: number; max: number }
    year: { min: number; max: number }
  }
  from_price: { amount: number; currency: string; prices?: PriceInCurrency[] }
  currency: string
  calculation_ttl_seconds: number
}

/** POST /public/me/green-card/calculate request. */
export interface GreenCardCalculateBody {
  vehicle: {
    plate: string
    country: string
    category_id: number
    total_weight: number
    seats_count: number
  }
  trip: { zone: string; duration: string }
  /** unix seconds; the policy's calendar day, ≥ tomorrow */
  policy_start: number
  insurant?: { birth: string }
}

/**
 * The server's signed price. `calculation_id` is the only thing an order may
 * reference; it expires at `expires_at`. The app never computes a price.
 */
export interface GreenCardCalculation {
  calculation_id: string
  product: "green_card"
  insurer: string
  price: number
  /** integer cents beside `price` (2026-11-23) */
  price_cents?: number
  currency: string
  /** EUR (charged), then UAH at `rate` — display only (2026-12-07) */
  prices?: PriceInCurrency[]
  tariff_uah: number
  rate: number
  policy_start: number
  policy_end: number
  /** the duration code priced — the order's product line repeats it as `period` */
  duration: string
  zone: string
  expires_at: number
  offers: { insurer: string; price: number; prices?: PriceInCurrency[]; tariff_uah: number }[]
  /** TAS: the passport block becomes mandatory */
  requires_passport: boolean
}

/**
 * The policy's own facts on a Green Card product line (`insurance` on a
 * `products[]` line named "green-card", docs/insurance/README.md).
 */
export interface GreenCardLineInsurance {
  calculation_id: string
  vehicle: {
    category_id: number
    make: string
    model: string
    year: number
    vin?: string
    engine_capacity?: number
    own_weight?: number
    total_weight: number
    seats_count: number
  }
  insurant: {
    first_name: string
    last_name: string
    first_name_latin: string
    last_name_latin: string
    tax_id: string
    birth: string
    city: string
    /**
     * The insurant's FOREIGN passport — always (both insurers). Series (2
     * Latin letters) and number (6 digits) are required; the issue date
     * (YYYY-MM-DD) and the 4-digit authority code are optional. No phone:
     * every policy carries ours (since 2026-11-23).
     */
    /** all four required (issued_at YYYY-MM-DD, issued_by the 4-digit authority) since 2026-12-07 */
    passport: { series: string; number: string; issued_at: string; issued_by: string }
  }
}

/**
 * A Green Card as a line of `products[]` on POST /public/me/orders — one
 * order row of its own (2026-10-19): next to the vignettes, or alone for a
 * standalone policy. `period` is the calculation's `duration`, `start_date`
 * its `policy_start`, `car` the index into cars[] of the insured car.
 */
export interface GreenCardProductLine {
  name: "green-card"
  period: string
  start_date: number
  custom_id: string
  car: number
  insurance: GreenCardLineInsurance
}

export type PolicyStatus = "created" | "processing" | "issued" | "failed" | "cancelled"
export type PolicyDocumentType = "form" | "certificate"

/** The Green Card half of a policy: what `details` holds when `product` is "green_card". */
export interface GreenCardPolicyDetails {
  vehicle: { plate: string | null; country: string; make: string | null; model: string | null }
  zone: string
  duration: string | null
  /** Who is insured, by name (since 2026-12-07); null when the record has none. */
  insurant?: {
    first_name: string | null
    last_name: string | null
    first_name_latin: string | null
    last_name_latin: string | null
  } | null
}

/**
 * An insurance policy as every order read and GET /public/me/insurances
 * return it, the same shape for every product: the shared fields at the
 * top, the product's own under `details`. A product this build predates
 * still renders the top half.
 */
export interface Policy {
  id: string
  product: "green_card" | (string & {})
  /** the order's public id (what /public/me/orders/:id takes), or null */
  order_id: string | null
  status: PolicyStatus
  insurer: string | null
  /** who it was bought through (2026-12-09) */
  provider?: InsuranceProvider | null
  price_eur: number
  /** integer cents (the client API's money rule, 2026-11-23) */
  price_cents: number
  /** EUR, then UAH at the policy's own rate; EUR alone without one (2026-12-07) */
  prices?: PriceInCurrency[]
  valid_from: number | null
  valid_to: number | null
  /** the insurer's validity check — show as a QR / link */
  verification_url: string | null
  /** relative, authenticated: fetch with the token, expect application/pdf */
  documents: { type: PolicyDocumentType; url: string }[]
  failure: { reason: string; message: string | null; retrying: boolean } | null
  created_at: number | null
  details: GreenCardPolicyDetails | Record<string, unknown>
}

/**
 * GET /public/me/orders/:id/status — the checkout poll: just the label (and
 * payment_link while unpaid), none of the cars/prices/action blocks.
 */
export interface OrderStatus {
  id: string
  custom_id: string | null
  status: OrderStatusLabel
  payment_link?: string
  /**
   * While CREATED: the checkout behind the order, by id and state only (a
   * row read, no provider calls) — enough to resume it through
   * GET /public/me/checkouts/:id.
   */
  checkout?: OrderCheckoutRef | null
}

/**
 * The checkout an unpaid order is paid through, on every /public/me order
 * read while CREATED: rows only, no provider call. `processing` = a payment
 * in flight (never offer to pay again); `expires_at` the deadline (unix
 * seconds); `due` the cents still to pay, after a wallet hold.
 */
export interface OrderCheckoutRef {
  id: string
  status: CheckoutStatus
  expires_at?: number | null
  due?: number
}

export interface OrderChange {
  type: string
  field: string
  old_value: unknown
  new_value: unknown
  date: number
}

export interface CreateOrderCar {
  plate: string
  country: string
  vin_code?: string
  /**
   * A special plate (diplomatic, temporary, …): the server skips the
   * country's format rules for it and holds the paid order for an admin's
   * check. Omit for a standard plate.
   */
  type?: PlateType

  /**
   * The single Euro norm from the registration certificate ("euro4",
   * "electric"), for a product priced by emission class. Omitted: the
   * period's default class. Every car of one order must share a class.
   */
  emission_class?: string
}

export interface CreateOrderProduct {
  name: string
  period: string
  start_date: number
  flex?: { type: "default" | "expanded"; enabled: boolean }
  /**
   * REQUIRED in practice: /public/me/orders pins order_has_been_paid: false,
   * and validatePartnerCustomIds rejects unpaid products without one
   * ("Custom id is required if order_has_been_paid set to false"). Must be
   * unique per partner — use a fresh UUID per attempt.
   */
  custom_id: string
}

export interface CreateOrderBody {
  terms_and_privacy_accepted: boolean
  cars: CreateOrderCar[]
  /**
   * Road products (vignettes, tunnel passes) and Green Card lines side by
   * side; a basket may also be one Green Card line alone. Every line becomes
   * an order row of its own.
   */
  products: (CreateOrderProduct | GreenCardProductLine)[]
  allowed_payment_providers?: string[]
  open_order_details_by_default?: boolean
  /**
   * How this client will collect the payment (docs/checkout/README.md). All
   * optional; `platform` shapes the method blocks (web → Stripe `elements`,
   * PayPal `paypal_js`), `return_url` is where a redirect method comes back
   * to and must be a URL on vignette.id, a custom scheme, or a host on the
   * client's allowlist — anything else is `400 invalid_return_url` before
   * any order is written.
   */
  checkout?: CheckoutPrefs
  /** where the buyer seems to be, for the payment routing; see ClientContext */
  client_context?: ClientContext
  email?: string
  installation_id?: string
  /**
   * A promo code the user typed, validated first with
   * POST /public/me/promos/validate. Omit it and the server still applies the
   * best auto-apply campaign the order qualifies for. The same `promo_*`
   * errors as validate come back here (with `field: "promo_code"`) when the
   * code stopped applying in between.
   */
  promo_code?: string
  /**
   * An invite code from a `/r/<code>` link. It links the buyer to the inviter
   * only when this order is what CREATES their account — a guest checkout for
   * an email nobody has bought with before. For a signed-in buyer, or a guest
   * whose email already has an account, it does nothing: referral codes are
   * for new customers. A bad code is ignored rather than rejected, so this
   * field can never fail an order.
   */
  referral_code?: string
  /**
   * Driver-info products (e.g. Moldova): required when the selected period
   * carries "driver_info_required". Field names per
   * services/partner-order.js#validatePartnerDriverInfo — user_name,
   * passport_number, passport_country.
   */
  user?: {
    user_name: string
    passport_number: string
    passport_country: string
    email?: string
  }
  /**
   * Pay from the wallet. The server reserves min(wallet, order total,
   * max_amount) — bonuses before balance — when the order is created, and
   * the checkout then charges only `checkout.amount.due`. When the wallet
   * covers everything the checkout answers status "paid" (due 0) and the
   * order is already paid. Signed-in sessions only (a guest has no wallet).
   */
  wallet?: {
    use: boolean
    /** cents; cap what may be taken from the wallet for this order */
    max_amount?: number
  }
  /**
   * "Invoice for a company": the invoice PDF is addressed to this company
   * instead of the buyer's email. All six fields are required once the
   * object is sent (≤ 200 characters each, `country` a two-letter ISO code,
   * `tax_id` with at least one letter or digit) — otherwise 400
   * `invalid_company` with `field` naming the offender. A snapshot the order
   * keeps as sent; it cannot be changed once the invoice is issued.
   */
  company?: CreateOrderCompany
}

export interface CreateOrderCompany {
  name: string
  tax_id: string
  address: string
  city: string
  zip: string
  country: string
}

/**
 * POST /public/me/orders returns slim order stubs, not the full read shape:
 * { id, custom_id, flex, type? } (the partner's profit / vat_fee / currency
 * are not sent to apps since 2026-11-23). Fetch GET /public/me/orders/:id
 * for the full order.
 */
export interface CreatedOrderStub {
  id: string
  custom_id: string
  flex?: { type?: string; enabled?: boolean; price?: number } | null
  /** "insurance" for a Green Card line's own order; absent for a road product */
  type?: "insurance"
}

export interface CreateOrderResult {
  user_id: string
  orders: CreatedOrderStub[]
  /**
   * @deprecated legacy — use `checkout.hosted.url`. Still sent for old app
   * builds; absent when the wallet covered the whole order.
   */
  payment_link?: string
  /**
   * @deprecated legacy — use `checkout.status` ("paid" when the wallet or a
   * promo covered it) and `checkout.amount` { total, due, wallet }.
   */
  payment?: OrderPaymentSummary
  /**
   * The checkout object — THE payment contract of this answer: the hosted
   * page (`hosted.url`) and every native method in one block, or an already `paid` one when the
   * wallet or a promo covered the batch. Null only when it could not be
   * built — the hosted link always remains.
   */
  checkout?: Checkout | null
  /** the policies just created, one per Green Card line, each naming its own order */
  insurance?: Policy[]
}

/** All cents. `due` is what the payment page will charge. */
export interface OrderPaymentSummary {
  status: "paid" | "payment_required"
  total: number
  due: number
  currency: string
  wallet: {
    applied: number
    from_balance: number
    from_bonuses: number
  } | null
}

/* --------------------------------------------------------------- catalog */

export interface ProductPeriodPrice {
  total_price: number
  government_price: number
  partner_fee: number
  /** integer minor units of `currency` beside the decimals (2026-11-23) */
  total_price_cents?: number
  government_price_cents?: number
  partner_fee_cents?: number
  currency: string
  restrictions?: string[]
  /**
   * The period's start dates that apply today (vignette.id
   * api/helpers/start-window.js): the first / last day a start may fall on,
   * "YYYY-MM-DD" in the product's calendar, inclusive, on every period. E.g.
   * Austria's next-year annual: min_start_date "2026-12-01". `restrictions`
   * carries no start-date tags.
   */
  min_start_date?: string | null
  max_start_date?: string | null
  /** How far ahead a start may be: "91d", "6m", "1y" (already in max_start_date). */
  max_start_ahead?: string | null
  /**
   * Priced by the vehicle's emission class (Romania, vignette.id
   * docs/emission-classes). Present only when true. The period's own price
   * is then `default_emission_class`'s, which is what an order naming no
   * class pays; `emission_classes` holds a whole quote per class on sale.
   */
  emission_class_supported?: true
  default_emission_class?: EmissionClass
  emission_classes?: Partial<Record<EmissionClass, ProductPeriodPrice>>
}

/** The price groups of an emission-class-priced period. */
export type EmissionClass = "electric" | "euro6" | "euro5_4" | "euro3_0"

export interface ProductRestrictions {
  height?: string
  seats?: string
  weight?: string
  width?: string
  direction?: string
}

export interface CatalogProduct {
  name: string
  title: string
  type: "vignette" | "tunnel"
  icon: string
  color: string | null
  country: string
  /** the products table's word: car | van | moto | trailer; null for bridges and tunnels */
  vehicle_type: string | null
  /**
   * our class code — 2a car, 2b van, 1m moto, u trailer, null for bridges
   * and tunnels — the one the Green Card catalogue's
   * vehicle_categories[].vehicle_classes is matched against. Optional only
   * until every API answers it.
   */
  vehicle_class?: "2a" | "2b" | "1m" | "u" | (string & {}) | null
  priority: number
  status: "active" | "offline"
  restrictions: ProductRestrictions | null
  price: Record<string, ProductPeriodPrice>
}

export interface FlexOption {
  type: "default" | "expanded" | string
  price: number
  original_price: number
  /** integer minor units beside the decimals (2026-11-23) */
  price_cents?: number
  original_price_cents?: number
  currency: string
  per: string
  enabled: boolean
  is_default: boolean
  is_partner_paid: boolean
}

/* ---------------------------------------------------------------- promos */

/**
 * The promo an order carries, or null. Always EUR: an order settles in EUR
 * whatever the display currency is. `cashback_status` is `pending` until the
 * order is paid, then `granted` (credited to wallet.bonuses), `reversed`
 * after a full refund, or `skipped` when the buyer had no wallet.
 */
export interface OrderPromo {
  code: string | null
  name: string | null
  /** one-liner like "-10% vignette, 2 € cashback" */
  effect_summary: string | null
  discount_eur: number
  cashback_eur: number
  /** integer cents beside the euros (2026-11-23) */
  discount_cents?: number
  cashback_cents?: number
  cashback_status: "pending" | "granted" | "reversed" | "skipped" | null
}

/** The promo POST /public/me/promos/validate resolved for an order. */
export interface PromoInfo {
  code: string | null
  name: string
  kind: "shared" | "unique" | "auto" | string
  effect_summary: string
  /** true when no code was sent and the server picked an auto campaign */
  auto: boolean
}

/** What the payment link will charge — EUR, whatever the display currency. */
export interface PromoPricePreview {
  subtotal_eur: number
  discount_eur: number
  pay_price_eur: number
  /** integer cents beside the euros (2026-11-23) */
  subtotal_cents?: number
  discount_cents?: number
  pay_price_cents?: number
  currency: string
}

/**
 * 200 from POST /public/me/promos/validate. A code that cannot be used is a
 * 400 with a `promo_*` type instead; `valid: false` with `promo: null` is the
 * "no auto campaign applies" answer to `code: null`.
 */
export interface PromoValidateResult {
  valid: boolean
  promo: PromoInfo | null
  discount_eur: number
  cashback_eur?: number
  discount_cents?: number
  cashback_cents?: number
  price_preview: PromoPricePreview
}

/** The order the promo is priced against — same shapes as POST /me/orders. */
export interface PromoValidateProduct {
  name: string
  period: string
  start_date: number
  flex?: { type: "default" | "expanded"; enabled: boolean }
  /** a Green Card line (name "green-card"): the policy's facts, as on the order */
  car?: number
  custom_id?: string
  insurance?: GreenCardLineInsurance
}

export interface PromoValidateBody {
  /** null asks for the best auto-apply campaign instead of a typed code */
  code: string | null
  /** may be empty for a price-only preview before the plate is typed */
  cars: { plate: string; country: string; emission_class?: string; type?: PlateType }[]
  products: PromoValidateProduct[]
  /** guests / anonymous installs: what per-user limits key on */
  email?: string
  installation_id?: string
}

/* --------------------------------------------------------------- vehicles */

/**
 * GET /public/vehicles/lookup — the registry behind a plate. Every field
 * except plate/country may be null, and the keys are always present, so the
 * shape never depends on which registry answered. `color`, `body_type` and
 * `fuel_type` are lowercase snake_case English open enums — show a term we
 * don't recognise as-is.
 */
export interface VehicleLookup {
  plate: string
  country: string
  vin_code: string | null
  brand: string | null
  model: string | null
  year: number | null
  color: string | null
  body_type: string | null
  fuel_type: string | null
  engine_capacity: number | null
  own_weight: number | null
  total_weight: number | null
  category: string | null
  registration_date: string | null
}

/**
 * GET /public/vehicles/lookup/supported-countries — which plate countries
 * resolve and which fields each can fill. Gate the "find my VIN" affordance
 * on this instead of hardcoding `ua`.
 */
export interface VehicleLookupCountry {
  country: string
  fields: string[]
}

/** One row of POST /public/vehicles/validate. `plate` is the NORMALIZED plate. */
export interface VehicleCheck {
  plate: string | null
  country: string | null
  valid: boolean
  /** whether GET /public/vehicles/lookup can resolve this plate's country */
  lookup_supported?: boolean
  /** invalid_format | invalid_country | invalid_plate | duplicate_vehicle */
  error?: { type: string; message: string }
  /**
   * On a format failure: the customer's "why" (the manifest's explain /
   * hint text, same as lib/plate-rules.ts#plateHintText builds). Absent for
   * a short plate, an unknown country or a duplicate.
   */
  hint?: string | null
}

export interface VehiclesValidateResult {
  /** true only when every vehicle passed */
  valid: boolean
  vehicles: VehicleCheck[]
}

/* ------------------------------------------------------------ plate rules */

export interface PlateRuleError {
  type: string
  message: string
}

export interface PlateForbidRule {
  /** stable across languages and versions — what a translation addresses */
  id?: string
  pattern: string
  type: string
  message: string
}

/** A string is a bare pattern; the object form only counts when no `unless` matches. */
export type PlateAcceptRule = string | { pattern: string; unless: string[] }

export interface PlateRuleSet {
  forbid: PlateForbidRule[]
  accept: PlateAcceptRule[]
  message?: string
}

/**
 * GET /public/vehicles/plate-rules — the plate rules as data, so a form can
 * validate locally and only call POST /public/vehicles/validate at submit.
 * It is the same file the server runs, so a matcher built from it returns the
 * same verdict, error type and message (see lib/plate-rules.ts).
 */
export interface PlateRulesManifest {
  version: string
  /** the language every message in this copy is in (ISO 639-1) … */
  language?: string
  /** … and the languages the API can serve */
  languages?: string[]
  changelog?: string[]
  readme?: string[]
  default_message: string
  /** "e.g. {examples}: {format}" — how a country's hint line is assembled */
  hint_template?: string
  normalize: {
    steps: string[]
    /** a regex character-class body, e.g. "0-9A-Za-zćčšž…-" */
    allowed_characters: string
    min_length: number
    min_length_error: PlateRuleError
  }
  country: {
    notes?: string[]
    /** every country code the API accepts at all, lowercase ISO-3166-1 alpha-2 */
    accepted: string[]
    unknown_error: { type: string; message_template: string }
  }
  /** applies to an accepted country with no rules of its own (it, fr, rs, …) */
  unlisted: { notes?: string | string[]; rules: PlateRuleSet }
  countries: Record<
    string,
    {
      /**
       * Customer copy for under a rejected plate: `format` in plain words,
       * `examples` in the issued style. A forbid message says what is wrong;
       * this says what right looks like. Null where the file has none.
       */
      hint?: { format: string; examples: string[] } | null
      /**
       * Ordered positive expectations every valid plate of the country meets.
       * Consulted only after the rules rejected a plate: the first one the
       * normalized plate does NOT match is the reason to show — `message`
       * may carry `{plate}` and `{length}`.
       */
      explain?: { id?: string; pattern: string; message: string }[]
      notes?: string[]
      /** informational — the names the rules were built from */
      lists?: Record<string, string[]>
      patterns?: Record<string, string>
      rules: PlateRuleSet
    }
  >
}

export interface PlateRuleVector {
  country: string
  plate: string
  valid: boolean
  why?: string
}

/** GET /public/vehicles/plate-rules/vectors — conformance cases for the manifest. */
export interface PlateRuleVectors {
  version: string
  vectors: PlateRuleVector[]
}

/* -------------------------------------------------------------- checkout */

/**
 * Native checkout (docs/checkout/README.md): every payable — an order batch
 * or a wallet top-up — answers with one `checkout`, and the
 * /public/me/checkouts/:id routes drive it. Cents and unix seconds, like
 * the wallet.
 */
export type CheckoutStatus =
  | "open"
  | "processing"
  | "paid"
  | "expired"
  | "canceled"
  | "paid_late"

/** `checkout` on POST /public/me/orders — the client's collection preferences. */
export interface CheckoutPrefs {
  platform?: "ios" | "android" | "web"
  /** where redirect methods (Monobank) come back to; see CreateOrderBody */
  return_url?: string
}

/**
 * `client_context` on POST /public/me/orders and POST
 * /public/me/wallet/top-ups — where the buyer seems to be, for the payment
 * routing (docs/checkout/payment-routing.md). Every field optional; send
 * only what is known. Built by lib/client-context.ts.
 */
export interface ClientContext {
  /** the language the app renders in, a language tag: "uk", "uk-UA" */
  app_language?: string
  /** the device's region, ISO 3166 alpha-2: "UA" */
  device_region?: string
  /** the app store account's country — native apps only, never the web */
  store_country?: string
}

/** What a Stripe method may show; absent `offers` = all of them. */
export type StripeOffer = "card" | "apple_pay" | "google_pay" | "link"

/**
 * `routing` on the checkout: who the payment routing took the customer for.
 * Display and support only — `methods` already carries the decision, in its
 * order and in Stripe's `offers`. Absent while the checkout is not routed.
 */
export interface CheckoutRouting {
  profile: "ua" | "default"
  /** the evidence that decided: card_country, plate_country, app_language, no_signal… */
  reason: string
  /** every evidence that spoke, strongest first */
  signals: string[]
  /** the rules' version */
  version: number
}

/**
 * The Stripe method: the SAME PaymentIntent the hosted page confirms, for
 * the Payment Element (web). `publishable_key` belongs to the Stripe account
 * that owns the intent — always use the key from the block, never a
 * hardcoded one. The customer session is short-lived (minutes), so a sheet
 * is built from a fresh read, never from a cached block.
 */
export interface StripeCheckoutMethod {
  provider: "stripe"
  integration: "elements" | "payment_sheet"
  publishable_key: string | null
  client_secret: string
  payment_intent_id: string
  customer_id: string | null
  customer_session_client_secret: string | null
  customer_ephemeral_key_secret: string | null
  merchant_display_name: string
  /**
   * Which of Stripe's ways to show; absent = all of them. Without "card"
   * there is no card form: the wallet buttons only. A value this app does
   * not know is ignored.
   */
  offers?: StripeOffer[]
  apple_pay: { merchant_id: string; country: string } | null
  google_pay: { environment: "test" | "production"; country: string }
  return_url: string | null
}

/**
 * The PayPal method: approve `order_id` with the JS SDK, then POST `capture`.
 * A sandbox checkout with no sandbox PayPal app behind it is `simulated`
 * instead: no order, no SDK, `simulate` completes or declines it.
 */
export interface PayPalCheckoutMethod {
  provider: "paypal"
  integration: "paypal_js" | "paypal_sdk"
  environment: "live" | "sandbox"
  order_id?: string
  client_id?: string
  /** relative API path: POST /public/me/checkouts/:id/paypal/capture */
  capture?: string
  simulated?: boolean
  /** sandbox only: POST /public/me/checkouts/:id/simulate */
  simulate?: string
}

/**
 * The Monobank method: POST `create` mints the invoice, open `page_url` (or
 * `app_url` with the mono app). Sandbox has no Monobank merchant, so the
 * method is `simulated` and `simulate` completes or declines it instead.
 */
export interface MonobankCheckoutMethod {
  provider: "monobank"
  integration: "redirect"
  /** relative API path: POST /public/me/checkouts/:id/monobank */
  create: string
  app_link?: boolean
  simulated?: boolean
  /** sandbox only: POST /public/me/checkouts/:id/simulate */
  simulate?: string
  /** how its button looks; see MethodDisplay */
  display?: MethodDisplay
}

/**
 * `display` on a local method (Monobank today; Hutko, Aircash later) and on
 * its provider in GET /public/checkout/config: how to draw its button, so a
 * local method needs no app release for its look (vignette.id
 * docs/checkout/README.md, "Method display"). Never on Stripe (Apple Pay,
 * Google Pay, Link) or PayPal: those keep their official buttons. Shape,
 * height and spacing stay the app's. Drawn by components/checkout/MethodButton.
 */
export interface MethodDisplay {
  /** the accessibility label, and the text while or instead of the logo */
  title: string
  subtitle?: string | null
  /** a PNG at 3x in the foreground colour, sized in points; null: show `title` */
  logo: { url: string; width: number; height: number } | null
  /** #RRGGBB */
  background: string
  /** #RRGGBB: the text and logo colour */
  foreground: string
  /** #RRGGBB for a light button on a light sheet, or null */
  border: string | null
}

export type CheckoutMethod =
  | StripeCheckoutMethod
  | PayPalCheckoutMethod
  | MonobankCheckoutMethod

export interface CheckoutAttempt {
  /** a string, as every id on the client API */
  id?: string
  provider: string
  integration: string
  platform: string | null
  status: "created" | "processing" | "failed" | "paid" | "canceled"
  failure_code: string | null
  failure_message: string | null
  paid_with: string | null
  created_at: number
}

export interface Checkout {
  /** order batch: the batch custom_id (= the /pay URL's last segment); top-up: "topup_<token>" */
  id: string
  kind: "order_batch" | "top_up"
  status: CheckoutStatus
  env: "live" | "sandbox"
  amount: {
    total: number
    due: number
    currency: string
    wallet: { applied: number; from_balance: number; from_bonuses: number } | null
    /** top-ups: the bonus the wallet credits with the amount */
    bonus?: number
  }
  /** unix seconds; the link stops taking money after it */
  expires_at: number | null
  /** public order ids behind it ([] for a top-up) */
  orders: string[]
  hosted: { url: string; embeddable: boolean } | null
  /**
   * In the order to show them; [] once not open, or with native checkout
   * switched off. May carry a provider or an integration this app does not
   * know (Hutko, added later): skip it — see lib/checkout-methods.ts.
   */
  methods: CheckoutMethod[]
  /** the payment routing's verdict, display only; see CheckoutRouting */
  routing?: CheckoutRouting
  paid_with: string | null
  paid_at: number | null
  attempts: CheckoutAttempt[]
  /** relative API path of the poll; null when there is nothing to poll */
  poll: string | null
  /** false = render `hosted.url` only (kill switch) */
  native_checkout: boolean
}

/** POST /public/me/checkouts/:id/monobank */
export interface MonobankInvoice {
  invoice_id: string
  page_url: string
  app_url: string | null
  expires_at: number
  simulated: boolean
  /** the checkout as it is after the invoice (since 2026-11-23, as the capture) */
  checkout?: Checkout
}

/** GET /public/checkout/config — client-scoped, what to initialise at launch. */
export interface CheckoutConfig {
  env: "live" | "sandbox"
  currency: string
  platform: "ios" | "android" | "web"
  providers: {
    id: "stripe" | "paypal" | "monobank" | "wallet"
    integrations: string[]
    enabled: boolean
    publishable_key?: string
    merchant_display_name?: string
    apple_pay?: { merchant_id: string; country: string } | null
    google_pay?: { environment: string; country: string }
    wallets?: string[]
    client_id?: string
    environment?: string
    pay_later?: boolean
    /** sandbox PayPal without a sandbox PayPal app: every method is simulated */
    simulated?: boolean
    app_link?: boolean
    /** a local provider's button, to preload its logo; see MethodDisplay */
    display?: MethodDisplay
  }[]
  hosted: { embeddable: boolean }
  native_checkout: boolean
  /** which return_url values the client may send: custom schemes, and these hosts */
  return_url: { custom_schemes: boolean; hosts: string[] }
}
