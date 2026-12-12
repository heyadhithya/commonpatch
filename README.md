# CommonPatch

A contribution desk for people who want to work on public-interest open source. Find maintained projects by cause, inspect an issue and its linked work, prepare a first contribution, or organize a small group session.

[Open CommonPatch](https://commonpatch.vercel.app/)

![CommonPatch — Open source for the public good](public/art/social-card.png)

## Try it

1. Browse the **Opportunity board** by cause, repository language, or maintainer label. Search matches issue titles, project names, repositories, and labels. Paste a GitHub issue URL or an `owner/repo#123` reference for an exact match in the index. A mix of causes is shown by default.
2. Open an issue. Check its original GitHub discussion, assignment status, contributing guide, and linked pull requests before doing substantial work. Reading the bounded timeline helps identify work already underway.
3. Use the preparation checklist and write a private note. Editing a plan saves the issue to your **Workbench**, where you can filter by Preparing, In progress, or Contributed. Copy a first-comment draft and decide what to post yourself.
4. Share a shortlist or build a **patch session**. A facilitator can download a calendar file and a Markdown handout. Only public issue references go into a collection link. Recipients can plan a session directly from it, including catalog issues that have left the index.

**For a club session:** [Open the three-issue practice shortlist](https://commonpatch.vercel.app/#collection=ckan%2Fckan%239660%2Copenstreetmap%2Fid%238362%2Celectricitymaps%2Felectricitymaps-contrib%232912). Compare the linked work and contribution guides for CKAN, iD and Electricity Maps, then build an agenda from the issues your group chooses.

## Run locally

Requires Node.js 22 or later. No accounts, API keys, package installation, or database setup are needed.

```sh
npm start
```

Open http://localhost:3000. For a different port use `npm start -- --port 8080`.

```sh
npm test
```

## How it works

The frontend uses native ES modules, semantic HTML, native dialogs, and CSS. Three Node.js serverless endpoints mediate anonymous, read-only GitHub access with deadlines, in-flight request deduplication, caching, and rate-limit handling. The opportunity board uses a curated registry. Discovery checks public repository metadata.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/board` | Retrieves and deduplicates open, unlocked, unassigned issues carrying a supported maintainer label. Returns project metadata, a check time, and explicit freshness/partial-result status. |
| `GET /api/issue?repo=owner/name&number=N` | Reads an allowlisted issue, including current state, description, and bounded timeline context when available. |
| `GET /api/discover?q=topic&policy=allowed` | Samples qualifying public repositories and returns open opportunities with repository evidence. |
| `GET /api/issue?repo=owner/name&number=N&scope=github` | Reads a public issue outside the catalog. Add `mode=status` to skip the timeline when watching for status changes. |
| `public/data/board.json` | Bundled issue summaries used at startup and when both upstream services are unavailable. |
| `public/data/projects.json` | Public project descriptions, official contribution guides, project languages, and explicit invitation labels. |

The public board uses a bounded search window. Counts describe the indexed results. GitHub is authoritative for current state. A project’s primary language does not establish which skills a particular issue requires. Maintainer labels do not establish effort or guarantee an issue is free to claim.

## Privacy

Bookmarks, notes, progress, and checklists stay in this browser profile. Clearing site storage removes them. A collection URL contains public issue references. The app does not send comments, publish notes, invite participants, or request access to a GitHub account. Calendar and Markdown files are created on the device.

## Community

Suggest a public-interest project using the repository’s **Suggest a project** issue form, or submit a change to the catalog. Read [how the board is curated](CURATION.md) and [the product and interaction brief](DESIGN.md).

CommonPatch is an independent community project by Adithya S. The MIT license applies to the CommonPatch code and original artwork. The bundled DM Sans and Instrument Serif fonts use the SIL Open Font License (see `public/fonts/`). Upstream project names, issue text, and materials remain with their respective owners.

## Daily desk and GitHub discovery

Open [The Daily Patch on Hit My Target](https://hitmytarget.app/commonpatch). Follow catalog projects and mark the feed reviewed to see later updates. The active tab checks the index and discovery about every five minutes. The watch list periodically checks saved issues individually for closure, reopening, locking and assignment, including issues that have left the search index. Preferences and notes stay on the origin where they were created.

GitHub discovery searches public repositories by topic or exact repository name. The sample requires 100 stars, recent pushes, a recognized license and a non-archived, non-fork repository. Results must have an invitation label and be open, unlocked and unassigned at the time of the search. The detail drawer reads GitHub again when opened. Repository signals help with selection and cannot guarantee project safety or maintainer responsiveness.

AI policy filters use a small collection of project-authored sources. Follow the linked policy for permitted uses, disclosure requirements and exceptions. Other repositories show an unverified policy. The active tab can query the public GitHub API directly if the shared server is rate-limited. A scheduled GitHub Action refreshes first-page discovery samples every six hours. During outages the app can serve the last published sample with its original timestamp.

## Board freshness

The visible board checks every five minutes. The API fetches all GitHub search pages for each catalog group, up to GitHub’s ten-page search ceiling. Missing pages, duplicate rows across pages and incomplete searches prevent a complete result. The separate board-feed workflow checks the catalog twice an hour and publishes only complete public summaries. During failures the API tries the latest published board, then the bundled edition. The UI displays its actual check time. Issue detail, assignment and discussion should still be confirmed on GitHub.
