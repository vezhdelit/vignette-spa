/**
 * Sharing a passport from Diia into the saved documents (vignette.id
 * docs/diia.md). Signed-in accounts only, like the documents themselves.
 *
 *   GET  /public/me/documents/diia               may the button show, for which documents
 *   POST /public/me/documents/diia {document, return_link?}
 *                                                a request + the deeplink to open;
 *                                                Diia sends the customer to
 *                                                return_link once they have shared
 *   GET  /public/me/documents/diia/:id           poll it after Diia
 *   POST /public/me/documents/diia/:id/simulate  sandbox: answer as Diia would
 *
 * The deeplink is only in the start answer. A request lives 15 minutes;
 * once received, its `documents` are already in the saved documents.
 * Ids are opaque strings (UUIDs since 30.12.2026).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiResult } from "@/lib/api"
import { useSessionScope } from "@/queries/session"
import { documentKeys } from "@/queries/documents"
import type { DiiaAvailability, DiiaDocument, DiiaRequest } from "@/types/api"

const PATH = "/public/me/documents/diia"

/** Where Diia sends the customer back: the account page, documents open. */
export const DIIA_RETURN_PARAM = "diia"
export const diiaReturnLink = () =>
  `${window.location.origin}/account?${DIIA_RETURN_PARAM}=return`

/*
 * The pending request survives the trip to Diia: coming back through the
 * return link may open a new tab, which has none of this one's state.
 * One per session scope, dropped once it is no longer pending or lapsed.
 */
type Remembered = { id: string; expires_at: number }
const storageKey = (scope: string) => `vignette.diia.request.${scope}`

export function rememberedDiiaRequest(scope: string): string | null {
  try {
    const raw = window.localStorage.getItem(storageKey(scope))
    if (!raw) return null
    const remembered = JSON.parse(raw) as Remembered
    if (typeof remembered.id === "string" && remembered.expires_at * 1000 > Date.now()) {
      return remembered.id
    }
    window.localStorage.removeItem(storageKey(scope))
  } catch {
    // storage off or a bad entry: nothing to resume
  }
  return null
}

export function rememberDiiaRequest(scope: string, request: Remembered) {
  try {
    window.localStorage.setItem(
      storageKey(scope),
      JSON.stringify({ id: request.id, expires_at: request.expires_at }),
    )
  } catch {
    // storage off: the request still works in this tab
  }
}

export function forgetDiiaRequest(scope: string) {
  try {
    window.localStorage.removeItem(storageKey(scope))
  } catch {
    // nothing to forget
  }
}

export const diiaKeys = {
  availability: (scope: string) => ["diia", scope, "availability"] as const,
  request: (scope: string, id: string) => ["diia", scope, "request", id] as const,
}

export function useDiiaAvailability() {
  const { scope, ready, guest, userId } = useSessionScope()
  return useQuery({
    queryKey: diiaKeys.availability(scope),
    queryFn: () => apiResult<DiiaAvailability>(PATH),
    enabled: ready && userId !== null && !guest,
    staleTime: 60_000,
  })
}

export function useStartDiia() {
  const queryClient = useQueryClient()
  const { scope } = useSessionScope()
  return useMutation({
    mutationFn: ({ document, returnLink }: { document: DiiaDocument; returnLink?: string }) =>
      apiResult<DiiaRequest>(PATH, {
        method: "POST",
        body: returnLink ? { document, return_link: returnLink } : { document },
      }),
    onSuccess: (request) => {
      // keep the start answer's deeplink beside the polled reads
      queryClient.setQueryData(diiaKeys.request(scope, request.id), request)
      if (request.status === "pending") rememberDiiaRequest(scope, request)
    },
  })
}

/** The request, polled every 2 s while it is pending. */
export function useDiiaRequest(id: string | null) {
  const queryClient = useQueryClient()
  const { scope } = useSessionScope()
  return useQuery({
    queryKey: diiaKeys.request(scope, id ?? ""),
    queryFn: async () => {
      const previous = queryClient.getQueryData<DiiaRequest>(diiaKeys.request(scope, id ?? ""))
      const request = await apiResult<DiiaRequest>(`${PATH}/${id}`)
      if (request.status === "received") {
        void queryClient.invalidateQueries({ queryKey: documentKeys.all(scope) })
      }
      return { ...request, deeplink: request.deeplink ?? previous?.deeplink ?? null }
    },
    enabled: id !== null,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 2_000 : false),
  })
}

export function useSimulateDiia() {
  const queryClient = useQueryClient()
  const { scope } = useSessionScope()
  return useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: "success" | "failure" }) =>
      apiResult<DiiaRequest>(`${PATH}/${id}/simulate`, {
        method: "POST",
        body: { outcome },
      }),
    onSuccess: (request) => {
      queryClient.setQueryData(diiaKeys.request(scope, request.id), request)
      void queryClient.invalidateQueries({ queryKey: documentKeys.all(scope) })
    },
  })
}
