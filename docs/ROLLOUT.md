# Rollout record and operations

**Status as of 2026-11-30: rolled out.** Everything on this page except the
first dataset snapshot is live.

| Step | Done | Result |
|---|---|---|
| Commit | 2026-11-26 | `251c1cc`, merged to `main` as PR #4 |
| Production D1 | 2026-11-26 | Migrations 006–008 applied, summaries populated, schema `008` |
| Worker | 2026-11-26 | Deployed with the cost guards; `/healthz` reports `usage` |
| Website | 2026-11-26 | Deployed from `main`; service binding to the API, rendered-page cache |
| Zone rules | 2026-11-26 | Two custom rules on rootfast.org (below) |
| First dataset snapshot | **no** | Needs a repository secret — see below |

Notes from the rollout that the code does not record:

- `wrangler d1 execute --remote --file` failed with "fetch failed" on every
  migration from the maintainer's machine. The same SQL sent statement by
  statement with `--command` worked. D1 answered `7429 overloaded` after the
  heaviest populate statements; waiting and retrying was enough.
- The populate read about 36 million rows and wrote about 2.8 million. That is
  far over the Workers Free daily limits (5,000,000 read, 100,000 written), so
  **a dataset refresh cannot run on the Free plan as built.** The account had
  the Paid plan's allowances at the time (billed $0, for reasons the
  dashboard does not explain).

## What the first days showed (2026-11-26 → 11-30)

- **Requests:** the site's Functions and the API together served about
  14,000–19,000 requests a day, against the Free limit of 100,000.
- **D1 rows read:** 4.7–5.8 million a day, and the daily budget tripped every
  day. Two causes, both fixed on 2026-11-30:
  - `family` filter: `p.family LIKE ?` cannot use the index on `family`, so
    every "browse by family" page scanned all 27,678 plants twice. About 80%
    of all rows read. The filter now also carries an index range.
  - The usage ledger ran about 0.6 million rows a day behind D1's own figure:
    isolates that served one or two small requests were discarded before
    reporting. They now report after 250 rows instead of 50,000.
- To repeat this check: `/healthz` → `usage`, the `usage_daily` table, and
  `npx wrangler d1 insights rootfast --sort-by reads --sort-type sum --timePeriod 3d`.
  Compare `usage_daily` with the D1 dashboard's own rows-read figure; they
  should be close.

## What the guards do not cover

They cap D1 rows read. They do not cap requests (100,000 a day on Free,
shared by the API and the site's Functions) or CPU (10 ms per request on
Free; an uncached page render takes 10–15 ms). Only a rule on the Cloudflare
zone stops a request before it counts.

When the budget trips (4,000,000 rows in a UTC day), cached answers and pages
keep working and everything else returns 503 / "temporarily unavailable"
until 00:00 UTC. That is the guard working, not an outage.

## Zone rules in place

Set in the Cloudflare dashboard (rootfast.org → Security → Security rules),
not in this repo. Both are on the free zone plan.

1. **Block SEO and AI-training crawlers** — Block, whole zone:
   `(http.user_agent contains "SemrushBot") or (http.user_agent contains "AhrefsBot") or (http.user_agent contains "MJ12bot") or (http.user_agent contains "DotBot") or (http.user_agent contains "PetalBot") or (http.user_agent contains "Bytespider") or (http.user_agent contains "Reflectionbot") or (http.user_agent contains "Amazonbot") or (http.user_agent contains "meta-externalagent") or (http.user_agent contains "GPTBot") or (http.user_agent contains "CCBot")`
2. **Challenge unverified clients on query-string URLs** — Managed Challenge,
   website hosts only, so scripts calling `api.rootfast.org` are untouched:
   `(http.host in {"rootfast.org" "www.rootfast.org"} and not cf.client.bot and http.request.uri.query ne "")`

Effects to know about: a person landing directly on a URL with a query string
sees a short verification screen once, and clients that cannot run JavaScript
(curl, link previews, uptime monitors) do not get those URLs from
rootfast.org.

Not configured: the one free rate-limiting rule (request counts have not
needed it). Do **not** enable Bot Fight Mode: it applies to the whole zone,
cannot be scoped, and would challenge scripts using the public API. The API's
`workers.dev` address is still on and is not covered by zone rules; the row
budget covers it.

## Cloudflare spending limits (account-wide)

Set by the account owner on 2026-11-30 in the Cloudflare dashboard (Billing →
Spend limits, a beta feature), not in this repo. Read back from the dashboard
the same day:

| Product | Block usage | Spending limit | Email alert | Alerts go to |
|---|---|---|---|---|
| Workers | Enabled | $100.00 per billing cycle | $25.00 | the account's billing email |
| Durable Objects | Enabled | $100.00 per billing cycle | $25.00 | the account's billing email |

What this does and does not do (Cloudflare docs, "Spending limits and
alerts", as of 2026-11):

- The Workers limit covers request and CPU charges for **every Worker on the
  account**, after the plan's included usage. This is the part the code
  cannot cap. Pages Functions are Workers.
- When the limit is reached Cloudflare rejects new Worker invocations
  (visitors get error `1103`) until the next billing cycle or until the limit
  is raised or turned off. That stops every Worker on the account, not only
  rootfast.
- **D1 is not covered** — limits exist for Workers and Durable Objects only.
  D1 is bounded by the API's own daily row budget.
- The limit excludes any plan subscription fee, and recorded spend can pass
  it slightly, because usage reporting and blocking take time.
- The limit is a ceiling on spend, not a guarantee of $0: charges up to the
  limit are possible. Lower it in the dashboard for a tighter ceiling.

State of the page when read: both rows showed "Spend not available yet" and
the History panel showed "No activity yet", so the dashboard had not yet
recorded the policy change. Check History later to confirm it lists them.
The account's Subscriptions page listed no Workers Paid subscription on that
date.

## Still to do: publish the first dataset snapshot

The 503 message, `robots.txt` and the docs all point people to the Releases
page, which is empty until this runs. The release workflow has never run: the
`CLOUDFLARE_API_TOKEN` repo secret does not exist (`gh secret list` is
empty). Create a token with D1 read, then:

```bash
gh secret set CLOUDFLARE_API_TOKEN          # paste token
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
- **Zone rules:** disable them in the dashboard (rootfast.org → Security →
  Security rules); they take effect at once.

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
