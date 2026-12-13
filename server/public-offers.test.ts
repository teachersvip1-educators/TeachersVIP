import { describe, expect, it } from "vitest"
import { DISCOVER_MARKETS } from "../shared/discover-markets"
import { publicOfferPreviews, publicOffersForMarket } from "./public-offers"

const nationwideOfferIds = ["holland-america-line", "norwegian-cruise-line"]

describe("public offers by market", () => {
  it("shows exactly the offers redeemable in Houston", () => {
    expect(publicOffersForMarket("houston").map((offer) => offer.id)).toEqual([
      "childrens-museum-houston",
      "dave-and-busters-houston",
      "half-price-books",
      "texas-de-brazil",
      ...nationwideOfferIds,
    ])
  })

  it("keeps city-specific offers in their own city", () => {
    expect(publicOffersForMarket("phoenix").map((offer) => offer.id)).toEqual([
      "pinedas-auto-glass",
      "tap-that-downtown",
      "dave-and-busters-phoenix",
      "arizona-grand-resort",
      ...nationwideOfferIds,
    ])
    expect(publicOffersForMarket("mesa").map((offer) => offer.id)).toEqual(["meineke-mesa", ...nationwideOfferIds])
    expect(publicOffersForMarket("washington-dc").map((offer) => offer.id)).toEqual([
      "national-museum-of-women-in-the-arts",
      ...nationwideOfferIds,
    ])
    expect(publicOffersForMarket("bethesda").map((offer) => offer.id)).toEqual(["kid-museum", ...nationwideOfferIds])
  })

  it("includes offers in applicable regional markets", () => {
    expect(publicOffersForMarket("maryland").map((offer) => offer.id)).toEqual(["kid-museum", ...nationwideOfferIds])
    expect(publicOffersForMarket("dallas-fort-worth").map((offer) => offer.id)).toEqual([
      "half-price-books",
      "texas-de-brazil",
      ...nationwideOfferIds,
    ])
  })

  it("shows both cruise offers once in all locations and present or future markets", () => {
    for (const marketId of [undefined, ...DISCOVER_MARKETS.map(market => market.id), "new-market"]) {
      const cruiseOffers = publicOfferPreviews(marketId).filter(offer => nationwideOfferIds.includes(offer.id))
      expect(cruiseOffers.map(offer => offer.id)).toEqual(nationwideOfferIds)
    }
    expect(publicOffersForMarket("new-market").map(offer => offer.id)).toEqual(nationwideOfferIds)
  })
})
