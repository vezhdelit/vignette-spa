import { useState } from "react"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import type { MethodDisplay } from "@/types/api"

/**
 * A local payment method's button, drawn from the server's `display` block
 * (vignette.id docs/checkout/README.md, "Method display"): its colours, and
 * its logo or — while the logo loads, when there is none yet, or when it
 * fails — its title. Shape and height are ours, the same as the other big
 * buttons of the sheet, so every method looks like one family.
 *
 * Only for methods with no official button of their own (Monobank today).
 * Without a usable block the caller renders its own button:
 * lib/checkout-methods.ts#usableDisplay says whether this one can be drawn.
 */
export function MethodButton({
  display,
  busy,
  disabled,
  onClick,
}: {
  display: MethodDisplay
  busy?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  const [logoFailed, setLogoFailed] = useState(false)
  const logo = display.logo && !logoFailed ? display.logo : null

  return (
    <button
      type="button"
      aria-label={display.title}
      disabled={disabled || busy}
      onClick={onClick}
      style={{
        background: display.background,
        color: display.foreground,
        borderColor: display.border ?? "transparent",
      }}
      className={cn(
        "flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-4 transition",
        "hover:brightness-110 active:brightness-95 disabled:opacity-60"
      )}
    >
      {busy ? (
        <Spinner className="size-5" />
      ) : logo ? (
        <img
          src={logo.url}
          width={logo.width}
          height={logo.height}
          alt=""
          className="max-h-8 w-auto"
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <span className="text-[17px] font-extrabold">{display.title}</span>
      )}
      {!busy && display.subtitle && (
        <span className="text-[12px] font-semibold opacity-80">{display.subtitle}</span>
      )}
    </button>
  )
}

