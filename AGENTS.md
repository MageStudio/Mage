# AGENTS.md

## What this repo is

`mage-engine` is a WebGL JavaScript game engine built on top of THREE.js, published to npm. The
source in `src/` is bundled by rollup into a single ES module (`dist/mage.js`) that the Mage Studio
editor and games consume. Physics runs in a web worker on top of a vendored Ammo.js.

## Setup, test, lint, build

Package manager is npm.

- Setup: `npm ci`
- Test: `npm test` (jest, Node test environment)
- Lint: `npm run lint` (`eslint src`); `npm run lint:fix` applies fixes
- Typecheck: `npm run typecheck` (`tsc --noEmit`, config in `tsconfig.json`)
- Build: `npm run build` (rollup writes `dist/mage.js`, then `tsc -p tsconfig.build.json` emits `dist/types`, which is merged into `dist/mage.d.ts`)
- Collider checks: `npm run verify:physics`

CI (`.github/workflows/test.yml`) runs on the Node version in `.nvmrc`: `npm ci`, `npm run lint`,
`npm test`, `npm run build`. The build fails on unresolved imports. Node 24 or newer is required
(`devEngines` in `package.json`).

## Rules

- Never run `npm version` or `npm publish`. The `postversion` script pushes tags and publishes
  the package.
- Run `npm run verify:physics` when you change collider code (`scripts/verify-*-colliders.js`).
- Do not commit `dist/mage.js`, `dist/mage.node.js`, `dist/mage.d.ts`, `dist/types/`, `coverage/`
  or `node_modules/`; they are gitignored. `npm run build` emits `dist/mage.d.ts` (`"types"` in
  `package.json`).
- The published package holds only the files listed in `"files"` in `package.json`.
- `dist/ammo.js` is a tracked, vendored file. Leave it alone.
- Add or update tests for behaviour you change, and run `npm test` and `npm run lint` before
  you open a pull request.
- Do not commit secrets, credentials or environment values.

## Conventions

- Source is ES modules under `src/`, transpiled by Babel (`babel.config.js`).
- Tests are `*.test.js` files in `__tests__/` folders next to the code they cover. `jest.config.js`
  only looks under `src/`. Mocks live in `__mocks__/` (`three.js`, `workerStub.js`); jest maps
  `worker:` imports to the worker stub.
- Formatting follows `.prettierrc.js`, enforced through ESLint (`eslint.config.js`). Code uses
  4-space indentation and double quotes.
- Singletons are exported as default instances (for example `Scene`, `Physics`, `GameRunner`,
  `Router`, `Config`); classes use `export class` alongside.
- Public API is whatever `src/index.ts` exports. Add new public symbols there.
- Modules in `src/`: analytics, audio, controls, core, entities, fx, images, lib, lights, loaders,
  materials, models, physics (with `worker/`), router, runner, scripts, state, ui,
  video, plus `env.js`.
- `examples/` holds small runnable demos, one folder each, served by `npm run dev` / `npm start`
  (http-server on port 8085).

## Where to look next

Read `ARCHITECTURE.md` for the code map, data flow and invariants.
