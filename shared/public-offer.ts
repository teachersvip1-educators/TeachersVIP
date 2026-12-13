import type { DiscoverMarketId } from "./discover-markets.js"

export const TRAVEL_AND_HOTELS = "Travel & Hotels"

export type PublicOfferPreview = {
  id: string
  businessName: string
  title: string
  category: "Food & Drink" | "Shopping" | "Services" | "Sports & Events" | typeof TRAVEL_AND_HOTELS
  location: string
  featured?: true
}

export type PublicOffer = PublicOfferPreview & {
  marketIds: readonly DiscoverMarketId[] | "all"
  details: string
  providerUrl: string
  providerLabel?: string
}
