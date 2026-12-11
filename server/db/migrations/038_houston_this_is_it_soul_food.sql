-- The restaurant’s official site supplies its Humble address, hours and map pin.
INSERT INTO businesses (
  id, name, category, description, image_url, website_url, distance, address,
  latitude, longitude, opening_hours, hours_timezone, published
) VALUES (
  'houston-this-is-it-soul-food', 'Houston This Is It Soul Food', 'Dining',
  'Family-owned restaurant serving classic Southern soul food since 1959.',
  '/houston-this-is-it-soul-food.webp', 'https://www.houstonthisisit.com/', 'Humble, TX',
  '9441 Farm to Market 1960 Bypass Rd W, Suite 700, Humble, TX 77338',
  30.0060845, -95.2843218,
  '{
    "tue":[{"open":"11:00","close":"20:00"}],
    "wed":[{"open":"11:00","close":"20:00"}],
    "thu":[{"open":"11:00","close":"20:00"}],
    "fri":[{"open":"11:00","close":"20:00"}],
    "sat":[{"open":"11:00","close":"20:00"}],
    "sun":[{"open":"11:00","close":"18:00"}]
  }'::jsonb, 'America/Chicago', true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO business_locations (
  id, business_id, location_name, address, city, timezone, latitude,
  longitude, geofence_radius_m, active
) VALUES (
  'houston-this-is-it-soul-food:humble', 'houston-this-is-it-soul-food', 'Humble',
  '9441 Farm to Market 1960 Bypass Rd W, Suite 700, Humble, TX 77338',
  'Humble', 'America/Chicago', 30.0060845, -95.2843218, 150, true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO deals (
  id, business_id, title, description, channel, category, restrictions,
  estimated_savings_cents, featured, image_url, published, cta_type,
  redemption_method, tracking_mode, usage_limit_count, usage_limit_period,
  usage_limit_scope, market_id
) VALUES (
  'houston-this-is-it-soul-food-10-off', 'houston-this-is-it-soul-food',
  '10% Off for Educators',
  'Show your digital TeachersVIP ID at Houston This Is It Soul Food in Humble to receive 10% off.',
  'in_person', 'Dining',
  'Available in person at the Humble location. Show your digital TeachersVIP ID.',
  0, false, '/houston-this-is-it-soul-food.webp', true, 'use_deal',
  'cashier_instruction', 'standard_geolocation', NULL, 'none', 'offer', 'houston'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO deal_locations (deal_id, business_location_id)
VALUES ('houston-this-is-it-soul-food-10-off', 'houston-this-is-it-soul-food:humble')
ON CONFLICT DO NOTHING;
