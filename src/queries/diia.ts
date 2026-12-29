/**
 * Sharing a passport from Diia into the saved documents (vignette.id
 * docs/diia.md). Signed-in accounts only, like the documents themselves.
 *
 *   GET  /public/me/documents/diia               may the button show, for which documents
 *   POST /public/me/documents/diia {document}    a request + the deeplink to open
 *   GET  /public/me/documents/diia/:id           poll it after Diia
 *   POST /public/me/documents/diia/:id/simulate  sandbox: answer as Diia would
 *
 * The deeplink is only in the start answer. A request lives 15 minutes;
 * once received, its `documents` are already in the saved documents.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiResult } from "@/lib/api"
import { useSessionScope } from "@/queries/session"
import { documentKeys } from "@/queries/documents"
import type { DiiaAvailability, DiiaDocument, DiiaRequest } from "@/types/api"

const PATH = "/public/me/documents/diia"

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
    mutationFn: (document: DiiaDocument) =>
      apiResult<DiiaRequest>(PATH, { method: "POST", body: { document } }),
    onSuccess: (request) => {
      // keep the start answer's deeplink beside the polled reads
      queryClient.setQueryData(diiaKeys.request(scope, request.id), request)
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
