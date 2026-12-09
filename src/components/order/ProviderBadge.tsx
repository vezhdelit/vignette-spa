import { cn } from "@/lib/utils"
import type { InsuranceProvider } from "@/types/api"

/**
 * Who an insurance policy is bought through, as the server describes it
 * (`provider` on the Green Card catalogue and on every policy, 2026-12-09):
 * the supplied logo as-is — the artwork carries its own background — sized
 * by height. Nothing when the server sent no provider, so a second provider
 * shows up here with no change to the app.
 */
export function ProviderBadge({
  provider,
  className,
}: {
  provider: InsuranceProvider | null | undefined
  /** sets the height; the width follows the artwork */
  className?: string
}) {
  if (!provider) return null
  return (
    <img
      src={provider.logo_url}
      alt={provider.name}
      title={provider.name}
      draggable={false}
      className={cn("block h-4 w-auto shrink-0 select-none", className)}
    />
  )
}
