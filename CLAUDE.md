# rootfast — notes for Claude Code

## Open item

The first dataset release has not been published (the `CLOUDFLARE_API_TOKEN`
repository secret does not exist yet); see `docs/ROLLOUT.md`. That file also
records how the 2026-11 rollout went and which Cloudflare zone rules exist.

## Cost

The project must run inside Cloudflare's free limits. Before deploying any new
or changed query, check its `rows_read` (see "Cost guards" in `api/README.md`).

## Project shape

- `api/` Cloudflare Worker + D1 (`src/index.ts` routes, `src/openapi.ts` hand-kept spec, `schema/` migrations, `scripts/build.py` merge).
- `web/` Astro SSR on Cloudflare Pages. Home/about/docs are prerendered and read `/healthz` via `src/lib/stats.ts` — never hand-type dataset numbers into pages.
- `sources/*/etl/` one folder per upstream (USDA PLANTS, PHZM hardiness, SSURGO soil, Census ZCTA).
- Tests: `cd api && npm test` (Vitest), `python -m pytest tests/` (ETL; needs a venv with pytest — system python3 lacks it).

## Conventions

- Dataset versions are date-based (`YYYY.MM`) and match `data-v*` release tags; `/healthz` is the source of truth.
- `/v1` only gains fields. Breaking changes → `/v2`. Log API/schema/data changes in `CHANGELOG.md`.
- County `nativity` is USDA's own per-county flag; never derive it from regional `native_status`.
- When adding a migration, add it to `api/scripts/build.py` TABLE_ORDER and document the D1 apply step in `api/README.md`.
