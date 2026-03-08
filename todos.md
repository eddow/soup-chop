# Future

## Sources

Candidate source kinds ranked roughly by expected value vs. adaptation cost.

| Source kind | Status | Adaptation cost | Gain / coverage uplift | Notes |
| :---------- | :----- | :-------------- | :--------------------- | :---- |
| **Static website** (`website_doc`) | ✅ Done | — | High — covers packages whose entire docs live outside the tarball (dockview, etc.) | Same-origin BFS crawl, max 50 pages, turndown HTML→MD |
| **GitHub Pages / GitLab Pages** | ✅ Done | Low — same crawl engine as `website_doc`; hostname detection from `homepage` or `repository` | High — many projects auto-deploy static docs to Pages; free CDN, always up | Detected from `homepage` or derived from `repository` |
| **Docusaurus-aware engine** | ◐ Partial | Medium — Docusaurus exposes a JSON route manifest and sidebar config | High — structured sidebar gives us section hierarchy for free, much better than crawl heuristics | VitePress `hashmap.json` and sitemap-based discovery are implemented; richer sidebar extraction is still deferred |
| **TypeScript source JSDoc** (local) | ✅ Done | Low — already reading local `.d.ts`; TSDoc extraction from `.ts` is additive | Medium — richer param/return/example docs than declaration-only inference | Implemented as synthetic `source_jsdoc` entries |
| **npm tarball source files** (JSDoc) | ✅ Done | Medium — download & unpack tarball, run JSDoc/TSDoc extractor | Medium — fills gap when typedefs exist only in source comments, not `.d.ts` exports | Reuses the same extractor as local `.ts` sources |
| **SPA / JS-rendered site** | Deferred | High — needs a headless browser (Playwright/Puppeteer) or SSR detection | High — many modern doc sites (React, Vue ecosystem) are Next.js/Docusaurus SPAs | Intentionally deferred for now to avoid a mandatory browser/runtime dependency in core |
| **GitHub / GitLab — wiki** | ◐ Partial | Low-Medium — wikis are plain markdown repos, cloneable via git | Medium — many projects keep extended guides, FAQ, and integration docs in the wiki | Pragmatic implementation crawls repository-derived wiki URLs and indexes them as `wiki_doc`; git-based clone/cache remains deferred |
| **Monorepo cross-package docs** | ✅ Done | Medium — follow `workspace:*` deps, stitch corpora | Medium — useful for large monorepos where types come from sibling packages | One-hop local dependency stitching is implemented |
| **Package README sub-sections as structured topics** | ✅ Done | Low — structural improvement to existing README parsing | Low-Medium — better section boundaries improve `get_topic` precision | Direct synthetic README topic paths are exposed for known sections |

---
> **Scope boundary** — entries above this line are planned for implementation. Entries below are deferred.
---

## Implementation plan — sources 1–9

### Shared foundations (do these first)

#### A. Unified docs-URL detection

`discoverSources.ts` currently calls `detectDocsUrl` only when `docs_url` is explicitly absent.
Extend it so that after loading the npm manifest it also:

1. Checks `package.json` `homepage` field against known Pages patterns (`<owner>.github.io/<repo>`, `<project>.gitlab.io/<path>`).
2. Falls back to the existing README-link heuristic.
3. Returns the detected URL as `detectedDocsUrl` alongside the existing `sourceManifest`.

This single hook feeds sources 2, 3, and 6.

#### B. JSDoc/TSDoc extraction pipeline

Sources 4 and 5 both need the same three-stage pipeline:

1. **Locate `.ts` files** — from `local_path` (source 4) or unpacked tarball (source 5).
2. **Parse with `ts-morph`** — walk exported declarations, collect leading JSDoc blocks, `@param`, `@returns`, `@example` tags.
3. **Emit as synthetic markdown** — one `##` section per exported symbol, body = JSDoc prose + fenced `@example` blocks. Store as a `source_doc` with `origin` like `jsdoc/<symbolName>`.

Write this as `src/lib/extractJsDoc.ts` with a clean `extractJsDoc(files: string[]): DocSection[]` interface so both sources can reuse it without duplication.

---

### Source 2 — GitHub Pages / GitLab Pages

**Goal:** auto-detect Pages URLs and feed them into the existing `crawlDocsSite` engine.

**Steps:**

1. In `discoverSources.ts`, after resolving the npm manifest, call new helper `detectPagesUrl(manifest)`:
   - If `homepage` matches `/^https?:\/\/[\w-]+\.github\.io\//` → use it directly.
   - If `repository.url` is a GitHub repo → construct `https://<owner>.github.io/<repo>/` and do a HEAD probe; use only if 200.
   - Same logic for `*.gitlab.io`.
