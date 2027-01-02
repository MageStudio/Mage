# Architecture

## Bird's-eye view

`mage-engine` is a game engine library layered over THREE.js. A game is a set of `Level` classes
registered with a `Router` under URL-hash routes. When the route changes, the `GameRunner`
creates the matching level, waits for physics to be ready, populates the THREE scene (from level
data) and runs a per-frame render loop. Rigid-body physics lives in a web
worker running Ammo.js; the main thread and worker talk only through messages.

Everything public is re-exported from a single entry, `src/index.ts`, and bundled by rollup into
a single ES module.

## Code map

- `src/index.ts`: package entry. Re-exports entities, lights, audio, fx, controls, physics,
  UI helpers and a few third-party namespaces (`THREE`, `rxjs`, `xstate`, inferno).
- `src/core/Scene.ts`: THREE scene, renderer and element list. `src/core/Level.ts`: base class
  for levels and the frame loop. Also in `src/core/`: `config.ts`, `Instancing.ts` (opt-in
  InstancedMesh batching of repeated model meshes whose materials draw alike), `universe.ts` (uuid to element
  lookup), `Assets.ts`, `Importer.ts` and `Exporter.ts` (level data in and out), `Stats.ts`,
  `window.ts`, and `src/core/input/` (keyboard, mouse, gamepad).
- `src/entities/Entity.ts` and `src/entities/Element.ts`: base classes. Also `src/entities/camera.ts`
  (with the follow settings, whose three-free maths is in `src/entities/cameraFollow.ts`, and
  `camera.shake()`, whose maths is in `src/entities/cameraShake.ts`),
  `src/entities/base/` (Box, Sphere, Plane, Sprite, Label and other primitives) and
  `src/entities/animations/`.
- `src/physics/index.ts`: main-thread physics facade. `src/physics/messages.ts`: message names.
  `src/physics/constants.ts`, `src/physics/utils.ts`, `src/physics/hitbox.ts`: collider constants
  and helpers.
- `src/physics/worker/index.ts`: message switch running inside the worker. Also
  `src/physics/worker/world.ts`, `elements.ts`, `vehicles.ts`, `player.ts`, `effects.ts`,
  `triggers.ts` and `src/physics/worker/lib/` in the same folder. `triggers.ts` holds trigger areas:
  they live outside the dynamics world (never added to it, so no manifolds, no response, no
  `ELEMENT.COLLISION`), and once per tick `World.calculateTriggers` runs `contactTest` per trigger and
  sends `ELEMENT.TRIGGER.ENTER` / `LEAVE` for the difference. With no trigger it runs no test.
- `src/runner/GameRunner.ts` and `src/router/Router.ts`: level registry, lifecycle and
  hash-based routing.
- `src/state/`: `mage.state`, the game state store. `index.ts` is the `State` singleton (immutable
  `{ game, level }` tree, subscriptions, `batch`, `hydrate`, restore and autosave), `paths.ts` and
  `validate.ts` (path parsing, JSON-safe check and freeze), `history.ts` (undo/redo of roots) and
  `saves.ts` (save slots over a storage adapter, `localStorage` by default).
- `src/analytics/index.ts`: the public `analytics` export (`mage.analytics`). `track(name, properties)` checks
  names (1 to 50 characters, not starting `mage.`) and properties (at most 10; finite numbers, text cut to 100,
  yes/no; one console warning in total for dropped values) and never throws. `setReceiver(fn | null)` is how the
  page running the game takes events (`{ name, properties, time, path }`); with none, nothing is sent or logged
  and the first 100 events are held for the next receiver. `GameRunner` calls its `_level*` hooks
  (`level_started`, `level_restarted`, `level_left`, with play seconds that leave out pause and hidden-tab time);
  analytics never imports `GameRunner`. `level_left` goes out before the new level is created, so `track` calls in
  its `onCreate` carry the new path.
