import type { DiscoverMarketId } from "./discover-markets.js"

export type PublicOfferPreview = {
  id: string
  businessName: string
  title: string
  category: "Food & Drink" | "Shopping" | "Services" | "Sports & Events"
  location: string
}

export type PublicOffer = PublicOfferPreview & {
  marketIds: readonly DiscoverMarketId[]
  details: string
  providerUrl: string
  providerLabel?: string
}
