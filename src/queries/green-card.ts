/**
 * Green Card pricing on the public API (vignette.id docs/insurance/README.md).
 *
 *   GET  /public/catalog/green-card          the rules — client credential, cached per launch
 *   POST /public/me/green-card/calculate     the SERVER's signed price; the app never computes one
 *   GET  /public/insurance/handbooks/*       the insurer's cities, makes and models for the form
 *
 * Pricing is per insurance product; the policies themselves are shared by
 * every product (queries/insurances.ts) and ride on every order object as
 * `insurance[]`, so the Home cards need no list call of their own.
 */
import { useQuery } from "@tanstack/react-query"
import { apiResult } from "@/lib/api"
import { useSessionScope } from "@/queries/session"
import type {
  GreenCardCalculateBody,
  GreenCardCalculation,
  GreenCardCatalog,
  InsuranceCity,
  InsuranceHandbookItem,
} from "@/types/api"

export const greenCardKeys = {
  catalog: ["green-card", "catalog"] as const,
  handbooks: ["green-card", "handbooks"] as const,
}

/** The rules, once per launch — they change with deploys, not with users. */
export function useGreenCardCatalog() {
  const { ready } = useSessionScope()
  return useQuery({
    queryKey: greenCardKeys.catalog,
    queryFn: () => apiResult<GreenCardCatalog>("/public/catalog/green-card"),
    enabled: ready,
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  })
}

/**
 * The insurer's cities whose name contains `search` (2+ letters). The
 * policyholder's city must be one of these names: the insurer takes its own
 * Ukrainian name, never free text. Every search asks the insurer, so the
 * caller debounces. No retry: an API without the route (an older server)
 * fails at once and the form falls back to free text.
 */
export function useInsuranceCities(search: string) {
  const { ready } = useSessionScope()
  const needle = search.trim()
  return useQuery({
    queryKey: [...greenCardKeys.handbooks, "cities", needle],
    queryFn: async () =>
      (
        await apiResult<{ cities: InsuranceCity[] }>("/public/insurance/handbooks/cities", {
          query: { search: needle },
        })
      ).cities,
    enabled: ready && needle.length >= 2,
    staleTime: 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/** Every make the insurer knows, once per launch (filtered on the device). */
export function useInsuranceBrands() {
  const { ready } = useSessionScope()
  return useQuery({
    queryKey: [...greenCardKeys.handbooks, "brands"],
    queryFn: async () =>
      (await apiResult<{ brands: InsuranceHandbookItem[] }>("/public/insurance/handbooks/brands"))
        .brands,
    enabled: ready,
    staleTime: 24 * 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/** One make's models (its id from useInsuranceBrands), filtered on the device. */
export function useInsuranceModels(brandId: string | null) {
  const { ready } = useSessionScope()
  return useQuery({
    queryKey: [...greenCardKeys.handbooks, "models", brandId],
    queryFn: async () =>
      (
        await apiResult<{ models: InsuranceHandbookItem[] }>(
          `/public/insurance/handbooks/brands/${encodeURIComponent(brandId ?? "")}/models`,
        )
      ).models,
    enabled: ready && brandId !== null,
    staleTime: 24 * 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/**
 * The price of one policy, signed by the server. Its own rate limits
 * (120/h per IP, 60/h per install), so callers debounce and never calculate
 * per keystroke; the result expires at `expires_at`.
 */
export function calculateGreenCard(body: GreenCardCalculateBody): Promise<GreenCardCalculation> {
  return apiResult<GreenCardCalculation>("/public/me/green-card/calculate", {
    method: "POST",
    body,
  })
}
