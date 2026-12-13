import { randomUUID } from 'node:crypto'
import type { DbPool } from './db/pool.js'

export async function deleteCatalogEntry(db: DbPool, kind: 'business' | 'deal', id: string, adminId: string) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(900017, 2)')
    let label: string
    let dealIds: string[]
    if (kind === 'business') {
      const { rows } = await client.query<{ name: string }>('SELECT name FROM businesses WHERE id=$1 FOR UPDATE', [id])
      if (!rows[0]) throw Object.assign(new Error('Business not found.'), { statusCode: 404 })
      label = rows[0].name
      const offers = await client.query<{ id: string }>('SELECT id FROM deals WHERE business_id=$1 ORDER BY id FOR UPDATE', [id])
      dealIds = offers.rows.map(offer => offer.id)
      await client.query('DELETE FROM catering_requests WHERE business_id=$1', [id])
      await client.query('DELETE FROM catering_profiles WHERE business_id=$1', [id])
    } else {
      const { rows } = await client.query<{ title: string }>('SELECT title FROM deals WHERE id=$1 FOR UPDATE', [id])
      if (!rows[0]) throw Object.assign(new Error('Offer not found.'), { statusCode: 404 })
      label = rows[0].title
      dealIds = [id]
    }
    await client.query(`DELETE FROM business_reviews WHERE activation_id IN (
      SELECT id FROM deal_activations WHERE deal_id=ANY($1::text[])
    )`, [dealIds])
    await client.query('DELETE FROM deal_activations WHERE deal_id=ANY($1::text[])', [dealIds])
    await client.query('DELETE FROM deal_use_reports WHERE deal_id=ANY($1::text[])', [dealIds])
    await client.query('DELETE FROM deals WHERE id=ANY($1::text[])', [dealIds])
    if (kind === 'business') await client.query('DELETE FROM businesses WHERE id=$1', [id])
    await client.query(
      `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata)
       VALUES($1,$2,'deleted',$3,$4,$5)`,
      [randomUUID(), adminId, kind, id, JSON.stringify({ label, dealIds })],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
