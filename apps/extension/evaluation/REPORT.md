# Phase 3 · Job page extraction evaluation

Collected on 2026-11-24. The development set has 6 job pages and the held-out set has 12, two per company. The sets are split by company, and no held-out page was used to choose DOM rules or tune score thresholds. Every sample is a public job page hosted by an applicant tracking system.

| Platform | Development companies | Held-out companies | Company correct | Title correct | JD passes | All three pass |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Greenhouse | Cloudflare | Discord, Figma | 4/4 | 4/4 | 4/4 | 4/4 |
| Lever | Palantir Technologies | Spotify, Zoox | 4/4 | 4/4 | 3/4 | 3/4 |
| Ashby | Linear | Notion, Ramp | 4/4 | 4/4 | 4/4 | 4/4 |
| Total | 3 companies | 6 companies | 12/12 | 12/12 | 11/12 | 11/12 |

## Method and the failed sample

Each compressed snapshot holds the original job URL, the platform, the company label, the title and reference description from the job's API, and the HTML used for browser replay. Page structure, the JSON-LD used for extraction and the necessary metadata are kept; executable page scripts, forms and external resources are removed. Words in the body text are replaced with placeholders that stay consistent within a sample, so the portfolio does not republish whole job postings. During a run the browser blocks the network and runs the production extraction function in the context of the original domain.

The company is checked against the recruiter's label and the title against the job API, after normalizing Unicode, case and runs of whitespace. The JD reference is the standalone description text from the job API; for Lever it joins the opening, the section lists and the additional description. Scoring counts the multiset of adjacent word pairs: matches divided by extracted pairs give precision, and matches divided by reference pairs give recall. A JD passes only when both reach 95%. This catches missing sections and navigation text that slipped in; it does not measure formatting.

On Zoox's first held-out page, the company and title were correct, but the JD reached only 58.5% precision and 77.2% recall: the text extracted from the page differs clearly from the standalone reference. The extension still offers the whole page, the selection and manual correction. This report keeps the failure. The two Ashby development samples had recall of 91.5% and 91.1%, also below the threshold.

11/12 is the rate at which all three fields pass on this batch of static snapshots. How often real users need no correction has to be computed from creation events. Custom company domains, dynamic loading, ATS redesigns and other languages can all change live results.

## Reproducing

Install the dependencies at the repository root, and use Chrome for Testing or point `CHROME_BINARY` at a compatible local Chrome executable. For example, in Windows PowerShell:

```powershell
$env:CHROME_BINARY = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm.cmd run evaluate -w @tracker/extension -- dev
npm.cmd run evaluate -w @tracker/extension -- test
```

Each run prints, per sample, the result for the three fields and the JD precision and recall. Once the browser has started, replay uses only local files.
