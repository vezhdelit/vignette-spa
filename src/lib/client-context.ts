import { currentLanguage } from "@/i18n"
import type { ClientContext } from "@/types/api"

/**
 * `client_context` for POST /public/me/orders and POST
 * /public/me/wallet/top-ups (docs/checkout/payment-routing.md): what this
 * client knows about where the buyer is, so the server can order the ways to
 * pay for them. Only what we actually know is sent — a guess would weigh as
 * much as a fact on the server's side:
 *
 * - `app_language`: the language the UI renders in (the user's pick, or the
 *   device's language we followed);
 * - `device_region`: the region of the browser's first locale that names
 *   one ("uk-UA" → "UA"); omitted when none does ("uk" alone says nothing
 *   about where the device is);
 * - `store_country`: never — a website has no store account.
 *
 * The answer's `routing` block is display only; the decision is already in
 * the order of `methods`.
 */
export function clientContext(): ClientContext | undefined {
  const context: ClientContext = {}
  const language = currentLanguage()
  if (language) context.app_language = language
  const region = deviceRegion()
  if (region) context.device_region = region
  return Object.keys(context).length ? context : undefined
}

/** `{ client_context }` to spread into a request body, or nothing at all. */
export function withClientContext(): { client_context?: ClientContext } {
  const context = clientContext()
  return context ? { client_context: context } : {}
}

function deviceRegion(): string | null {
  if (typeof navigator === "undefined") return null
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const tag of tags) {
    if (!tag) continue
    try {
      const region = new Intl.Locale(tag).region
      // a two-letter country, never a UN M.49 area code ("es-419")
      if (region && /^[A-Z]{2}$/.test(region)) return region
    } catch {
      /* a tag Intl cannot parse — try the next one */
    }
  }
  return null
}
