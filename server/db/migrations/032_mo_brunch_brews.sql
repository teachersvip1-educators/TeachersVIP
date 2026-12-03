-- The restaurant's official map supplies the Southmore address and coordinates.
DO $$
DECLARE
  partner_id text;
  venue_location_id text;
  venue_address constant text := '1201 Southmore Boulevard, Houston, TX 77004';
  venue_latitude constant double precision := 29.7275659;
  venue_longitude constant double precision := -95.385387;
BEGIN
  SELECT business.id INTO partner_id
  FROM businesses business
  WHERE business.id = 'mo-brunch-brews'
     OR regexp_replace(lower(business.name), '[^a-z0-9]', '', 'g')
        IN ('mobrunchbrews', 'mobrunchandbrews')
  ORDER BY (business.id = 'mo-brunch-brews') DESC, business.id
  LIMIT 1;

  IF partner_id IS NULL THEN
    partner_id := 'mo-brunch-brews';
    INSERT INTO businesses (
      id, name, category, description, image_url, website_url, distance, address,
      latitude, longitude, opening_hours, hours_timezone, published
    )
    VALUES (
      partner_id, 'Mo’ Brunch + Brews', 'Dining',
      'Plant-based brunch, specialty coffee, and vinyl records in Houston’s Museum District.',
      '/MoBrunchBrews.webp', 'https://mobrunchandbrews.com/', 'Houston Museum District',
      venue_address, venue_latitude, venue_longitude,
      '{
        "tue":[{"open":"08:00","close":"15:00"}],
        "wed":[{"open":"08:00","close":"15:00"}],
        "thu":[{"open":"08:00","close":"15:00"}],
        "fri":[{"open":"08:00","close":"22:00"}],
        "sat":[{"open":"08:00","close":"18:00"}],
        "sun":[{"open":"08:00","close":"18:00"}]
      }'::jsonb,
      'America/Chicago', true
    );
  END IF;

  SELECT location.id INTO venue_location_id
  FROM business_locations location
  WHERE location.business_id = partner_id AND location.active
    AND abs(location.latitude - venue_latitude) < 0.0005
    AND abs(location.longitude - venue_longitude) < 0.0005
  ORDER BY location.id
  LIMIT 1;

  IF venue_location_id IS NULL THEN
    venue_location_id := partner_id || ':southmore';
    INSERT INTO business_locations (
      id, business_id, location_name, address, city, timezone, latitude, longitude,
      geofence_radius_m, active
    )
    VALUES (
      venue_location_id, partner_id, 'Museum District', venue_address, 'Houston',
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
    'mo-brunch-brews-10-off', partner_id, '10% Off Every Visit',
    'Show your TeachersVIP digital card to receive 10% off every visit. Plus, complete their educator loyalty card to earn a free coffee or entrée.',
    'in_person', 'Dining', 'Available in person to verified educators.',
    0, true, '/MoBrunchBrews.webp', true, 'use_deal',
    'cashier_instruction', 'standard_geolocation', NULL, 'none', 'offer', 'houston'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO deal_locations (deal_id, business_location_id)
  SELECT deal.id, venue_location_id FROM deals deal
  WHERE deal.id = 'mo-brunch-brews-10-off' AND deal.business_id = partner_id
  ON CONFLICT DO NOTHING;

  UPDATE businesses SET published = true
  WHERE id = partner_id
    AND EXISTS (
      SELECT 1 FROM deals
      WHERE id = 'mo-brunch-brews-10-off' AND business_id = partner_id AND published
    );
END;
$$;