- `src/ui/`: inferno-based UI components, such as the loading screen and labels. `UI.isLoadingScreenVisible()` reports whether the loading screen is requested.
- `src/ui/hud/`: the public `UI` export, a DOM HUD layer (`.mage-hud` root inside
  `Config.container()`) of button, label and input widgets driven through `HudElement` handles
  (`index.ts`, `HudElement.ts`, `anchors.ts`, `styles.ts`). Built per level from
  `Config.ui(path).hud` and cleared on dispose; has an edit mode used by the editor. It also holds
  entity labels (`labels.ts`): `Entity.setLabel` creates a DOM label in a `.mage-labels` layer
  (first child of `.mage-hud`) that `UI.updateLabels(camera)` projects every frame. Buttons and labels
  also report `press`/`release` (shared pointer and keyboard sources, released on leave, cancel, hide,
  remove, blur, hidden document and edit mode) and answer `isPressed()`. A definition's `showOn`
  (`all`, `touch`, `no-touch`; unknown means `all`) is applied in `applyVisibility()`; edit mode
  ignores it. `device.ts` holds it, and `UI.isTouchDevice()` is `matchMedia("(pointer: coarse)")`
  read on demand. `UI.clear()` drops held
  state without calling `release` handlers.
- `src/ui/hud/fonts.ts`: the public `Fonts` singleton. `Router.start` calls `Fonts.start()` right after
  `Config.setConfig`; it loads every `config.fonts` entry (`{ "<Name>": { path } }`, project-wide, resolved
  against `MAGE_ASSETS_BASE_URL`) as a `FontFace` (weight `1 1000`) and adds it to `document.fonts` only
  if `load()` succeeds within 3000 ms. A failure is a `console.warn`, never a rejection.
  `Router.startLevel` waits for `Assets.load` and `Fonts.whenReady()` before `GameRunner.start`, so no
  HUD element or label exists before the fonts settle. `ui.hud.font` (a ready CSS value) is set by
  `loadHUD` as a class and the `--mage-hud-font` variable on the `.mage-hud` root; `styles.ts` applies it
  to the root, `button`, `input` and `.mage-label`, and inline `font-family` still wins.
- `src/scripts/`: `BaseScript.ts`, `StaticScript.ts`, `Scripts.ts` and `src/scripts/builtin/`.
- `src/lights/`, `src/materials/`, `src/models/`, `src/images/`, `src/audio/`, `src/video/`,
  `src/loaders/`, `src/controls/`: asset managers and feature modules.
- `src/lights/SunLight.ts` and `src/lights/sunShadow.ts`: the sun's shadow square. `sunShadow.ts` is
  three-free maths (normalisers, the shadow camera basis from the light-to-target direction, snapping to
  whole shadow pixels, the camera centre half an area ahead). A sun can save `shadowFollow`
  (`{ mode: "none" | "camera" | "entity", target }`, the entity by uuid), `shadowArea` (width of the
  square in world units) and `shadowSoftness` (0 to 1, radius = softness * 4). Missing fields mean an
  existing sun: `toJSON` leaves the keys out, the frustum stays `far / 2` and three's own
  `updateMatrices` runs. Only a followed sun gets an instance `shadow.updateMatrices` override, so the
  square is worked out when three draws the shadow map and never moves the light, its target or its
  intensity. `Lights.setShadowFocus(getter | null)` (never saved, cleared by `Lights.dispose()`)
  replaces the camera-mode centre. `addHelpers` draws the covered square as an outline (`shadowHelper`,
  a `LineLoop` whose four corners are rewritten in place by `update`), hidden until
  `setShadowOutlineVisible(true)` and never drawn while Cast Shadow is off. Its corners are the square
  slid along the sun's rays onto the horizontal plane through its centre (the square facing the sun when
  the direction's |y| < 0.2). `getShadowFrame` (centre, shadow camera position, basis) is shared by the
  outline, `updateShadowMatrices` and `isInShadowArea(box)`, which is false only for a box wholly outside
  the square, near and far. `dispose` removes the outline and frees its geometry and material.
