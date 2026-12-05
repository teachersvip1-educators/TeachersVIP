-- Harper's Preserve address from PINCHO's location directory. The property's
-- published site plan provides the coordinates for in-person activation.
DO $$
DECLARE
  partner_id text;
  location_id text;
  venue_address constant text := '9662 TX-242, Suite 1100, Conroe, TX 77385';
  venue_latitude constant double precision := 30.2079;
  venue_longitude constant double precision := -95.4296;
BEGIN
  SELECT b.id INTO partner_id
  FROM businesses b
  WHERE b.id = 'pincho-conroe'
     OR (b.name ILIKE 'pincho%' AND b.address ILIKE '9662%77385%')
  ORDER BY (b.id = 'pincho-conroe') DESC, b.id
  LIMIT 1;

  IF partner_id IS NULL THEN
    partner_id := 'pincho-conroe';
    INSERT INTO businesses (
      id, name, category, description, image_url, website_url, distance,
      address, latitude, longitude, hours_timezone, published
    )
    VALUES (
      partner_id, 'PINCHO', 'Dining',
      'Burgers, kebabs, and bowls at the Harper’s Preserve location in Conroe.',
      '/PinchoConroe.jpeg', 'https://pincho.com/online-ordering/',
      'Conroe – Harper’s Preserve', venue_address, venue_latitude, venue_longitude,
      'America/Chicago', false
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  SELECT l.id INTO location_id
  FROM business_locations l
  WHERE l.business_id = partner_id AND l.active
    AND l.address ILIKE '9662%77385%'
    AND abs(l.latitude - venue_latitude) < 0.0005
    AND abs(l.longitude - venue_longitude) < 0.0005
  ORDER BY l.id
  LIMIT 1;

  IF location_id IS NULL THEN
    location_id := partner_id || ':harpers-preserve';
    INSERT INTO business_locations (
      id, business_id, location_name, address, city, timezone, latitude,
      longitude, geofence_radius_m, active
    )
    VALUES (
      location_id, partner_id, 'Harper’s Preserve', venue_address, 'Conroe',
      'America/Chicago', venue_latitude, venue_longitude, 150, true
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO deals (
    id, business_id, title, description, channel, category, restrictions,
    estimated_savings_cents, featured, image_url, published, cta_type,
    redemption_method, tracking_mode, usage_limit_count, usage_limit_period,
    usage_limit_scope, market_id
  )
  VALUES (
    'pincho-conroe-25-off', partner_id, '25% Off Every Day for Educators',
    'Show a valid teacher ID at PINCHO in Harper’s Preserve to receive 25% off every day.',
    'in_person', 'Dining', 'In-store only at the Conroe – Harper’s Preserve location. Show a valid teacher ID.',
    0, true, '/PinchoConroe.jpeg', true, 'use_deal',
    'cashier_instruction', 'standard_geolocation', NULL, 'none', 'offer', 'houston'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO deal_locations (deal_id, business_location_id)
  SELECT d.id, location_id FROM deals d
  WHERE d.id = 'pincho-conroe-25-off' AND d.business_id = partner_id
  ON CONFLICT DO NOTHING;

  UPDATE businesses SET published = true
  WHERE id = partner_id AND EXISTS (
    SELECT 1 FROM deals
    WHERE id = 'pincho-conroe-25-off' AND business_id = partner_id AND published
  );
END;
$$;
