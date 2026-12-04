# Tradewater credit tracker

A static website that shows who retires carbon credits, built from public registry data. Open `site/index.html` (no server or install needed).

## What it does

There is no sign-in. Six tabs, with Outreach as the home page.

| Tab | What you can do |
|---|---|
| **Outreach** | A ranked list of who to contact: **Lapsed clients** (bought Tradewater credits before, none in the last 6, 12, 18 or 24 months), **New customers** (first Tradewater retirement in the last 3 months) **Active clients**, and **Intermediaries** (marketplaces and traders that resell or retire Tradewater credits for their own customers, with the end buyers the registry names). Each row has a status (Not contacted, Contacted, In conversation, Won, Not interested) and a note, saved in your browser. Filter by name or status. A short market news box sits underneath. |
| **Companies** | Look up any company or competing developer, or list every Tradewater customer for this month, quarter, year or all time, with the intermediaries involved. A company page shows every retirement and the shared outreach status and note. |
| **Watchlist** | Saved in your browser. Add companies with the ☆ next to any name or by pasting a list. See all their retirements and a "new" flag for retirements that were not there at your last visit. |
| **Market** | Carbon credit market headlines, filtered by topic, by the last 7 or 30 days, or by headlines that name a company on the watchlist. |
| **AI** | Ask a question in plain words. The page picks the matching data (customers, lapsed clients, the outreach you have logged, any company or developer you name, headlines for market questions), sends it to Claude through a server function, and shows the answer with what it was based on. |
| **Data** | The source and its link, each registry and its link, and how old each is. |

Every table has a **Download CSV** button (the outreach list includes status and notes).

## Market news

`scripts/refresh-news.mjs` runs in the daily GitHub job and writes `site/news.js` from Google News RSS searches (topics and search terms are at the top of the script). It keeps only the headline, publisher, date and link. Google states its RSS feeds are for personal, non-commercial feed-reader use, so check that this fits how Tradewater will use the tool before sharing it widely. Watchlist matching is a whole-word name match, so a short or common name can match the wrong company. If the news step fails, the job still finishes and the old headlines stay.

## AI setup (Netlify)

The AI tab calls `netlify/functions/ask.mjs`, which keeps the Anthropic API key off the web page. In Netlify, open Site configuration > Environment variables and add:

- `ANTHROPIC_API_KEY`: a key from console.anthropic.com. You create it and paste it in Netlify yourself. Never put it in the repo.
- `AI_DAILY_LIMIT` (optional): questions allowed per day across everyone, default 100. The function stops at the limit and fails closed if it cannot count.

There is no sign-in, so anyone with the link can ask questions and spend your API money up to the daily limit. Keep the limit low and the link private. Then redeploy. The model is Claude Sonnet 5.5 (`MODEL` in the function). Every question costs API money, so keep the code private and the limit low. Netlify may cut off a function that runs longer than about 10 seconds on some plans, and the page says so if an answer fails that way. The site cannot sign in when opened as a file on your computer, because the functions only exist on Netlify.

## Limits to know

- **Data age.** CarbonPlan publishes when it chooses. The snapshot on the Data page is the freshness that counts. "This month" is empty when the snapshot is older than the month.
- **Notifications.** The site does not email anyone. The watchlist flags new retirements and shows a count on its nav link, only while the site is open.
- **Lapsed means quiet in this data.** Lapsed and active are counted back from the newest Tradewater retirement in the data (shown on the Outreach page), not from today. The 59% of credits with no company named are not in any list, so a company that buys through an unnamed account can look lapsed when it is not.
- **Unnamed credits.** About 59% of Tradewater credits retired have no company named in the registry, and about 14% were retired from Tradewater's own account. Those are not listed per company.
- **Intermediaries.** A registry record usually names either the intermediary or the end customer, rarely both, so few customers show an intermediary. The intermediary list is my judgment (see below).
- **Project types.** Only Ozone Depleting Substances, HFC Reclamation and Oil + Gas Well projects are covered, so a company's history here is its history on those types.
- **Developer names.** The registry gives a developer name for only some projects. Where it is blank, the project name is used with a trailing year or version removed, so one company can appear under more than one name.
- **Retirement is not sale.** A retirement is a credit used by a buyer, not a sale by Tradewater.

## Where your entries are stored

The watchlist and each company's outreach status and note are saved in this browser only (localStorage). They are not sent anywhere and not in this repository. A different browser or computer starts empty, and clearing browser data erases them. Sharing them across a team would need a server and sign-in, which an earlier version had (see the git history, commit "Turn the site into an outreach tool").

## Data

Source: CarbonPlan OffsetsDB (https://carbonplan.org/research/offsets-db, terms at https://carbonplan.org/terms). It collects records from Verra, American Carbon Registry and Climate Action Reserve (the registries that hold Tradewater-type projects). Registries may have their own terms on this data.

- Tradewater projects are those with "Tradewater" in the project name or proponent, plus the IDs in `scripts/extra-tradewater-projects.json`.
- A retirement's company is the beneficiary if one is recorded, otherwise the registry account holder. Names are cleaned so "Aledade, Inc" and "Aledade, Inc." count as one.
- `scripts/intermediaries.json` lists name fragments flagged as likely marketplaces or traders. It was checked against company websites on 2026-11-12, with some entries unconfirmed. Treat it as a starting point. Edit it and rebuild.

### Rebuild by hand

1. Download and unzip `offsets-db.csv.zip` from CarbonPlan into its own empty folder.
2. Run `node scripts/build-data.mjs <that folder>`. This rewrites `site/data.js`.

### Daily refresh

`.github/workflows/refresh-data.yml` runs every day and can be started by hand from the Actions tab. It runs `node scripts/refresh-data.mjs`, which checks CarbonPlan and Berkeley for changes, rebuilds `site/data.js` only when something changed, checks the result, and keeps the old files if the checks fail (the job then shows as failed). It also rebuilds `site/portfolio.js` from the Berkeley Voluntary Registry Offsets Database. No page uses that file now, but the job still downloads Berkeley and needs the file to exist.

Run it yourself with `node scripts/refresh-data.mjs` (add `--dry-run` to only look, or `--force` to rebuild anyway). `scripts/source-state.json` records which versions were last used.

## Tests

`node --test tests/outreach.test.mjs` checks the lapsed, active and new logic.

## Share it as a link

The site is plain files in `site`, with no build step, so any static host works (Cloudflare Pages or Netlify, connected to this GitHub repo, output directory `site`). Every push to `main` redeploys. Anyone with the link can open it. The pages ask search engines not to index them, which does not make the link private.

## About

Built by Jasper Shue as a sales tool for Tradewater's carbon credit work, using public registry data.