2. If a Pages URL is found and no explicit `docs_url` was provided, treat it exactly like `docs_url` — pass it into `crawlDocsSite`.
3. Update `SOURCE_MANIFEST_VERSION` to invalidate old caches.
4. Add unit test: mock `package.json` with a `homepage` matching the Pages pattern → assert `detectPagesUrl` returns the expected URL.
5. Add integration test: a local fixture package whose `homepage` points to a small static HTML tree → assert `list_sources` returns `website_doc` entries.

**Files touched:** `src/lib/discoverSources.ts`, `src/lib/fetchWebsite.ts` (add `detectPagesUrl`), `src/lib/fetchWebsite.test.ts`.

---

### Source 3 — Docusaurus-aware engine

**Goal:** when the crawled site is a Docusaurus (or VitePress / Nextra) site, use its structured manifest instead of BFS heuristics to get accurate section hierarchy.

**Analysis:**
- Docusaurus v2/v3 exposes `/search-index.json` (Algolia DocSearch format) and a sidebar config embedded in the JS bundle — unreliable to parse.
- More reliable: `/sitemap.xml` (always present) + per-page `<article>` landmark with `<nav aria-label="Docs sidebar">` providing the breadcrumb path.
- VitePress: `/hashmap.json` lists all routes.
- Nextra: `/_next/static/chunks/` contains a `meta.json` with the sidebar tree.

**Steps:**

1. In `fetchWebsite.ts`, after fetching the entry page, probe for framework signals in order:
   - VitePress: `GET /hashmap.json` → if 200 + valid JSON → use `vitepress` strategy.
   - Docusaurus: check HTML for `<html data-theme` + `docusaurus` in meta generator, or probe `/__docusaurus/debug/metadata` → use `docusaurus` strategy.
   - Nextra: check for `__NEXT_DATA__` script in HTML → use `nextra` strategy (BFS with `<nav>` breadcrumb extraction).
   - Default: existing BFS strategy.
2. **VitePress strategy:** fetch `/hashmap.json`, extract route→title map, fetch each route, extract `<main>` content.
3. **Docusaurus strategy:** fetch `/sitemap.xml`, extract `<loc>` URLs, deduplicate, fetch each, extract `<article>` content + breadcrumb from `<nav aria-label="breadcrumb">`.
4. **Nextra strategy:** same BFS as current but extract sidebar label from `__NEXT_DATA__.props.pageProps.sidebarTree` when present.
5. Each strategy still converts HTML→MD via `turndown`, respects the 50-page cap, and emits the same `DocPage` shape — no downstream changes needed.
6. Add strategy-detection unit tests with fixture HTML snippets.
7. Add integration test with a Docusaurus-hosted package (e.g. `docusaurus` itself or `react-query` docs).

**Files touched:** `src/lib/fetchWebsite.ts`, `src/lib/fetchWebsite.test.ts`.

**Current state:** partially implemented. `crawlDocsSite` now prefers VitePress `hashmap.json` and sitemap-driven structured route discovery before falling back to BFS crawling. Nextra-specific sidebar extraction and richer breadcrumb recovery are still deferred.

---

### Source 4 — TypeScript source JSDoc (local)

**Goal:** when `local_path` is provided, also scan `.ts` source files for TSDoc/JSDoc and surface them as additional `source_doc` entries.

**Steps:**

1. In `discoverSources.ts`, after collecting markdown sources for a local target, call `extractJsDoc(tsFiles)` where `tsFiles` = all `.ts` files under `local_path` excluding `node_modules`, `dist`, `*.d.ts`, `*.test.ts`, `*.spec.ts`.
2. Emit each exported symbol as a synthetic markdown string; wrap in a `SourceContent` with `origin: jsdoc/<symbolName>` and `sourceKind: 'source_jsdoc'`.
3. These feed into the same search index and mincer pipeline — no tool-layer changes needed.
4. Dependency: add `ts-morph` to `package.json` (check if already present first via tarball `.d.ts` fetch path).
5. Add unit tests for `extractJsDoc` covering: function with `@param`+`@returns`, class with `@example`, re-exported symbol without JSDoc (should be skipped).
6. Add integration test: local fixture with a `.ts` file containing TSDoc → assert `search_docs` returns results from `jsdoc/` origins.

**Files touched:** `src/lib/extractJsDoc.ts` (new), `src/lib/discoverSources.ts`, `src/lib/fetchWebsite.test.ts` (or new `extractJsDoc.test.ts`).

