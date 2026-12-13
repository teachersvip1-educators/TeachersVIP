import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { DISCOVER_MARKETS, type DiscoverMarket } from "../shared/discover-markets"
import { api, post } from "./lib/api"

const Cities = createContext<{
  markets: readonly DiscoverMarket[]
  addMarket: (market: DiscoverMarket) => void
}>({ markets: DISCOVER_MARKETS, addMarket: () => {} })

export function DiscoverCitiesProvider({ children }: { children: ReactNode }) {
  const [markets, setMarkets] = useState<readonly DiscoverMarket[]>(DISCOVER_MARKETS)
  useEffect(() => {
    const controller = new AbortController()
    void api<{ markets: DiscoverMarket[] }>("/discover-markets", { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setMarkets(result.markets) })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  function addMarket(market: DiscoverMarket) {
    setMarkets(current => [...current.filter(item => item.id !== market.id), market])
  }
  return <Cities.Provider value={{ markets, addMarket }}>{children}</Cities.Provider>
}

export function useDiscoverCities() {
  return useContext(Cities).markets
}

export default function AdminDiscoverCities() {
  const { markets, addMarket } = useContext(Cities)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")

  async function addCity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const { market } = await post<{ market: DiscoverMarket }>("/admin/discover-markets", {
        name: data.get("name"), region: data.get("region"),
      })
      addMarket(market)
      form.reset()
      setMessage(`${market.label} is now in Discover.`)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="admin-card admin-business-detail">
    <Link to="/admin/businesses-deals">← Business Partners</Link>
    <form className="admin-form" onSubmit={addCity}>
      <label className="field"><span>City</span><input name="name" required minLength={2} maxLength={80} /></label>
      <label className="field"><span>State or region</span><input name="region" required minLength={2} maxLength={40} placeholder="e.g. TX" /></label>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message} <Link to="/admin/businesses/new">Add Business</Link></p>}
      <button className="action action-gold" disabled={busy}>{busy ? "Adding…" : "Add City"}</button>
    </form>
    <h2>Discover cities</h2>
    <ul>{markets.map(market => <li key={market.id}>{market.label}</li>)}</ul>
  </section>
}
