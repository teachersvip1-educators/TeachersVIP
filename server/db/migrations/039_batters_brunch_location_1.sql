-- Publish first access for the original Humble restaurant under the existing partner.
WITH partner AS (
  SELECT business_id AS id FROM deals WHERE id = 'batters-brunch-grand-opening'
  UNION ALL
  SELECT id FROM businesses
  WHERE id = 'batters-and-brunch'
    AND NOT EXISTS (SELECT 1 FROM deals WHERE id = 'batters-brunch-grand-opening')
)
INSERT INTO deals (
  id, business_id, title, description, channel, category, restrictions,
  estimated_savings_cents, featured, image_url, published, cta_type,
  event_name, event_location, usage_limit_count, usage_limit_period, market_id
)
SELECT 'batters-brunch-location-1', id, 'Location 1 – Educator Perks',
       'Educator perks are coming soon to Batters & Brunch’s Humble location at 9739 N Sam Houston Parkway E, Suite 200. Join TeachersVIP and request first access.',
       'in_person', 'Dining', 'First access is available exclusively to verified educators. Educator perks are coming soon.',
       0, false, '/batters-and-brunch-location-1.webp', true, 'get_launch_invite',
       'Batters & Brunch Location 1', '9739 N Sam Houston Parkway E, Suite 200, Humble, TX 77346',
       NULL, 'none', 'houston'
FROM partner
ON CONFLICT (id) DO NOTHING;
