-- Keep the RSVP already promoted on the homepage in the featured selection.
UPDATE deals SET featured = true
WHERE id = 'batters-brunch-grand-opening' AND cta_type = 'rsvp' AND published;