---

### Source 5 — npm tarball source files (JSDoc)

**Goal:** for remote npm targets, fetch the tarball, find `.ts` source files, run the same JSDoc extraction pipeline as source 4.

**Steps:**

1. The tarball is already fetched for `.d.ts` extraction in `discoverSources.ts` (via `fetchNpmTarball` or similar). Extend that pass to also collect `.ts` files (non-declaration, non-test).
2. Pass collected `.ts` files to `extractJsDoc` — reuses source 4's pipeline entirely.
3. Cache the resulting synthetic markdown alongside the existing source manifest (same cache key, same invalidation).
4. Guard with a heuristic: skip if `.ts` source file count > 500 (likely a monorepo dump; too expensive).
5. Add integration test: a small npm package that publishes `.ts` source → assert JSDoc symbols appear in `search_docs` results.

**Files touched:** `src/lib/discoverSources.ts`, `src/lib/extractJsDoc.ts` (shared with source 4).

---

### Source 6 — SPA / JS-rendered site

**Goal:** fall back to headless rendering when the static fetch returns an empty `<body>` or empty `<main>`.

**Analysis:** this is the highest-cost source because it introduces a runtime dependency (Playwright). To keep soup-chop lightweight:
- Make Playwright an **optional peer dependency** — only required if SPA detection triggers.
- Detect SPA signal: after `fetch(url)` + turndown, if extracted markdown length < 200 chars and HTML contains `<div id="app">` or `<div id="root">` or `<div id="__next">`, declare it an SPA.
- Lazy-require `playwright` at runtime; if not installed, emit a clear warning in `list_sources` debug metadata and skip.

**Steps:**

1. In `fetchWebsite.ts`, after initial fetch + convert, check SPA signal.
2. If triggered, dynamically import a new `src/lib/fetchWebsiteSpa.ts` module that:
   - Launches `chromium` via Playwright in headless mode.
   - Navigates to the URL, waits for `networkidle`.
   - Extracts `document.body.innerHTML`, converts with turndown.
   - Reuses the same BFS / framework-detection logic from source 3 on the rendered HTML.
   - Closes the browser after the crawl.
3. Document in README that SPA support requires `playwright` as an optional install.
4. Add unit test: mock `fetch` to return an empty-body SPA shell → assert SPA signal is detected.
5. Integration test is manual / CI-gated (requires Playwright install).

**Files touched:** `src/lib/fetchWebsite.ts`, `src/lib/fetchWebsiteSpa.ts` (new), `README.md`.

**Current decision:** deferred on purpose. We keep static HTML + manifest-aware crawling only for now, because adding Playwright would complicate installation and runtime requirements for every machine using soup-chop.

---

### Source 7 — GitHub / GitLab wiki

**Goal:** when a package's GitHub/GitLab repo has a wiki, clone it (shallow) and index all `.md` files as `wiki_doc` sources.

**Steps:**

1. In `discoverSources.ts`, after resolving `repository.url`, construct the wiki clone URL:
   - GitHub: `https://github.com/<owner>/<repo>.wiki.git`
   - GitLab: `https://gitlab.com/<owner>/<repo>.wiki.git`
2. Probe with a `git ls-remote <wikiUrl>` call (or a HEAD probe on the raw wiki URL); skip if the wiki does not exist.
3. Shallow-clone to a temp directory under the soup-chop cache path: `~/.cache/soup-chop/<pkg>/<version>/wiki/`.
4. Read all `.md` files, index as `SourceContent` with `origin: wiki/<filename>` and `sourceKind: 'wiki_doc'`.
5. Cache: store the cloned wiki alongside the source manifest. Invalidate on next `discoverSources` call if the wiki remote HEAD has changed (compare stored SHA vs. `git ls-remote` result).
6. Add unit test: mock `git ls-remote` response → assert wiki URL construction and existence probe logic.
7. Add integration test: a package known to have a wiki (e.g. `electron`) → assert `list_sources` returns `wiki_doc` entries.

**Files touched:** `src/lib/discoverSources.ts`, `src/lib/fetchWiki.ts` (new).

**Current state:** partially implemented. Repository-derived GitHub/GitLab wiki URLs are crawled through the existing website engine and re-tagged as `wiki_doc`. A git-based shallow clone/cache path is still deferred.

---

### Source 8 — Monorepo cross-package docs

**Goal:** when a `workspace_path` is provided, resolve `workspace:*` / `*` dependency links between packages and stitch their corpora together so a search in package A can surface docs from package B that A depends on.

