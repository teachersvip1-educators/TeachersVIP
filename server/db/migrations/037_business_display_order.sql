ALTER TABLE businesses
  ADD COLUMN display_order integer CHECK (display_order > 0);
