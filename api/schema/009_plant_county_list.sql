-- Rootfast migration 009 — precomputed county list per plant.
--
-- The plant detail answer lists every county a plant is recorded in. Built
-- from plant_county_distribution JOIN counties it read about two rows per
-- county (hundreds per plant). These two tables answer it in two rows.
-- Both are DATA derived from the base tables, refilled by
-- api/scripts/populate_summaries.sql.

-- One row per plant with distribution records. `counties` is a comma-separated
-- list of 6-character tokens, county FIPS + nativity initial (N = Native,
-- I = Introduced, B = Both), ordered by state code then county name.
-- Example: '30031N,30049I'.
CREATE TABLE plant_county_list (
  plant_id INTEGER PRIMARY KEY REFERENCES plants(id) ON DELETE CASCADE,
  counties TEXT    NOT NULL
);

-- A single row: every county as a JSON object
-- {"<county_fips>": ["<county_name>", "<state_code>"], ...}.
-- The Worker reads it once per isolate to put names on the tokens above.
CREATE TABLE county_name_index (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  body TEXT    NOT NULL
);

INSERT INTO schema_meta (key, value, updated_at) VALUES
  ('schema_version', '009', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;

INSERT INTO schema_meta (key, value, updated_at) VALUES
  ('migration_009', 'plant_county_list', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  ON CONFLICT(key) DO NOTHING;
