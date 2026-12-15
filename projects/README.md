# Research catalogs

These versioned JSON files contain curated starter evidence. Select a catalog
with the `catalog` field in a project brief. The default remains
`research-catalog.json` for Voyager. Topic aliases select the corresponding
subject within each catalog.

| File | Coverage |
| --- | --- |
| `research-catalog.json` | Voyager and the Golden Record, NASA |
| `heroes-comics.json` | Superman, Batman and Spider-Man, with publication facts distinguished from fictional identities |
| `football-clubs.json` | Palmeiras, Real Madrid, Corinthians and Flamengo |
| `modern-wars.json` | World Wars I and II, Korea, Vietnam and the Gulf War |
| `space-science.json` | Mars and the terrestrial planets |
| `brazil-wwii-catalog.json` | Brazil in World War II, restored from the local research checkpoint |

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
their source rows. It does not regenerate the restored Brazil catalog.
Edit the generator for changes to generated examples, then review the diff.
Keep personal media and production exports in `.studio`, `out` or
`projects/private` / `projects/local`, which are ignored by Git.
