"use client"

import { ChevronDownIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { READ_NETWORKS, type NetworkSlug } from "@/lib/networks"
import { useReadNetwork } from "@/lib/url-state"
import { cn } from "@/lib/utils"

const NETWORK_DOT: Record<NetworkSlug, string> = {
  anvil: "bg-chart-3",
  sepolia: "bg-chart-1",
}

function NetworkDot({ slug }: { slug: NetworkSlug }) {
  return (
    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", NETWORK_DOT[slug])} />
  )
}

export function NetworkMenu() {
  const { network, setNetwork } = useReadNetwork()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" aria-label={`Read network: ${network.name}`} />}
      >
        <NetworkDot slug={network.slug} />
        {network.name}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Read network</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={network.slug}
            onValueChange={(slug: NetworkSlug) => void setNetwork(slug)}
          >
            {READ_NETWORKS.map((option) => (
              <DropdownMenuRadioItem key={option.slug} value={option.slug} closeOnClick>
                <NetworkDot slug={option.slug} />
                <span className="flex min-w-0 flex-col">
                  <span>{option.name}</span>
                  {option.unavailable === null ? null : (
                    <span className="text-muted-foreground">{option.unavailable}</span>
                  )}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Same footprint as the trigger while search params resolve. */
export function NetworkMenuFallback() {
  return <Skeleton className="h-8 w-24" />
}
