# Operations notes

Migrations 006–008, the cost guards and the service binding are live (schema
`008`, API `1.2.0`). What the guards do is described under "Cost guards" in
`api/README.md`. Traffic rules for crawlers are managed in the Cloudflare
dashboard, not in this repo.

## Publish the first dataset snapshot (not done yet)

The 503 message, `robots.txt` and the docs all point people to the Releases
page, which is empty until this runs. The release workflow has never run: the
`CLOUDFLARE_API_TOKEN` repo secret does not exist (`gh secret list` is
empty). Create a token with D1 Edit (the export locks the database while it runs,
so a read token is refused), then:

```bash
gh secret set CLOUDFLARE_API_TOKEN          # paste token
gh secret set CLOUDFLARE_ACCOUNT_ID         # npx wrangler whoami prints it
git tag data-v2026.05 && git push origin data-v2026.05
gh run watch                                # publishes rootfast.sqlite.gz + parquet + manifest
```

The export reads the whole database once and is not counted by the API's
budget; run it early in the UTC day.

## Rollback

No schema down-migration is needed: the previous Worker runs correctly on the
new schema.

- **Worker:** `cd api && npx wrangler rollback` returns to the previous
  version. To keep the new code but switch the budget off, set
  `DAILY_ROWS_BUDGET = "0"` in `api/wrangler.toml` and redeploy.
- **Website:** Pages dashboard → rootfast-web → Deployments → roll back to
  the previous production deployment. The page cache is keyed by build, so
  old and new pages never mix.
- **Wrong answers cached** (for example the Worker was deployed before the
  populate finished): bump `CACHE_EPOCH` in `api/src/index.ts`, redeploy, and
  run `DELETE FROM response_cache` on D1.
- **Zone rules:** managed in the Cloudflare dashboard; disabling one takes
  effect at once.

## After any later data reload

Re-run `populate_summaries.sql`, then bump `DATASET_VERSION` in
`api/wrangler.toml` and redeploy (see "Applying migrations" in
`api/README.md`).

## Deferred (your call, not blockers)

- Client wrappers (PyPI / npm), API directory + Zenodo/HF listings, forum posts.
- Public uptime page.
- Review the refresh-cadence promise on the about page ("at least twice a year").

---

### Regenerating `api/processed/rootfast_zip_counties.sql`

```bash
python3 - <<'PY'
import sqlite3, sys
sys.path.insert(0, "api/scripts"); import build as b
db = sqlite3.connect(":memory:"); db.isolation_level = None
db.execute("PRAGMA foreign_keys = OFF")
for m in sorted(b.SCHEMA_DIR.glob("*.sql")): db.executescript(m.read_text())
db.execute("ATTACH 'api/processed/rootfast.db' AS ref"); db.execute("INSERT INTO counties SELECT * FROM ref.counties"); db.execute("DETACH ref")
db.execute("ATTACH 'sources/census-zcta/etl/processed/zcta.db' AS src"); db.execute("INSERT OR IGNORE INTO zip_counties SELECT * FROM src.zip_counties"); db.execute("DETACH src")
b.reconcile_zip_counties(db)
rows = db.execute("SELECT zip_code, county_fips, land_share FROM zip_counties ORDER BY 1, 3 DESC").fetchall()
with open("api/processed/rootfast_zip_counties.sql", "w") as f:
    f.write("-- zip_counties data for D1 (migration 007). INSERT OR IGNORE so re-runs are safe.\n")
    for i in range(0, len(rows), 500):
        f.write("INSERT OR IGNORE INTO zip_counties (zip_code, county_fips, land_share) VALUES " + ",".join(f"('{z}','{c}',{s})" for z, c, s in rows[i:i+500]) + ";\n")
print(len(rows), "rows")
PY
```
