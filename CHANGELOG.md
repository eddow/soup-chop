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