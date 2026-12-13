"use client"

import { TriangleAlertIcon } from "lucide-react"
import { useAccount, useSwitchChain } from "wagmi"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { isReadChainId } from "@/lib/networks"
import { useReadNetwork } from "@/lib/url-state"

/**
 * Shown only when a wallet is already connected on a chain the dashboard does
 * not support. Reads never depend on the wallet; this offers one switch to the
 * selected read network.
 */
export function WalletNetworkAlert() {
  const { isConnected, chainId } = useAccount()
  const { network } = useReadNetwork()
  const { switchChain, isPending, error } = useSwitchChain()

  if (!isConnected || chainId === undefined || isReadChainId(chainId)) return null

  return (
    <div className="px-page pt-4">
      <Alert>
        <TriangleAlertIcon />
        <AlertTitle>Unsupported network</AlertTitle>
        <AlertDescription>
          Your wallet is on another network. Public records are still available on{" "}
          {network.name}.
          {error === null ? null : (
            <span className="text-destructive"> The wallet did not switch networks.</span>
          )}
        </AlertDescription>
        <div className="col-start-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            disabled={isPending}
            onClick={() => switchChain({ chainId: network.id })}
          >
            {isPending ? <Spinner data-icon="inline-start" /> : null}
            Switch to {network.name}
          </Button>
        </div>
      </Alert>
    </div>
  )
}
