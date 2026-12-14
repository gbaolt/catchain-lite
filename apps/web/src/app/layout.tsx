import type { Metadata } from "next"
import { Suspense } from "react"
import { Geist, Geist_Mono } from "next/font/google"

import "./globals.css"
import { Providers, APP_SCROLL_CONTAINER_ID } from "@/components/providers"
import { SiteHeader } from "@/components/site-header"
import { WalletNetworkAlert } from "@/components/wallet-network-alert"
import { cn } from "@/lib/utils"

const fontSans = Geist({ subsets: ["latin"], variable: "--font-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export const metadata: Metadata = {
  title: "CATchain-Lite",
  description: "Public carbon credit registry records, read directly from the chain.",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", fontSans.variable)}
    >
      <body className="flex h-svh flex-col overflow-hidden">
        <Providers>
          <SiteHeader />
          <Suspense fallback={null}>
            <WalletNetworkAlert />
          </Suspense>
          <main id={APP_SCROLL_CONTAINER_ID} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
            {children}
          </main>
        </Providers>
      </body>
    </html>
  )
}
