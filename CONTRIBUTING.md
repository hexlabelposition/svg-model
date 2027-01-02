# Contributing

How svg-model is built, tested and released, and which dependencies it may use. The design of the library is in [ARCHITECTURE](ARCHITECTURE.md).

## Getting started

svg-model uses [Bun](https://bun.sh). `bun run check` runs the main checks of CI, with the browser tests in Chromium and Firefox:

```sh
bun install
bunx playwright install chromium firefox
bun run check
```

`bun run test:webkit` runs the browser tests in WebKit, in Docker.

## Tools

| Purpose                           | Tool                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Package manager and script runner | Bun (`bun.lock`, `bun install --frozen-lockfile` in CI)                                                                           |
| Language                          | TypeScript 6 (three projects: library, tests, scripts)                                                                            |
| Build                             | tsdown with publint and attw validation                                                                                           |
| Unit, property and corpus tests   | Vitest 5, `node` project                                                                                                          |
| Browser tests                     | Vitest browser mode with Playwright: Chromium, Firefox, WebKit                                                                    |
| Property-based tests              | fast-check                                                                                                                        |
| Benchmarks                        | `vitest bench` (Tinybench), sequential, one worker, vs svgson and svg-parser                                                      |
| Optimization comparison           | `bun run optimize:compare`: sizes of the optimization passes vs SVGO on the corpus ([Optimization](ARCHITECTURE.md#optimization)) |
| Bundle size                       | `bun run size`: `bun build --minify` and `node:zlib` gzip, one entry per export of `dist/`                                        |
| Release                           | `bun run release`: bumpp sets the version, commits, signs the tag and pushes                                                      |
| Lint                              | ESLint 10 + typescript-eslint, eslint-config-prettier, `eslint.config.ts` via jiti                                                |
| Documentation site                | Astro with Starlight in `website/`, with its own `package.json`: `bun install`, then `bun run dev` there                          |
| Format                            | Prettier, including a separate Markdown check                                                                                     |
| Icon corpus                       | Simple Icons, Bootstrap Icons, Tabler Icons, Payment Icons                                                                        |
| Editor corpus                     | Checked-in Figma, Illustrator, Inkscape exports and SVGO regression inputs, with their licenses                                   |

**CI** (GitHub Actions, actions pinned to commit SHAs):

- Lint, format check, type check and spec data check ([Spec data](ARCHITECTURE.md#spec-data)) on Node.js 24.
- Build, size limits (`bun run size --check`) and a test of the package: `bun run test:package` packs it, installs it in an empty project and uses every part of it on Node.js 22, Bun and Deno. The release workflow runs the same test on the file it publishes.
- Tests on Node.js 22, 24 and 26 (minimum, active LTS, current).
- Tests on Bun 1.2.23 and latest, and on Deno 2.
- Tests in Chromium, Firefox and WebKit.
- The documentation site is built and published to GitHub Pages by the website workflow, when a GitHub release is published, except a pre-release, or when it is run by hand.
- Markdown formatting check and a test of the examples in the documentation, in the docs workflow. Changes to Markdown alone skip CI and run only this; changes to `LICENSE` alone run nothing.
- The checks of the code are in `checks.yml`, which the CI and release workflows call. CI skips commits whose message starts with `chore: release v`: the release workflow checks them, and publishes only if the checks pass. A release commit pushed without its tag is not checked; run CI on it by hand.

**Release:** pushing a signed `vX.Y.Z` tag that matches `package.json` runs the same checks as CI, builds the package in a job without publishing permissions, stages it on npm with trusted publishing (OIDC, no long-lived token, provenance attached) and then, in a job of its own that cannot publish to npm, creates a draft of the GitHub release with generated notes. A release or draft the tag already has is kept. A staged version becomes installable only after a maintainer approves it with 2FA; the trusted publisher may stage but not publish. Pre-release versions (`X.Y.Z-beta.N`) are staged under the `next` dist-tag. The workflow stops before building if the tag is lightweight or GitHub does not verify its signature. The tag, the approval and publishing the draft are the only manual steps; the package is built and tested in regular CI too, so packaging problems show up before a tag.

To release, check that CI on `main` is green: a pushed tag publishes, and an npm version cannot be published again.

1. Run `bun run release`, which runs [bumpp](https://github.com/antfu-collective/bumpp) with `--sign`. It asks for the new version, then commits `package.json` as `chore: release vX.Y.Z`, creates the signed tag `vX.Y.Z` and pushes both. It stops if the working tree has other changes. The commit and the tag are signed with your Git signing key, which has to be on your GitHub account: the workflow stops on a tag GitHub does not verify.

2. When the workflow has staged the package, approve it with 2FA, on the Staged Packages tab on npmjs.com or with:

   ```sh
   npm stage list svg-model
   npm stage approve <stage-id>
   ```

3. When the version is on npm, replace the generated notes of the draft and publish it, which also updates the documentation site: what is new, how it is tested, the sizes of new exports and whether a bundle of `parse` alone changes, ending with the generated **Full Changelog** link:

   ```sh
   bun run size --compare <previous version>
   gh release edit vX.Y.Z --notes-file <notes file> --draft=false
   ```

**Bundle size**: the size of an export is that of a bundle with only that export, as an application that imports nothing else gets it.

- **Bundler.** `bun build --minify` with the Bun version from `packageManager`, on an entry `export { name } from "dist/index.js"`. Bundles are made from the built `dist/`, the code consumers get, as for the benchmarks ([Parsing and serialization](ARCHITECTURE.md#parsing-and-serialization)). Rolldown, which Vite and tsdown use, gives sizes within 4% of Bun's for every export measured; one bundler keeps numbers comparable across releases.
- **Compression.** gzip at level 6, the default of `node:zlib` and of most servers. Level 9 changes no export by more than 0.03 kB.
- **Units.** 1 kB is 1000 bytes. Sizes are written with one decimal, rounded half up, as `0.55` → `0.6`; sizes of 10 kB and more may be written as whole kB.
- **Where.** [Bundle sizes](website/src/content/docs/benchmarks.md#bundle-sizes) records the size of every export, and release notes give the sizes of the new exports and whether a bundle of `parse` alone changes. Both come from `bun run size`, not from a one-off build. It builds the package and prints both sizes of every export; `bun run size --update` writes them to the table instead, and fails if an export has no row or a row has no export, as rows are grouped by hand; `bun run size --compare X.Y.Z` also measures that version from npm and prints the change in gzipped size of each export, `new` for an export it does not have, and whether a bundle of `parse` alone changes.
- **Limits.** `bun run size --check` fails in CI when the bundle of `isText` or `parse` is over its limit in `scripts/size/index.ts`. `isText` is one comparison, so anything that bundlers cannot remove, such as `new RegExp(…)` at the top level of a module, shows up there. The limit of `parse` is raised by hand when it grows for a reason.

**Conventions:** Conventional Commits (`feat`, `fix`, `perf`, `docs`, `test`, `build`, `ci`, `chore`); release commits are `chore: release vX.Y.Z`. Workflow changes are checked with actionlint.

**Testing rules:**

- Every change to `parse` or `stringify` keeps the round-trip property: `parse(stringify(parse(x)))` equals `parse(x)`.
- Functions that measure or draw are compared with browsers on random input. What a test checks, its tolerance and where browsers differ are explained in the test, not in [ARCHITECTURE](ARCHITECTURE.md).
- Every corpus file and every icon parses, round-trips and produces stable output.
- The TypeScript examples in the README and on the documentation site compile, run and give the values in their comments (`test/docs-examples.test.ts`). An example that needs something from outside of its page, such as the DOM, is marked as `ts no-run`.
- Third-party fixtures keep their licenses in `test/fixtures/licenses/` and are never shipped in the package.

## Dependency policy

- **Runtime dependencies:** none.
- **GitHub Actions:** pinned to commit SHAs, updated weekly by Dependabot with a 7-day cooldown.
- **Tooling** (tsdown, vitest, eslint, …): caret ranges (`^`), `bun.lock` committed. Exception: TypeScript uses a tilde range (`~`), because typescript-eslint supports only specific TypeScript minor versions. Updated weekly by Dependabot as one grouped pull request with a 7-day cooldown; TypeScript minor and major updates are ignored and done by hand.
- **Anything that affects test or benchmark results or generated data** - benchmark and optimization competitors (svgson, svg-parser, SVGO), icon sets and spec sources ([Spec data](ARCHITECTURE.md#spec-data)) - is pinned to **exact versions**, so snapshots and benchmark numbers change only when the code changes. Dependabot ignores these packages; they are updated by hand.
- **`@types/node`** follows the minimum supported Node.js version ([Compatibility](ARCHITECTURE.md#compatibility)), so its major updates are ignored by Dependabot and done by hand when the minimum changes.
- **Docker images** in workflows (actionlint, Playwright) are pinned to digests and updated by hand.
- **Runners** are pinned to an Ubuntu version, `ubuntu-24.04`, not `ubuntu-latest`, so a new image never changes CI unannounced. It is the version the Playwright image is built on (`noble`), and both are updated together by hand.
- **Playwright** is pinned to an exact version that matches the `mcr.microsoft.com/playwright` image the browser tests run in. The package and the image in `checks.yml`, which `scripts/test-webkit.sh` reads too, are updated together by hand.
- The package manager is declared in the `packageManager` field.