**Steps:**

1. In `discoverSources.ts`, when `workspace_path` is set:
   - Parse the root `package.json` `workspaces` globs (or `pnpm-workspace.yaml`) to enumerate local packages.
   - Build a dependency graph: for each package, inspect its `dependencies` / `peerDependencies`; if a dep resolves to another local package, record an edge.
2. When resolving sources for a target package, also include sources from its direct local dependencies (one hop only, to avoid explosion).
3. Prefix cross-package `origin` values with the dep package name: `@scope/pkg/README.md` to keep them distinguishable.
4. Guard with a size cap: skip a dep's corpus if it exceeds 2000 lines total.
5. Add unit test: fixture workspace with two packages where A depends on B → assert `discoverSources(A)` includes B's markdown.

**Files touched:** `src/lib/discoverSources.ts`, possibly a new `src/lib/resolveWorkspace.ts`.

**Current state:** implemented as one-hop workspace dependency stitching for local targets resolved via `workspace_path`.

---

### Source 9 — Package README sub-sections as structured topics

**Goal:** improve section boundary detection in README parsing so that well-known top-level H2/H3 sections (API, Usage, Configuration, Examples, Migration, FAQ) are surfaced as first-class topics with stable IDs, rather than as sub-ranges of a monolithic README topic.

**Steps:**

1. In `src/lib/parseMarkdown.ts` (or wherever sections are split), add a post-pass that identifies H2/H3 headings matching a known-section allowlist (case-insensitive): `api`, `usage`, `configuration`, `config`, `options`, `examples`, `migration`, `upgrading`, `changelog`, `faq`, `troubleshooting`, `contributing`.
2. For each matched heading, emit an additional synthetic topic with `path: <HeadingText>` and `topicId: readme__md#<slug>`, giving callers a stable direct handle.
3. The raw README is still indexed as-is — this is purely additive metadata on top.
4. Update `get_toc` response to include these synthetic entries in the aggregated TOC.
5. Add unit test: README fixture with `## API` and `## FAQ` → assert both appear as direct topics in `get_toc`.

**Files touched:** `src/lib/parseMarkdown.ts` (or equivalent), `src/lib/getToc.ts`.

**Current state:** implemented through additive synthetic README TOC entries and direct `get_topic` resolution for known section names.

---

## Deferred sources

| Source kind | Status | Adaptation cost | Gain / coverage uplift | Notes |
| :---------- | :----- | :-------------- | :--------------------- | :---- |
| **GitHub / GitLab / Bitbucket — source files** | ✅ Done | Medium-High — REST/GraphQL API, rate limits, needs token for private repos | Medium — covers packages not published with full source or `.d.ts` | Implemented via `fetchSourceCode.ts` with unified abstraction: local, UNPKG, GitHub API, GitLab API |
| **GitHub / GitLab — Releases / tags** | Future | Low — releases are markdown bodies, accessible via API without auth | Low-Medium — release notes are authoritative changelogs but often duplicates of `CHANGELOG.md` | Useful when `CHANGELOG.md` is absent or sparse |
| **Changelog-only source** | Future | Very low — already parsed for `compare_versions`; surface as searchable corpus | Low — narrow but precise for "what changed in version X" queries | Already have `CHANGELOG.md` in allowlist; promote to first-class |
| **OpenAPI / Swagger spec** | Future | Medium — parse JSON/YAML spec, convert operations → pseudo-markdown sections | Narrow — OpenAPI describes an HTTP service contract, not a programming API; only useful when the npm package is a generated HTTP client whose spec documents what the client wraps (e.g. `@octokit/rest`, `stripe`) | Many such packages ship or link the spec; relevance is package-class-specific |
| **GraphQL schema + SDL** | Future | Medium — parse SDL, introspection query, or exported schema object | Narrow — same confusion as OpenAPI: the SDL describes the *service schema*, not the library programming API; relevant only when the npm package is itself a generated or typed GraphQL client binding (e.g. `@octokit/graphql`, codegen output) | Auto-detect `schema.graphql`, `*.gql`, or `@graphql-tools` exports |
| **WASM / native module docs** | Future | Very high — no standard format; may need bindings layer parsing | Low-Medium — niche, but relevant for crypto/compute libs | Possibly mine docs from associated Rust/C `--doc` output |
| **GitHub / GitLab — Discussions / Issues (FAQ mining)** | Speculative | Very high — pagination, auth, noise filtering, deduplication | Medium — surfaces real-world usage patterns and gotchas not in official docs | High noise; needs LLM-assisted relevance scoring; privacy concerns for private repos |
