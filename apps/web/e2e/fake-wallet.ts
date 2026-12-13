import type { Page } from "@playwright/test"

/**
 * Installs an EIP-1193 provider at window.ethereum that is already authorized
 * for the page (eth_accounts returns an account), as a wallet extension would
 * be after an earlier visit. wagmi reconnects to it on load.
 */
export async function installFakeWallet(page: Page, chainIdHex: string) {
  await page.addInitScript((initialChainId: string) => {
    let chainId = initialChainId
    const listeners = new Map<string, Set<(value: unknown) => void>>()
    const emit = (event: string, value: unknown) =>
      listeners.get(event)?.forEach((listener) => listener(value))
    const account = "0x0000000000000000000000000000000000000001"
    const requests: string[] = []
    Object.defineProperty(window, "__walletRequests", { value: requests })

    const provider = {
      isMetaMask: true,
      async request({ method, params }: { method: string; params?: unknown[] }) {
        requests.push(method)
        switch (method) {
          case "eth_accounts":
          case "eth_requestAccounts":
            return [account]
          case "eth_chainId":
            return chainId
          case "wallet_switchEthereumChain": {
            chainId = (params?.[0] as { chainId: string }).chainId
            setTimeout(() => emit("chainChanged", chainId), 0)
            return null
          }
          default:
            throw Object.assign(new Error(`Unsupported method ${method}`), { code: 4200 })
        }
      },
      on(event: string, listener: (value: unknown) => void) {
        if (!listeners.has(event)) listeners.set(event, new Set())
        listeners.get(event)!.add(listener)
        return provider
      },
      removeListener(event: string, listener: (value: unknown) => void) {
        listeners.get(event)?.delete(listener)
        return provider
      },
    }

    Object.defineProperty(window, "ethereum", { value: provider, configurable: true })
  }, chainIdHex)
}

/** Methods the page sent to the fake wallet, in order. */
export function walletRequests(page: Page) {
  return page.evaluate(() => (window as unknown as { __walletRequests: string[] }).__walletRequests)
}
