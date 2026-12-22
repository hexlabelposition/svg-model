# Security

## Reporting a vulnerability

Report it privately with [Report a vulnerability](https://github.com/hexlabelposition/svg-model/security/advisories/new) on GitHub, not in a public issue. Include the version, an input that shows the problem and what happens with it.

You will get an answer in the report. Once a fix is released, the advisory is published, with credit to you unless you prefer otherwise.

## Supported versions

Fixes are released for the latest version on npm.

## What counts

svg-model reads files from anyone, so these are vulnerabilities:

- An input within the [resource limits](docs/ARCHITECTURE.md#parsing-parse-module) that makes a function hang, take time out of proportion to its length, or run out of memory or stack.
- An external entity that is loaded, or a way around the resource limits.
- A tree that `stringify` writes as markup with other elements or attributes than the tree has, such as a value that ends its attribute.

**Not a sanitizer.** Parsed documents keep scripts, event handlers and external references, by design ([Non-goals](docs/ARCHITECTURE.md#non-goals)). Do not put an SVG from someone else into a page without sanitizing it with a tool made for that.
