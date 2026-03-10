# 1.0.5

## Bug Fixes

- website-source discovery no longer locks onto a single inferred docs URL, so packages with broken fallback sites or multiple candidate docs websites now degrade gracefully and keep the best reachable docs sources

## Improvements

- added multi-candidate website source coverage with provenance-aware discovery across explicit `docs_url`, README-linked docs sites, package homepage docs sites, and derived GitHub Pages / GitLab Pages targets
- website crawling now probes and validates candidate docs sites before full crawl, deduplicates equivalent pages across multiple crawled websites, and carries discovery provenance into source listing and search ranking

# 1.0.4

## Features

- library entry point (`import { setupClient, installMcp } from 'soup-chop'`) for MCP providers to register their server with any supported AI client programmatically
- `setupClient(clientId, options)` — unified entry point that handles both file-based clients (Cursor, Windsurf, VS Code Copilot, Firebase Studio, Claude Desktop) and CLI-based clients (Claude Code) transparently
- `McpServer` discriminated union supporting both stdio (`command`/`args`) and URL (`http`/`sse`) transports
- `installMcp(command, args, options?)` — low-level helper to spawn external CLI commands with stdout/stderr capture and typed error (`InstallMcpError`) on non-zero exit
- `claude-code` client now auto-configured via `soup-chop configure claude-code`, which runs `claude mcp add` automatically instead of printing manual instructions
- `website_doc` source kind for website-first package documentation
- `source_jsdoc` synthetic source kind for exported TypeScript JSDoc/TSDoc discovered from local packages, published npm tarballs, and GitHub/GitLab repositories
- unified `fetchSourceCode.ts` abstraction for "code is doc" across all source origins (local, UNPKG, GitHub API, GitLab API)
- automatic fallback to GitHub/GitLab source fetching when npm tarballs don't contain source files
- `wiki_doc` source kind for repository-derived GitHub/GitLab wiki pages crawled through the website ingestion path
- optional `docs_url` parameter on corpus-driven MCP tools to crawl a same-origin docs website as an additional source
- automatic docs-site detection from README links for packages whose primary docs live outside the published tarball

## Improvements

- `setupClient` `name` option controls the key written into JSON configs and the label passed to `claude mcp add`, making the library usable by any MCP server provider (not just soup-chop itself)
- `McpStdioServer` serialization omits the `type` field from output JSON; `McpUrlServer` emits `{ url }` for `mcpServers`-format clients and `{ type, url }` for `servers`-format clients (VS Code Copilot)
- library output is now a proper bundle: `dist/lib/index.js` (ESM) + `dist/lib/index.cjs` (CJS) + `dist/lib/index.d.ts` (single bundled declaration) — no internal module tree leaked to consumers
- build pipeline uses Rollup (`rollup-plugin-typescript2` + `rollup-plugin-dts`) for the library and esbuild for the CLI executable
- `package.json` `exports` map exposes `"."` (library, ESM + CJS + types) and `"./cli"` (CLI binary)
- `get_toc`, `get_topic`, `get_examples`, `search_docs`, `search_examples`, `find_symbol_in_docs`, and mincer tools now work with website-derived sources as well as packaged markdown
- exact-version corpus, search, and findings caches now invalidate correctly for the expanded website-doc corpus model
- source discovery now auto-detects GitHub Pages / GitLab Pages targets from package metadata and prefers structured route discovery for VitePress-style `hashmap.json` and sitemap-backed doc sites before falling back to link crawling
- local workspace targets can now stitch one-hop dependency docs into the corpus, and READMEs expose direct synthetic topic paths for common sections such as `Installation`, `API`, and `FAQ`
- JS-rendered / browser-required site rendering is intentionally deferred for now so core soup-chop stays Node-only and does not require Playwright/browser installation
- README now documents website-source support, `docs_url`, website-style origins, and the current cache layout

# 1.0.3

## Features

- `list_sources` tool to inspect the exact markdown corpus indexed for a target
- `get_upgrade_guide` tool to compose version-structure diffs, changelog extraction, and deprecations into one migration-oriented response
- `search_examples` tool to return section-centered prose previews together with nearby fenced code examples

## Improvements

- `search_docs` results now include example-oriented metadata such as `lineCount`, `hasExamples`, `exampleCount`, and `exampleLanguages`
- local-target `search_docs` and mincer responses now include corpus debug metadata describing source precedence, freshness, and package roots
- explicit target-selection behavior is now documented for published npm targets versus local filesystem targets
- client setup can now register the MCP server under a caller-provided name instead of always forcing `soup-chop`
- expanded test coverage for local source inspection, debug metadata, and example-oriented search flows

# 1.0.2

## Features

- local package support/monorepo explorer
- Porter stemming in documentation search for better English query recall
- `get_examples` tool to extract fenced code examples from whole docs or specific sections
- `find_symbol_in_docs` tool for exact identifier lookup across documentation
- `get_security_notes` tool and security-focused mincer profile for auth/token/injection/sanitization guidance
- `get_capabilities` tool to expose soup-chop's recommended usage flow directly through MCP

## Improvements

- `compare_versions` now includes changelog entries for the requested version range when `CHANGELOG.md` is available
- search index cache version bumped to rebuild with stemmed tokens
- mincer cache version bumped to account for security findings
- expanded test coverage for stemming, examples extraction, symbol lookup, changelog extraction, and security findings