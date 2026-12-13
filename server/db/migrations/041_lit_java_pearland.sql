-- Pearland is part of the Houston Discover market. The offer is redeemed at the Pearland shop.
INSERT INTO businesses (
  id, name, category, description, image_url, website_url, distance, address,
  latitude, longitude, hours_timezone, published, market_id
) VALUES (
  'lit-java-coffee-and-books', 'LIT Java Coffee & Books', 'Coffee',
  'Independent bookstore and café in Pearland with coffee, light bites, and book clubs.',
  '/lit-java-coffee-and-books.webp', 'https://www.litjava.net/', 'Pearland, TX',
  '5018 W Broadway St, Pearland, TX 77581', 29.558766, -95.298540, 'America/Chicago',
  true, 'houston'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO business_locations (
  id, business_id, location_name, address, city, timezone, latitude,
  longitude, geofence_radius_m, active
) VALUES (
  'lit-java-coffee-and-books:pearland', 'lit-java-coffee-and-books', 'Pearland',
  '5018 W Broadway St, Pearland, TX 77581', 'Pearland', 'America/Chicago',
  29.558766, -95.298540, 150, true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO deals (
  id, business_id, title, description, channel, category, restrictions,
  estimated_savings_cents, featured, image_url, published, cta_type,
  redemption_method, tracking_mode, usage_limit_count, usage_limit_period,
  usage_limit_scope, market_id
) VALUES (
  'lit-java-pearland-15-off', 'lit-java-coffee-and-books', '15% Off for Educators',
  'Show your digital TeachersVIP card at LIT Java Coffee & Books in Pearland to receive 15% off.',
  'in_person', 'Coffee',
  'Available in person at the Pearland location. Show your digital TeachersVIP card.',
  0, false, '/lit-java-coffee-and-books.webp', true, 'use_deal',
  'cashier_instruction', 'standard_geolocation', NULL, 'none', 'offer', 'houston'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO deal_locations (deal_id, business_location_id)
VALUES ('lit-java-pearland-15-off', 'lit-java-coffee-and-books:pearland')
ON CONFLICT DO NOTHING;