- `src/audio/`: `Audio.ts` owns the AudioContext, the master gain (default 1), the buffer map and
  `setEditMode` (no sound starts while on). `sound.ts` (with `ambientSound.ts` and
  `directionalSound.ts`) plays through "voices": one source node and gain per playing copy
  (a source node starts once and cannot pause, so a pause records the position and a resume
  makes a new source). Graph: source, voice gain, (panner), the sound's `volumeNode`, master.
  Up to 8 copies per sound in `mode: "overlap"`; `play`, `pause`, `stop` and `setVolume` act on
  every copy. The sound's own volume (default 1, 0 to 1) lives in `Sound.volume`.
  Before the player's first tap `Audio.isBlocked()` is true (context not running, not suspended by the
  game's pause, no `navigator.userActivation.hasBeenActive`): a one-shot play is skipped silently and a
  looping play is remembered in `Audio.pendingPlays` (one per sound; `stop`, `pause` and `dispose` forget
  it). Capture-phase `window` listeners (`UNLOCK_EVENTS`, added once with the context) resume the context,
  and remembered plays start when it runs (`flushPendingPlays`). `GameRunner` pauses audio through
  `Audio.suspend()` / `Audio.resume()`, which keep `gameSuspended` so a tap doesn't undo the pause;
  `Audio.dispose()` and `reset()` clear the remembered plays.
- `src/fx/`: materials (water, ocean, mirror), scenery (sky, skybox), shaders, particles,
  post-processing.
