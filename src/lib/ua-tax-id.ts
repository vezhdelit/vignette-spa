/**
 * The Ukrainian individual tax number (РНОКПП, the "ІПН"), checked the way
 * the server checks it (vignette.id api/helpers/ua-tax-id.js): the tenth
 * digit is a check digit over the first nine, and the first five are the
 * holder's birth date as days since 31.12.1899. Pure arithmetic — it catches
 * typos, never an invented number (no register can be asked).
 */
const TAX_ID = /^\d{10}$/
const WEIGHTS = [-1, 5, 7, 9, 4, 6, 10, 5, 7]
const DAY_MS = 24 * 60 * 60 * 1000
const EPOCH = Date.UTC(1899, 11, 31)

/** 10 digits whose last one is the check digit. */
export function isValidTaxId(taxId: string): boolean {
  if (!TAX_ID.test(taxId)) return false
  const sum = WEIGHTS.reduce((s, w, i) => s + w * Number(taxId[i]), 0)
  return (((sum % 11) + 11) % 11) % 10 === Number(taxId[9])
}

/** The birth date the number encodes, "YYYY-MM-DD"; null for anything but 10 digits. */
export function birthOfTaxId(taxId: string): string | null {
  if (!TAX_ID.test(taxId)) return null
  return new Date(EPOCH + Number(taxId.slice(0, 5)) * DAY_MS).toISOString().slice(0, 10)
}
