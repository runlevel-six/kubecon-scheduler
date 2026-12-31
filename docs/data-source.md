# Data source

The default event is KubeCon + CloudNativeCon Europe 2027. The numbers below for North America 2026 were
checked on Nov 10, 2026.

## Events

| | Europe 2027 (default) | North America 2026 |
| --- | --- | --- |
| Event file | `events/kccnceu2027.json` | `events/kccncna2026.json` |
| Feed | `https://sessionize.com/api/v2/themdqlg/view/All` | `https://sessionize.com/api/v2/svi82w6c/view/All` |
| Time zone | Europe/Madrid (`+01:00` on the event days) | America/Denver (`-07:00`) |
| Project group title | "CNCF Project" | "CNCF Projects" |
| Tags group title | "Subtopic" | "SubTopic" |
| "Solutions Showcase Programming", "Is Sponsored Keynote" | Not in the feed | Present |
| Speaker company override question | "Speaker Company Override" | "Company Override" |
| "Documentation" link question | Present, shown as Docs | Not in the feed |
| Room names start with | A floor or area: `Level 0 \| Hall 8.0 \| A1` | A building: `Salt Palace \| Level 1 \| Hall DE` |
| Label of the `venue` filter | "Area" (`venueLabel`) | "Venue" |

The facet keys (`cncf-projects`, `subtopic`, `venue`, ...) are the same for both, so the app's URLs are too.
The parser accepts either company override question. A configured group that is missing from the feed is
skipped with a warning naming it. The 2027 feed lists one project twice, as "metal3-io" and "Metal3.io";
both give the slug `metal3-io`, so they become one filter value that matches sessions tagged with either.

## Chosen path: the public Sessionize API (no scraping needed)

The LF schedule page is a WordPress block (`sessionize-blocks/sessionize-schedule`) that carries its config in a `data-sched-config` attribute. This is the 2026 one:

```json
{
  "sessionizeAllDataUrl": "https://sessionize.com/api/v2/svi82w6c/view/All",
  "sessionizeApiCode": "svi82w6c",
  "sessionizePublicSlug": "kubecon-cloudnativecon-north-america-2026",
  "primaryColorOverrides": { "Security": "#26d0d9", "...": "..." },
  "hiddenFilterCategories": ["Session Format", "PLT Project", "Lightning Talk Topic", "Subtopic", "CNCF Projects", "Is Sponsored Keynote"]
}
```

- **Endpoint (2026):** `GET https://sessionize.com/api/v2/svi82w6c/view/All`. It is the public, documented, unauthenticated API: about 2 MB of JSON with `sessions`, `speakers`, `questions`, `categories` and `rooms`. Responses carry `Access-Control-Allow-Origin: *` and `Cache-Control: public, max-age=162`.
- **Session count (2026):** 601 sessions, all `status: "Accepted"`. The LF HTML holds the same 601 `data-session-id` blocks.
- **Stable IDs: yes.** Every session has a numeric Sessionize `id` (for example `1367757`), the same one the LF page uses in `?id=`. The title+day hash in `scraper/src/ids.ts` is only a fallback.
- **Times:** `startsAt` and `endsAt` are venue wall time with no offset (`2026-11-10T09:33:00`). The scraper adds the offset of the event's `timeZone`.
- **Speakers:** structured records with `Company`, `Speaker Title` and `Company Override` (2027: `Speaker Company Override`) question answers, so the ambiguous HTML speaker line never needs parsing. One session-level answer, `Speaker Name Display`, overrides the card's speaker text (used on 2 sessions).
- **Category colours:** not in the API. They come from the LF page's `primaryColorOverrides`, copied into `colors` in the event file. The 2027 file keeps the 2026 colours and adds its new categories.
- **Fixtures:** `scraper/fixtures/sessionize-all-2026-11-10.json.gz` is the full 2026 feed (use it with `EVENT_CONFIG=events/kccncna2026.json`). `scraper/fixtures/sessionize-2027-small.json` is a small hand-written one in the 2027 feed's shape.

## Finding a future event's API code and colours

1. Open the event's schedule page (`https://events.linuxfoundation.org/<event>/program/schedule/`), view the page source and search for `data-sched-config`. The value is HTML-escaped JSON (`&quot;` for `"`). In the browser console:

   ```js
   JSON.parse(document.querySelector("[data-sched-config]").dataset.schedConfig)
   ```

2. `sessionizeApiCode` goes into the event file as is, and `primaryColorOverrides` into `colors`. Its keys are item names of the "All Sessions" group and must match the feed exactly, emoji included.
3. Open `https://sessionize.com/api/v2/<code>/view/All` and compare `categories[].title` with `facetGroups`, `questions[].question` with the names in `scraper/src/parse.ts`, and the start of `rooms[].name` with `venueLabel`.
4. Run `EVENT_CONFIG=events/your-event.json npm run scrape` and look for "facet group ... is not in the feed" warnings.

## Facets and URL slugs

Titles and item counts are from the 2026 feed; the table above lists what differs in 2027.

The LF page builds its filters on the client from the API's category groups, and it builds two more groups itself (Date and Location). It writes them to the URL as `slug(groupTitle)=slug(item)|slug(item)`, where `slug` lowercases the text, turns `+` into `plus` and `&` into `and`, and replaces every other run of non-alphanumerics with `-`. `shared/slug.ts` is a copy of that function.

| URL key | Source | Notes |
| --- | --- | --- |
| `all-sessions` | Category group "All Sessions" (30 items) | Coloured chips |
| `audience-level` | "Audience Level" | Beginner, Advanced, Any Level |
| `cncf-projects` | "CNCF Projects" (104 items) | Hidden on the LF page; shown here as Project |
| `subtopic` | "SubTopic" (21 items) | Hidden on LF; shown as Tags (BoF, Network Nook, Cloud Native University, ...) |
| `end-user-programming` | "End User Programming" | End User Talk |
| `solutions-showcase-programming` | "Solutions Showcase Programming" | Learning Lounge |
| `sponsored` | "Is Sponsored Keynote", plus any session whose abstract had the sponsor data-sharing disclosure | The disclosure is stripped from the abstract |
| `date` | Derived: `wed-nov-11` | Matches the LF Date filter |
| `venue` | Derived: first part of the room name | Label from `venueLabel`; Area in 2027 |
| `location` | Derived: the full room path | The LF Location slugs are unverified (its options were collapsed) |
| `slides` | `uploaded` when a Presentation Slides answer exists | Same as LF `slides=uploaded` |

The LF page uses `search` for free text and `id` for the open session, and this app uses the same names, so a URL works on both sites. This replaces the `q` and `s` placeholders in DESIGN.md.

## Fallbacks

- The HTML scrape (path 2) is not built. The API is the same data the LF page renders, so if the API breaks, the page breaks with it.
- The server never replaces `schedule.json` with one holding fewer than 80% of the previous run's sessions, and it keeps `schedule.last-good.json` (path 3).
