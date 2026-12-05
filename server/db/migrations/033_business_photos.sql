CREATE TABLE business_photos (
  business_id text PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  image_data bytea NOT NULL CHECK (octet_length(image_data) BETWEEN 4 AND 1048576)
);
