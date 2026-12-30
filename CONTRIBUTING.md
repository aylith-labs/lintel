# Contributing presets and file types

You do not need to build a terminal to contribute. Lintel owns the catalog, integration
matchers, language names, extension mappings and reusable file icons.

## Suggest a preset without writing code

[Open the preset proposal form](https://github.com/aylith-labs/lintel/issues/new?template=preset.yml).
Include an example printed in a terminal and the page it should open. For example:
`UNB-123` → `https://getunblocked.com/dashboard/team/current/coding-task/UNB-123`.
Only use public or invented examples; never include credentials.

## Add a preset yourself

Fork and clone this repository, then run:

```sh
npm run preset:add
npm test
```

The command asks for an ID, label, integration, match kind, example and description.
It validates the example before writing. For an existing integration, it reuses that
manifest's matcher. For a completely new service, it asks for a regex with named
captures and a details URL template and creates the integration manifest too. That
manifest also needs a line in the catalogue: see below.

Use `npm run preset:add -- --help` for flags, or `--dry-run` to see the proposed JSON
without changing files. You can also edit `presets.json` directly. File presets can
use `fileTypeGroup`, `schemes`, and `extensions`; see `schema/presets-1.json`.

Open a pull request with the catalog entry, any new integration manifest, and an
example. CI checks all examples against their matchers. The Unblocked Code manifest
is a small complete example of a service that only opens a task details page.

## List an integration in the catalogue

`catalogue.json` is the list a host offers when someone adds an integration. It is generated, so
every new manifest needs one line in `catalogue/about.json` first:

```json
"npm": { "kind": "packages", "opens": "JavaScript packages" }
```

- `kind` is one of `issues`, `code`, `packages`, `docs`, `chat`, `design`, `monitoring`, `data`,
  `media`, `reference` and `agents`.
- `opens` says which links it opens, in lower case and under 40 characters. Names keep their
  capitals.
- `links` is needed only where the patterns do not name the host, as with a site the person sets:
  `"links": ["atlassian.net"]`. Give an empty list when no public site is involved.

A logo is optional: `icons/services/<id>.svg`, one path in the brand's colour. Take it from
[Simple Icons](https://simpleicons.org) and only when it has that very brand under CC0; its data file
names the few icons with another license. Leave the logo out otherwise, and never draw one. The
shefrd logo is its own.

A service that needs no account can be tried for real. Do that with two references that exist and one
that does not, and check that each field finds something:

```sh
node conformance/live.mjs npm https://www.npmjs.com/package/react
```

Then write the list and commit it together with the manifest:

```sh
npm run sync:catalogue
npm test
```

## Add a language, mapping or icon

Edit `file-types.json`: each type has a stable ID, full display name, extensions,
optional exact filenames, syntax language, file groups, and SVG/PNG asset paths.
SVG is the portable source; PNG is included for native hosts. Current icons are
Lintel-owned language badges, available under this repository's MIT license.
Add both assets under `icons/files/`. Duplicate extensions or filenames are rejected.
Platform-specific reveal labels are in this same catalog.

```sh
npm run sync:file-types -- --terminal /path/to/terminal --torbie /path/to/torbie
npm run sync:presets -- --terminal /path/to/terminal --torbie /path/to/torbie
npm test
```

Both sync commands support `--check`. Consumers commit generated catalogs and assets,
so their normal builds work offline. Host maintainers bundle new integration manifests
and register them in the host's built-in registry; no C++/TypeScript matcher should be
invented separately. A preset contribution can be reviewed without host checkouts.
