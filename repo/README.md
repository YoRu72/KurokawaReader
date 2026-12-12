# Kurokawa add-on repository

The add-ons of the Kurokawa apps, fetched by the apps themselves (Settings → Add-ons, or a word typed in the + sheet):

- `reader/` — KurokawaReader's: web folders of books (manifests of kind `folder`).
- `reader/fonts.json` — KurokawaReader's optional reading fonts: each font's files by their upstream address, size and SHA-256, fetched by the app when first chosen (no font file is kept here).
- `tools/fonts.json` — Kurokawa Tools' display faces from Harbor (one per interface role, e.g. `--font-anime`): each font's file at Harbor's pinned commit, its size and SHA-256, fetched by the app the first time its surface shows (no font file is kept here).
- `tools/` — Kurokawa Tools': torrent search extensions, anime (AniList), subtitle sources, debrid services, archives.

`index.json` lists the apps; each app's `index.json` lists its add-ons, parents with their children. Nothing here is installed until the reader asks for it.
