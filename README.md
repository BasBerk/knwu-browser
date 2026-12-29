# knwu-browser

Dutch cycling races on a map, and results per rider and club. The data comes from [mijn.knwu.nl](https://mijn.knwu.nl).

```
KNWU -> GitHub Actions -> storage account (raw, public) -> /api -> site (Azure Static Web Apps, Free)
```

## Setup
1. Put a contact address for removal requests in `site/assets/js/config.js`.
2. Run `infra/setup.sh` with `az` and `gh` signed in. It creates the Azure resources and the GitHub variables and secret.
3. Push `main`: `deploy.yml` publishes the site and API.
4. Run `gh workflow run import.yml` once. It fetches all results since `importFrom` in `config/settings.json` and takes a few hours. If it stops, start it again: it resumes.

After that, `daily.yml` runs every night. It refreshes all upcoming events, and results of the last 14 days.

## Maintenance
- **Remove a rider**: add the number from the rider page URL to `config/exclude.json`, push, and run `daily.yml`. The rider disappears from the site and the API. The private `raw` container still holds the source data.
- **API access expires after a year**: run `infra/setup.sh renew-sas`.
- **GitHub pauses scheduled workflows** in public repositories after 60 days without activity. The site turns its update time yellow after 3 days without new data.
- **Older results**: set `importFrom` to an earlier date and run the import again.
- **Validation blocks a large drop in results.** If the drop is intended, run the import with `force`.

## Development
Data goes to `.data/` when `STORAGE_ACCOUNT` is not set.

```
node scripts/scrape.mjs --mode import --limit-past 40
node scripts/build.mjs && node scripts/validate.mjs && node scripts/publish.mjs
npm run dev     # http://localhost:4280
npm test
```

`api/lib/shared.mjs` is a copy of `site/assets/js/shared.js`; copy it again after a change.
