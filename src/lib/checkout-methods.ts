import type { CheckoutMethod, MethodDisplay } from "@/types/api"

/**
 * The integrations this app's sheet can render, per provider. Anything else
 * in a checkout's `methods` — a provider added after this build (Hutko), or a
 * native-app integration (Stripe's payment_sheet) — is skipped, never shown
 * as an empty tab: the server lists the methods in the order to show them,
 * and a client renders the ones it knows (docs/checkout/payment-routing.md).
 */
const RENDERABLE: Record<CheckoutMethod["provider"], readonly string[]> = {
  stripe: ["elements"],
  paypal: ["paypal_js"],
  monobank: ["redirect"],
}

/** The checkout's methods this app can render, in the server's order. */
export function usableMethods(methods: readonly unknown[]): CheckoutMethod[] {
  return methods.filter((m): m is CheckoutMethod => {
    if (!m || typeof m !== "object") return false
    const { provider, integration } = m as { provider?: unknown; integration?: unknown }
    if (typeof provider !== "string" || typeof integration !== "string") return false
    return (
      Object.hasOwn(RENDERABLE, provider) &&
      RENDERABLE[provider as CheckoutMethod["provider"]].includes(integration)
    )
  })
}

const HEX = /^#[0-9A-Fa-f]{6}$/

/**
 * Whether a `display` block can be drawn: a title and real colours. Anything
 * else (a malformed block, an older server) falls back to the caller's own
 * button rather than an unreadable one.
 */
export function usableDisplay(
  display: MethodDisplay | undefined | null
): display is MethodDisplay {
  return Boolean(
    display &&
      typeof display.title === "string" &&
      display.title.trim() &&
      HEX.test(display.background) &&
      HEX.test(display.foreground) &&
      (display.border === null || display.border === undefined || HEX.test(display.border))
  )
}
