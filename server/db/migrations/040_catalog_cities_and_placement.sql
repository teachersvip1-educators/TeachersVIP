CREATE TABLE discover_markets (
  id text PRIMARY KEY,
  name text NOT NULL,
  label text NOT NULL,
  selectable boolean NOT NULL DEFAULT true,
  display_order integer
);

ALTER TABLE discover_markets ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX discover_markets_label_idx ON discover_markets (lower(label));

INSERT INTO discover_markets (id, name, label, display_order, selectable) VALUES
  ('houston', 'Houston', 'Houston, TX', 1, true),
  ('dallas-fort-worth', 'Dallas–Fort Worth', 'Dallas–Fort Worth, TX', 2, true),
  ('indianapolis', 'Indianapolis', 'Indianapolis, IN', 3, true),
  ('atlanta', 'Atlanta', 'Atlanta, GA', 4, true),
  ('miami', 'Miami', 'Miami, FL', 5, true),
  ('orlando', 'Orlando', 'Orlando, FL', 6, true),
  ('tampa', 'Tampa', 'Tampa, FL', 7, true),
  ('washington-dc', 'Washington, DC', 'Washington, DC', 8, true),
  ('maryland', 'Maryland', 'Maryland', 9, true),
  ('bethesda', 'Bethesda', 'Bethesda, MD', 10, true),
  ('new-orleans', 'New Orleans', 'New Orleans, LA', 11, true),
  ('nashville', 'Nashville', 'Nashville, TN', 12, true),
  ('phoenix', 'Phoenix', 'Phoenix, AZ', 13, true),
  ('mesa', 'Mesa', 'Mesa, AZ', 14, true),
  ('chicago', 'Chicago', 'Chicago, IL', 15, true),
  ('washington-dc-maryland', 'Washington, DC / Maryland', 'Washington, DC / Maryland', NULL, false);

ALTER TABLE businesses ADD COLUMN market_id text REFERENCES discover_markets(id);
CREATE INDEX businesses_market_idx ON businesses(market_id) WHERE market_id IS NOT NULL;

-- Use the single known market as the default for new offers at existing partners.
UPDATE businesses b SET market_id=markets.market_id
FROM (
  SELECT d.business_id, min(d.market_id) AS market_id
  FROM deals d JOIN discover_markets m ON m.id=d.market_id
  GROUP BY d.business_id HAVING count(DISTINCT d.market_id)=1
) markets WHERE b.id=markets.business_id;

ALTER TABLE deals ADD COLUMN coming_soon boolean NOT NULL DEFAULT false;
UPDATE deals SET coming_soon=true WHERE id='batters-brunch-location-1';
