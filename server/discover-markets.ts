import { z } from 'zod'
import type { DiscoverMarket } from '../shared/discover-markets.js'
import type { DbPool } from './db/pool.js'

export const discoverMarketSchema = z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

export async function requireDiscoverMarket(db: Pick<DbPool, 'query'>, id: string) {
  const { rows } = await db.query<DiscoverMarket>('SELECT id,name,label FROM discover_markets WHERE id=$1', [id])
  if (!rows[0]) {
    throw Object.assign(new Error('Choose an existing Discover city.'), { statusCode: 400, field: 'market' })
  }
  return rows[0]
}
