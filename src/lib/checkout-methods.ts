import type { CheckoutMethod } from "@/types/api"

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
