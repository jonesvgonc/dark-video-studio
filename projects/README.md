# Research catalogs

These versioned JSON files contain curated starter evidence. The approved
catalogs are registered in [`catalog-index.json`](catalog-index.json). Research
checks every approved catalog using its topic aliases, plus the project's
explicit `catalog` file when it is not already in the registry. You normally do
not need to select a catalog manually. Add a catalog to the index only after
reviewing its sources and claims.

| File | Coverage |
| --- | --- |
| `research-catalog.json` | Voyager and the Golden Record, NASA |
| `heroes-comics.json` | Superman, Batman and Spider-Man, with publication facts distinguished from fictional identities |
| `football-clubs.json` | Palmeiras, Real Madrid, Corinthians and Flamengo |
| `modern-wars.json` | World Wars I and II, Korea, Vietnam and the Gulf War |
| `space-science.json` | Mars and the terrestrial planets |
| `brazil-wwii-catalog.json` | Brazil in World War II, restored from the local research checkpoint |
| `vietnam-war-catalog.json` | Vietnam War, recovered from the previously reviewed benchmark catalog and adapted for the existing Portuguese project |

For example, set `"catalog": "projects/heroes-comics.json"` in a brief
located at the repository root, or `"catalog": "heroes-comics.json"` in a
brief located in this directory. Use a topic such as `Batman`.

The starter catalogs are intentionally small. Expand them with reviewed
sources and topic-specific facts before producing long documentaries. Each
fact has source IDs and localized narration. Fictional continuity can vary
by edition, so identify the relevant version when adding story claims.
Historical claims and source disagreements need review before being marked
verified. A catalog does not grant rights to reproduce images or footage.

`node build-research-examples.mjs` regenerates the starter JSON files from
their source rows. It does not regenerate the restored Brazil or Vietnam
catalogs. The Vietnam catalog has Portuguese claim text and retains the
English research text. Its Spanish copy currently falls back to English.
Edit catalogs directly and review each source and claim before expanding them.
Keep personal media and production exports in `.studio`, `out` or
`projects/private` / `projects/local`, which are ignored by Git.

When no approved catalog has usable evidence, research uses the project's
configured `providers.search` provider, or `providers.researchSearchFallback`
(default `searxng` while `search` is `catalog`). External search findings are
saved as an unverified draft at `out/<project>/phase2/research-catalog-draft.json`.
Review its source URLs and each claim before approving selected fact IDs. An
approval records the reviewer and timestamp in the catalog index. Only then can
those claims support scripts.

Inspect routing before production with `npm run studio -- research catalog
match --topic "your idea" [--project project-id]`. A project-specific catalog
is searched alongside the registry; the index is the place to register shared,
approved topic catalogs.
