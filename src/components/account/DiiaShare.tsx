import { useEffect, useState } from "react"
import { ExternalLink, Smartphone } from "lucide-react"
import { useT } from "@/i18n"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { apiErrorMessage } from "@/lib/api"
import {
  diiaReturnLink,
  forgetDiiaRequest,
  rememberedDiiaRequest,
  useDiiaAvailability,
  useDiiaRequest,
  useSimulateDiia,
  useStartDiia,
} from "@/queries/diia"
import { useSessionScope } from "@/queries/session"
import type { DiiaDocument } from "@/types/api"

/**
 * Account → Saved documents → "Share from Diia": start a request for one of
 * the offered documents, get the customer into Diia, and poll until Diia has
 * answered. Diia is a phone app, so:
 *   - on a phone the deeplink opens in this tab (no stray tab left behind),
 *     with a return link that brings the customer back;
 *   - on a computer the deeplink is a QR code on this page, scanned with the
 *     phone, and the page keeps polling; no return link (it would open on
 *     the phone). A sandbox request has no deeplink: two buttons answer it the
 * way Diia would. Hidden when the API does not offer Diia (switched off, or
 * not configured on this deployment).
 *
 * Diia sends the customer back to the account page (diiaReturnLink), which
 * may be a new tab: the pending request is remembered per session and
 * picked up again here.
 */
export function DiiaShare() {
  const { t } = useT()
  const availability = useDiiaAvailability()
  const start = useStartDiia()
  const simulate = useSimulateDiia()
  const { scope } = useSessionScope()
  const [requestId, setRequestId] = useState<string | null>(() => rememberedDiiaRequest(scope))
  const request = useDiiaRequest(requestId)
  const status = request.data?.status

  // answered, failed or lapsed: nothing left to resume
  useEffect(() => {
    if (status && status !== "pending") forgetDiiaRequest(scope)
  }, [status, scope])

  if (!availability.data?.available) return null

  const phone = isPhone()
  const begin = (document: DiiaDocument) =>
    start.mutate(
      { document, returnLink: phone ? diiaReturnLink() : undefined },
      {
        onSuccess: (started) => {
          setRequestId(started.id)
          // the request is remembered (queries/diia.ts), so leaving the page
          // for Diia loses nothing
          if (started.deeplink && phone) window.location.assign(started.deeplink)
        },
      },
    )
  const current = request.data
  const error = start.error ?? simulate.error ?? request.error

  return (
    <div className="mb-3 space-y-2 rounded-2xl border-2 border-brand-tint px-3.5 py-3">
      <div className="flex items-center gap-2">
        <Smartphone className="size-4 text-brand" />
        <p className="font-extrabold text-navy">{t("documents.diia.title")}</p>
      </div>

      {!current || current.status !== "pending" ? (
        <>
          <p className="text-xs font-semibold text-navy-soft">{t("documents.diia.hint")}</p>
          {current?.status === "received" && (
            <p className="text-[13px] font-semibold text-mint">
              {t("documents.diia.received", { count: current.documents.length })}
            </p>
          )}
          {(current?.status === "failed" || current?.status === "expired") && (
            <p className="text-[13px] font-semibold text-pink">
              {t(current.status === "failed" ? "documents.diia.failed" : "documents.diia.expired")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {availability.data.documents.map((document) => (
              <Button
                key={document}
                type="button"
                variant="brand"
                size="chip"
                disabled={start.isPending}
                onClick={() => begin(document)}
              >
                {t(`documents.diia.start.${document}` as Parameters<typeof t>[0])}
              </Button>
            ))}
          </div>
        </>
      ) : current.simulated ? (
        <>
          <p className="text-xs font-semibold text-navy-soft">{t("documents.diia.simulated")}</p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="mint"
              size="chip"
              disabled={simulate.isPending}
              onClick={() => simulate.mutate({ id: current.id, outcome: "success" })}
            >
              {t("documents.diia.simulate_success")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="chip"
              disabled={simulate.isPending}
              onClick={() => simulate.mutate({ id: current.id, outcome: "failure" })}
            >
              {t("documents.diia.simulate_failure")}
            </Button>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {current.deeplink && !phone && <DiiaQr url={current.deeplink} />}
          <div className="flex flex-wrap items-center gap-3">
            <Spinner />
            <p className="text-[13px] font-semibold text-navy-soft">{t("documents.diia.waiting")}</p>
            {current.deeplink && phone && (
              // a tap, in case the automatic switch did not open the app
              <Button asChild variant="outline" size="chip">
                <a href={current.deeplink}>
                  {t("documents.diia.open")} <ExternalLink className="size-3.5" />
                </a>
              </Button>
            )}
          </div>
        </div>
      )}

      {error && <p className="text-[13px] font-semibold text-pink">{apiErrorMessage(error)}</p>}
    </div>
  )
}

/** Diia is a phone app: phones open it, everything else scans a QR code. */
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

/**
 * The deeplink as a QR code, for a computer: the phone's camera opens Diia
 * on it. The encoder is loaded when the code is first shown.
 */
function DiiaQr({ url }: { url: string }) {
  const { t } = useT()
  const [svg, setSvg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void import("uqr")
      .then(({ renderSVG }) => {
        if (!cancelled) setSvg(renderSVG(url, { ecc: "M", border: 1 }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [url])

  if (!svg) return null
  return (
    <div className="flex items-center gap-3">
      <div
        role="img"
        aria-label={t("documents.diia.scan")}
        className="size-36 shrink-0 rounded-xl bg-white p-1 [&_svg]:size-full"
        // our own encoder's SVG of Diia's deeplink
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="text-[13px] font-semibold text-navy-soft">{t("documents.diia.scan")}</p>
    </div>
  )
}
