import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

/** One suggestion: what is shown, a quieter hint beside it, what is filled in. */
export interface HandbookOption {
  key: string
  label: string
  hint?: string | null
  value: string
}

/**
 * A text field that suggests the insurer's own names as the user types — the
 * Green Card's city, make and model (GET /public/insurance/handbooks/*).
 * Typing stays free; picking a suggestion fills the field with its `value`.
 * Whether a free-typed value is acceptable is the form's rule, not this
 * field's.
 */
export function HandbookField({
  value,
  onChange,
  options,
  loading = false,
  label,
  problem,
  className,
  inputClassName,
}: {
  value: string
  onChange: (next: string) => void
  options: HandbookOption[]
  loading?: boolean
  label: string
  problem?: string
  className?: string
  inputClassName?: string
}) {
  const [open, setOpen] = useState(false)
  // nothing to suggest when the one suggestion is what is already there
  const useful = options.filter((o) => o.value !== value || options.length > 1)
  const shown = open && useful.length > 0
  return (
    <div className={cn("relative", className)}>
      <Input
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false)
        }}
        placeholder={label}
        aria-label={label}
        aria-invalid={Boolean(problem)}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        autoComplete="off"
        className={cn(inputClassName, problem && "ring-2 ring-pink/60", loading && "pr-9")}
      />
      {loading && open && (
        <Spinner className="pointer-events-none absolute top-3.5 right-3 text-navy-soft" />
      )}
      {shown && (
        <ul
          role="listbox"
          aria-label={label}
          className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-xl bg-white py-1 shadow-lg ring-1 ring-black/5"
        >
          {useful.map((option) => (
            <li
              key={option.key}
              role="option"
              aria-selected={option.value === value}
              // mousedown, not click: the input's blur would close the list first
              onMouseDown={(e) => {
                e.preventDefault()
                onChange(option.value)
                setOpen(false)
              }}
              className="cursor-pointer px-3.5 py-2 text-[15px] font-semibold text-navy hover:bg-[#f1f4f8]"
            >
              {option.label}
              {option.hint && (
                <span className="ml-1.5 text-xs font-medium text-navy-soft">{option.hint}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="mt-1 px-1 text-xs font-semibold text-pink">{problem}</p>}
    </div>
  )
}
