# The manga engine: what it is made from

Our own work is under the application's licence (`apps/tools/LICENSE`). The rest:

## Mihon

`source-api/` holds the source classes and network helpers that extensions are built against. They come from **Mihon**
(https://github.com/mihonapp/mihon, commit e432937), Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project,
under the Apache License 2.0 ([LICENSES/Apache-2.0-mihon.txt](LICENSES/Apache-2.0-mihon.txt)). Every such file says so in
its first line, and what was changed in it. In those folders these are our own: `NetworkHelper`, `AppInfo`,
`CloudflareInterceptor` (it only recognises a site's check; it opens and solves nothing) and everything under
`app/kurokawa/manga`. The published index' field numbers in `IndexReader.kt` follow the project's schema (Apache-2.0).
`TtlDiskCache.kt` in
`engine-core/` (the pages read online, for a day) is after its cache of chapters.

`android-shim/` and `androidx-shim/` are written for this app: only the names and shapes are those of Android's public
interfaces.

## Libraries, fetched when the engine is built

| Library | Licence |
|---|---|
| Kotlin, kotlinx.coroutines, kotlinx.serialization | Apache-2.0 |
| OkHttp, Okio, zstd-kmp (with Zstandard, BSD-3-Clause) | Apache-2.0 |
| Brotli decoder (org.brotli:dec) | MIT |
| jsoup | MIT |
| RxJava 1 | Apache-2.0 |
| Injekt | MIT |
| xmlutil | Apache-2.0 |
| apksig | Apache-2.0 |
| quickjs-java: compiled against, not part of what is shipped | Apache-2.0 |
| quickjs-kt (with QuickJS, MIT, and c-vector, MIT) | Apache-2.0 |
| On a computer: TwelveMonkeys ImageIO, for JPEG and WebP | BSD-3-Clause |
| On a computer: a part of OpenJDK 21 as Eclipse Temurin builds it, made by `jlink`; its texts are in the pack's `runtime/legal` | GPL-2.0 with the Classpath Exception |

On a phone OkHttp's own reader of the public suffix list is replaced by a small one of ours
(`engine-android/src/main/java/okhttp3/internal/publicsuffix`): the list comes with the engine, not with the application.
D8 (part of R8, BSD-3-Clause) turns the classes into Android's kind when the pack is built, and is not in it.

Their texts are in [LICENSES](LICENSES), and go with the engine in its pack (`licences/`).

No extension is part of this repository or of the application: the reader's own machine fetches them from their
repositories, and runs one only after its signature held against the key pinned in `manga-repos.json`.