- `src/fx/particles/`: `Particles.ts` owns the effects (`PARTICLES` presets) and steps them once a frame
  from `Level.render`. Every effect has `play({ position }?)` (`position` in world space; without it,
  the effect's own place) and `stop()`. `Burst.ts` (preset `"burst"`) shows short bursts of pieces
  through one `InstancedMesh` with one material, added straight to the THREE scene so moving the effect
  leaves live pieces alone. Its maths is in `burstSimulation.ts` (no three import, injectable random). A
  burst moves only through `Burst.step`, which `Particles.update` calls; `update` is left to `Universe`,
  so pieces never run twice, and they freeze with the game. `stop()` lets live pieces finish; dispose,
  and `Particles.dispose` on a level change, free the mesh, geometry and material.
- `src/lib/`: shared helpers (math, uuid, colour, easing, feature detection, URL and query).
- `src/env.ts`: reads engine settings such as `MAGE_ASSETS_BASE_URL` from the host page.
- `config/index.js` and `config/rollup.main.js`: rollup configuration; the build output goes
  to the gitignored `dist/mage.js`.
- `scripts/verify-compound-colliders.js`, `scripts/verify-hull-colliders.js`, `scripts/verify-player-collider.js` and `scripts/verify-triggers.js`: collider and trigger checks on the real Ammo build (`npm run verify:physics`).
- `__mocks__/`, `jest.config.js`, `babel.config.js`, `eslint.config.js`: tooling. `tsconfig.json`
  (typecheck, `npm run typecheck`) and `tsconfig.build.json` (declaration output to the gitignored `dist/types`,
  run by `npm run build` after rollup; `scripts/copy-declarations.js` copies hand-written sibling
  `.d.ts` files into it, and `dts-bundle-generator` with `tsconfig.bundle.json` merges it into the
  published `dist/mage.d.ts`) configure TypeScript; `src/types/` holds ambient declarations.
  `scripts/list-exports.js` prints the exported names of `dist/mage.js`, compared against
  `scripts/exports.baseline.txt`.
- `dist/ammo.js`: vendored Ammo.js, loaded by the physics worker.
- `examples/`: runnable demos.

## Data and control flow

1. A host registers levels with `Router.on(route, LevelClass)`, which calls
   `GameRunner.register`.
2. A hash change (or `Router.goTo`) leads `Router` to ask `GameRunner.start(path, options)` for
   the level. Any running level is disposed first (`Level.dispose`).
3. `GameRunner` instantiates the level class, then builds the HUD with
   `UI.loadHUD(Config.ui(path).hud)` (even when `Config.ui().enabled` is false);
   `disposeCurrentLevel` calls `UI.clear()`. It waits for `Physics.waitForState(READY)`, then calls
   `prepareScene()` and `init()` on the level.
4. `Level.init` calls `Physics.init()`, which spawns the worker, posts `physics:load:ammo` and
   polls until the worker reports ready. Physics can be turned off through `Config.physics()`.
5. `GameRunner` imports level data via `Importer.importLevelSnapshot` (from `Config`), then
   calls `onStart` and resolves with the level.
6. Each frame, `Level.render` (scheduled with `requestAnimationFrame`) runs
   `Scene.updateCameraFollow()`, which moves the scene camera towards its follow target unless
   orbit, fly, first or third person controls are active and then adds the camera shake (`Camera.applyShake`,
   a displacement of the drawn view only), then `Instancing.update()` when
   instancing is enabled. It draws, takes the shake off again (`Scene.endCameraShake()`, so the camera's position is never
   a shaken one for anything else), and only then updates particles, scene, entity labels
   (`UI.updateLabels`), assets, controls, stats and input. Following first means the camera sees
   where scripts and physics left the target.
7. Entities that have colliders send `physics:add:*` messages to the worker. The worker steps
   the Ammo world and posts `physics:update` and collision messages back; `Physics` is an
   `EventDispatcher`, and `Scene` listens for `PHYSICS_EVENTS.UPDATE` to move bodies.
8. `GameRunner.pause()` sets a paused flag on `GameRunner` and the level (`Level.render` keeps
   drawing but skips updates, controls and assets, and passes 0 to the camera follow and shake so they
   hold), posts `physics:pause` through `Physics.pause()`, pauses tweens, suspends audio and
   input, then calls `onPause` on the level and `Universe`; `resume()` reverses it.
   `GameRunner.restart()` defers (`setTimeout 0`) a dispose of the current level and a `start` of
   the same path and options, and concurrent calls share one promise.
   Entity movements (`goTo`, `rotateTo`, `scaleTo`, `fadeTo`) are `startTween` handles kept one per
   kind in `Entity.movements`: a newer movement of the same kind, or `dispose()`, stops the older
   one (no more updates, `onComplete` never runs, its promise resolves). `onComplete` runs only on
   a real finish; non-positive or non-finite times become 1 ms.
9. The state level boundary: `Router.start` calls `State._start(Config.state(null))` once, after
   `Config.setConfig` and before the first `startLevel`, which sets the history limit and runs the
   optional restore (`persist.slot`). `GameRunner.createNewLevel` calls `State._beginLevel()` right
   before `new classname(...)`, so subscriptions made from `onCreate` on belong to the level.
   `disposeCurrentLevel` runs `running.dispose()` (so `onDispose` still sees `level`), then
   `State._endLevel()` (drops the level's subscriptions), `State._resetLevel()` (`level` back to
   `{}`) and `State.history.clear()`. `game` is untouched, also across `restart()`.
10. Readings from the player body and from every body. `handlePlayerUpdate` reports `grounded` from
   the dispatcher's contact manifolds that include the player: a contact within 0.02 whose normal
   (oriented from the contact towards the player) points up. A wall touch or a ceiling does not
   count, and `grounded` stays false from the tick a jump is applied until the player has left the
   ground. Player state keys `stopAtWalls` (drops the sideways speed into a wall, also one just
   ahead, found by short rays), `jumpSetsVelocity` (a jump sets the vertical speed instead of
   adding an impulse) and `jumpCut: { above, factor }` (one-time, cleared after use, applied after
   the jump of the same tick) arrive through `Physics.updateBodyState`. Every moving body's update
   message carries `linearVelocity` (box, sphere, model, compound, player, vehicle chassis);
   `Physics.handleBodyUpdate` stores it on the element, also when `applyPhysicsUpdate` is false,
   and `Element.getLinearVelocity` returns it. `scripts/verify-player-collider.js` checks these on
   the real Ammo build.
11. Trigger areas on the main thread. An element whose physics options have `trigger: true`, physics
   enabled and a BOX, SPHERE or MODEL_SHAPE collider (no type means BOX) answers `isTrigger()`; with any
   other collider the option has no effect. `Physics.realizeSubtree` sends such an element as
   `ADD.TRIGGER` (`shapes` built by `buildCompoundShapes` in the trigger's own world frame, `ignore` the
   uuids of its solid ancestors) and never as a body, whatever its parent: a trigger is always its own
   root, it adds no leaf to a parent's compound, and it is left out of the parent's measured size (the
   `excluded` sets, also for PLAYER and SPHERE). Solid elements under a trigger skip it and join the
   nearest solid ancestor's body. `mass`, `kinematic` and `collisionEvents` stay in the options but are
   not used, and the position, velocity, impulse, reset and body-state calls send nothing for a
   trigger. Once per `physics:update`, `Physics.syncTriggers` compares each trigger's world
   position and rotation with what it last sent and sends `TRIGGER_TRANSFORM` when they changed (so
   scripts, animations, parents and physics-driven parents all move it); a changed scale, of the trigger
   or an ancestor, rebuilds it through `refreshOwningBody`. Internal dispose-then-rebuild paths send
   `ELEMENT.DISPOSE` with `reason: "rebuild"` so the worker keeps who is inside; `Element.dispose()` sends
   `"destroy"` (no leave events) and `Element.disablePhysics()` `"disable"` (leaves for everything
   inside), and rebuilds what the element belonged to. A compound member moved by a script is
   remembered in `Physics.movedMembers`, so destroying it still sends a dispose and the worker can
   report its leave. The worker's `DISPATCH` for `ELEMENT.TRIGGER.ENTER`/`LEAVE` becomes
   `{ other, otherUuid }` on the trigger element (`other` is `null` when the visitor was destroyed). Those
   events are held while a level starts: `GameRunner.start` calls `Physics.holdTriggerEvents()` before
   `init()` and `Physics.releaseTriggerEvents()` right after `onStart()`, which delivers them in order
   (scripts add their listeners in `onStart()`); `Physics.dispose()` drops what is still held.
12. Disposing a level calls `Physics.dispose()`, which sends `physics:terminate` and moves the
   state to TERMINATING.

## Boundaries and invariants

- The main thread never touches Ammo directly. All physics traffic goes through the message
  names in `src/physics/messages.ts`; a new message must be handled in
  `src/physics/worker/index.ts`.
- Worker code is imported with the `worker:` prefix (`worker:./worker`), resolved by rollup's
  web-worker loader. Jest maps it to `__mocks__/workerStub.js`.
- `src/index.ts` is the public surface. Removing or renaming an export is a breaking change.
- `Scene.add` avoids duplicate entries per element and per body uuid; keep that when changing
  how elements are registered.
- `Universe` keys elements by body uuid; `Scene.add` and `Scene.remove` keep it in sync.
- Only one level runs at a time (`GameRunner.running`).
- `src/state/saves.ts` reaches `GameRunner` only at call time, because `state/index` and
  `GameRunner` import each other; keep it that way and don't read `State` at module top level.
- The bundle is a build artefact and is gitignored; `dist/ammo.js` is tracked.

## Cross-repo context

The Mage Studio editor consumes this package. It uses the exports of `src/index.ts`, including
helpers such as `ConvexGeometry` and the line classes for drawing collider shapes, and it
imports and exports level data through `Importer` and `Exporter`. Changes to the exported API or
to the level data format therefore affect the editor and games built with the engine. The
documentation site describes the public API.
