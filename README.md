# wielerkaart.nl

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

## Sharing
Rider, club and statistics pages have a share button. `site/assets/js/share.js` draws the image in the browser (1080x1920 story, 1080x1350 post) and passes it to the phone's share menu; no social network code is loaded. The images carry `siteName` from `site/assets/js/config.js`.

## Maintenance
- **Visitor statistics**: the Cloudflare Web Analytics snippet is set in the Azure portal (Static Web App, Configuration), not in this repository. The Content Security Policy in `site/staticwebapp.config.json` allows it.
- **Page views per club and rider**: `daily.yml` reads them from Cloudflare and keeps one file per day in the private `raw` container (`views/`). Club figures are published, rider figures are not. This needs the secret `CLOUDFLARE_API_TOKEN` (Account, Account Analytics, Read) and the variable `CLOUDFLARE_ACCOUNT_ID`; without them the step is skipped. Cloudflare keeps full data for 7 days only, so fix a failing step within a week.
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
