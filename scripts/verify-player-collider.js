/* global require, __dirname, process */
//
// Real-physics check for the PLAYER collider, on the vendored Ammo build
// (dist/ammo.js): a player must come to rest with its feet on the floor.
//
// Run with:  node scripts/verify-player-collider.js
// (See verify-hull-colliders.js for why Ammo is required before @babel/register.)

const path = require("path");

// Globals the worker modules expect (they run in a WebWorker at runtime).
global.self = global;
const dispatched = [];
global.postMessage = msg => dispatched.push(msg);

const ammoFactory = require(path.resolve(__dirname, "../dist/ammo.js"));

require("@babel/register")({
    extensions: [".js", ".ts"],
    ignore: [/node_modules/, /dist[\\/]ammo\.js$/],
});

const world = require("../src/physics/worker/world").default;
const { addBox, setPosition, handleElementUpdate } = require("../src/physics/worker/elements");
const { addPlayer, handlePlayerUpdate } = require("../src/physics/worker/player");

const DT = 1 / 60;
const STEPS = 180;
const TOLERANCE = 0.06;
const IDENTITY_Q = { x: 0, y: 0, z: 0, w: 1 };

// Drops a player on a floor whose top is y = 0 and returns the height of its feet at rest.
const restingFeet = ({ width, height, originOffset, floor = true }) => {
    dispatched.length = 0;
    world.elements = {};
    world.initialised = false;
    world.init({ gravity: { x: 0, y: -30, z: 0 }, fixedTimeStep: 1 / 120, maxSubSteps: 5 });

    if (floor) {
        addBox({
            uuid: "floor",
            width: 20,
            height: 1,
            length: 20,
            position: { x: 0, y: -0.5, z: 0 },
            quaternion: IDENTITY_Q,
            mass: 0,
            friction: 1,
        });
    }
    addPlayer({
        uuid: "player",
        width,
        height,
        position: { x: 0, y: 3, z: 0 },
        mass: 1,
        friction: 1,
        originOffset,
    });

    const player = world.getElement("player");
    for (let i = 0; i < STEPS; i++) {
        world.stepSimulation(DT);
        handlePlayerUpdate(player, DT);
    }

    // What the main thread receives: the position of the model's origin.
    const { position } = dispatched.filter(({ uuid }) => uuid === "player").pop();
    return position.y + (originOffset ? originOffset.y : 0) - height / 2;
};

// --- Readings and behaviours of the player body (grounded, walls, jumps) -------------------

const CATCH_UP_FRAMES = 12;

// The length of one tick, as passed to the physics step and to the player update.
let tickDt = DT;

const initWorld = (fixedTimeStep = 1 / 120, dt = DT) => {
    tickDt = dt;
    // Free the previous world: every case builds its own, and the Ammo heap is finite.
    if (world.dynamicsWorld) {
        [
            world.dynamicsWorld,
            world.solver,
            world.broadphase,
            world.dispatcher,
            world.collisionConfiguration,
        ].forEach(object => Ammo.destroy(object));
    }
    dispatched.length = 0;
    world.elements = {};
    world.initialised = false;
    world.init({ gravity: { x: 0, y: -30, z: 0 }, fixedTimeStep, maxSubSteps: 5 });
};

const box = (uuid, [x, y, z], [width, height, length], mass = 0, kinematic = false) =>
    addBox({
        uuid,
        width,
        height,
        length,
        position: { x, y, z },
        quaternion: IDENTITY_Q,
        mass,
        friction: 1,
        kinematic,
    });

const player = (position, state = {}, [width, height] = [0.8, 1.8]) => {
    addPlayer({ uuid: "player", width, height, position, mass: 1, friction: 1 });
    world.updateBodyState({ uuid: "player", state });
};

// One frame: step, then the player update. Returns what the main thread would receive.
const frame = () => {
    world.stepSimulation(tickDt);
    handlePlayerUpdate(world.getElement("player"), tickDt);
    return dispatched.filter(({ uuid }) => uuid === "player").pop();
};

const feetOf = message => message.position.y - 0.9;

const FLOOR = () => box("floor", [0, -0.5, 0], [20, 1, 20]);
const JUMP = { jump: true, jumpSpeed: 13, jumpSetsVelocity: true };

const settle = (frames = 90) => {
    let message;
    for (let i = 0; i < frames; i++) message = frame();
    return message;
};

const groundedOnStatic = () => {
    initWorld();
    FLOOR();
    player({ x: 0, y: 3, z: 0 });
    return settle().grounded === true;
};

// A jump from the floor: no "grounded" in the air (highest point included), true after landing.
const jumpReadings = () => {
    initWorld();
    FLOOR();
    player({ x: 0, y: 1, z: 0 });
    settle(60);
    world.updateBodyState({ uuid: "player", state: JUMP });
    const readings = [];
    for (let i = 0; i < 100; i++) {
        const message = frame();
        readings.push({
            feet: feetOf(message),
            grounded: message.grounded,
            vy: message.linearVelocity.y,
        });
    }
    const airborne = readings.filter(({ feet }) => feet > 0.1);
    const nearTop = readings.filter(({ vy, feet }) => Math.abs(vy) < 0.5 && feet > 0.1);
    return {
        firstTickFalse: readings[0].grounded === false,
        neverGroundedInAir: airborne.every(({ grounded }) => !grounded),
        sawHighestPoint: nearTop.length > 0,
        groundedAfterLanding: readings.at(-1).grounded === true,
        peak: Math.max(...readings.map(({ feet }) => feet)),
    };
};

// Standing on a kinematic platform that moves by `velocity` metres per second.
const onMovingPlatform = (velocity, catchUpFrames = 0) => {
    initWorld();
    const origin = { x: 0, y: -0.5, z: 0 };
    box("lift", [origin.x, origin.y, origin.z], [6, 1, 6], 0, true);
    player({ x: 0, y: 1, z: 0 });
    settle(60);
    let allGrounded = true;
    for (let i = 1; i <= 60; i++) {
        setPosition({
            uuid: "lift",
            position: {
                x: origin.x + velocity.x * DT * i,
                y: origin.y + velocity.y * DT * i,
                z: origin.z + velocity.z * DT * i,
            },
        });
        // A lift that drops away faster than gravity pulls leaves the player in the air for its
        // first frames; that is a true reading, so the check starts once the player has caught up.
        if (frame().grounded !== true && i > catchUpFrames) allGrounded = false;
    }
    return allGrounded;
};

// A wall tall enough to never be left (a very tall box makes Bullet ray tests lose precision): the player falls beside it, pushing into it or not.
const fallBeside = state => {
    initWorld();
    box("wall", [1.4, 100, 0], [1, 40, 6]);
    player({ x: 0.2, y: 100, z: 0 }, state);
    const start = feetOf(frame());
    let message;
    for (let i = 0; i < 30; i++) message = frame();
    return { fell: start - feetOf(message), message };
};

// S5 on awkward walls: how far a player falls in 0.5 s beside `wall` (a box spec, or none),
// pushing along `direction` (a unit vector in x/z) with or without stopAtWalls.
const FALL_TOLERANCE = 0.05;
const SIDE_CASES = [
    ["45 degree push", { direction: [Math.SQRT1_2, Math.SQRT1_2] }],
    ["60 degree push", { direction: [0.5, Math.sqrt(0.75)] }],
    [
        "platform 0.3 m thick",
        {
            wall: [
                [1.4, 99.8, 0],
                [1, 0.3, 6],
            ],
        },
    ],
    [
        "off-centre box, its face covering the axis (edge at z = -0.05)",
        {
            wall: [
                [1.4, 100, 0.25],
                [1, 40, 0.6],
            ],
        },
    ],
    // Box corners beside the axis: the round capsule meets the corner at an angle and must slide
    // past it, not stop at the front face.
    ...[0.02, 0.03, 0.05, 0.08, 0.12, 0.2, 0.24, 0.32, 0.36].map(edge => [
        `box corner off the axis (edge at z = ${edge}), slides past it`,
        {
            wall: [
                [1.4, 100, edge + 0.3],
                [1, 40, 0.6],
            ],
            passX: 1.9,
        },
    ]),
    [
        "box corner 0.12 m into the capsule (edge at z = 0.28)",
        {
            wall: [
                [1.4, 100, 0.58],
                [1, 40, 0.6],
            ],
        },
    ],
    [
        "box corner 0.24 m into the capsule (edge at z = 0.16)",
        {
            wall: [
                [1.4, 100, 0.46],
                [1, 40, 0.6],
            ],
        },
    ],
    ...[
        [[0.5, 0.5], 0.06],
        [[1.2, 2], 0.49],
    ].map(([size, edge]) => [
        `player ${size[0]} m wide and ${size[1]} m tall at a box corner (edge at z = ${edge})`,
        {
            size,
            wall: [
                [1.4, 96.4, edge + 0.3],
                [1, 10, 0.6],
            ],
            passX: 1.5,
        },
    ]),
    ["player 0.5 m wide and 0.5 m tall", { size: [0.5, 0.5], startX: 0.3 }],
    [
        // The box edge is at z = 0.39, so it overlaps the 0.4 radius by 1 cm: the capsule only
        // grazes its corner and must slide past, not stop at the front face.
        "grazed box corner (1 cm overlap), passes it",
        {
            wall: [
                [1.4, 100, 0.69],
                [1, 40, 0.6],
            ],
            passX: 1.9,
        },
    ],
    ["ticks of 1/120 with a fixed step of 1/60", { dt: 1 / 120, fixed: 1 / 60, startX: 0.33 }],
    ["ticks of 1/144 with a fixed step of 1/60", { dt: 1 / 144, fixed: 1 / 60, startX: 0.29 }],
];

const sideFall = (
    {
        wall = [
            [1.4, 100, 0],
            [1, 40, 6],
        ],
        direction = [1, 0],
        dt = DT,
        startX = 0.2,
        size,
        fixed = 1 / 120,
    },
    mode,
) => {
    initWorld(fixed, dt);
    if (mode !== "free") box("wall", wall[0], wall[1]);
    const push = {
        movement: { forward: true },
        cameraDirection: { x: direction[0], y: 0, z: direction[1] },
        speed: 5,
        stopAtWalls: mode === "stop",
        // (mode "held": the same push without stopAtWalls)
    };
    player({ x: startX, y: 100, z: 0 }, mode === "free" ? {} : push, size);
    const start = feetOf(frame());
    let message;
    const frames = Math.round(0.5 / dt);
    for (let i = 0; i < frames; i++) message = frame();
    return { fell: start - feetOf(message), x: message.position.x };
};

// Walking along the floor into a low step: how far the player gets in 1 s.
const walkIntoStep = (stepHeight, stopAtWalls) => {
    initWorld();
    FLOOR();
    box("step", [2.5, stepHeight / 2, 0], [1, stepHeight, 6]);
    player(
        { x: 0, y: 1, z: 0 },
        {
            movement: { forward: true },
            cameraDirection: { x: 1, y: 0, z: 0 },
            speed: 5,
            stopAtWalls,
        },
    );
    let message;
    for (let i = 0; i < 60; i++) message = frame();
    return message.position.x;
};

const wallChecks = () => {
    const push = {
        movement: { forward: true },
        cameraDirection: { x: 1, y: 0, z: 0 },
        speed: 5,
    };
    initWorld();
    player({ x: 0.2, y: 100, z: 0 }, {});
    const start = feetOf(frame());
    let message;
    for (let i = 0; i < 30; i++) message = frame();
    const free = start - feetOf(message);

    const stopped = fallBeside({ ...push, stopAtWalls: true });
    const held = fallBeside(push);

    // Moving away from the wall works at once.
    world.updateBodyState({
        uuid: "player",
        state: { cameraDirection: { x: -1, y: 0, z: 0 } },
    });
    const away = frame();
    return {
        free,
        stopped: stopped.fell,
        held: held.fell,
        groundedAtWall: stopped.message.grounded,
        awayVx: away.linearVelocity.x,
    };
};

// Peak height of a jump, with an optional short hop `tapAfter` frames in.
const peakOf = tapAfter => {
    initWorld();
    FLOOR();
    player({ x: 0, y: 1, z: 0 });
    settle(60);
    world.updateBodyState({ uuid: "player", state: JUMP });
    let peak = 0;
    for (let i = 0; i < 80; i++) {
        if (i === tapAfter) {
            world.updateBodyState({
                uuid: "player",
                state: { jumpCut: { above: 4, factor: 0.45 } },
            });
        }
        peak = Math.max(peak, feetOf(frame()));
    }
    return peak;
};

// The velocity an untouched falling box reports.
const fallingBoxVelocity = () => {
    initWorld();
    box("crate", [0, 50, 0], [1, 1, 1], 1);
    for (let i = 0; i < 30; i++) world.stepSimulation(DT);
    dispatched.length = 0;
    handleElementUpdate(world.getElement("crate"), DT);
    return dispatched.pop().linearVelocity;
};

const CASES = [
    ["platformer template player", { width: 0.8, height: 1.8 }],
    [
        "model with its origin at the feet",
        { width: 0.6, height: 1.7, originOffset: { x: 0, y: 0.85, z: 0 } },
    ],
    ["player as wide as it is tall", { width: 1, height: 1 }],
    ["player wider than it is tall", { width: 2, height: 1 }],
];

ammoFactory().then(Ammo => {
    global.Ammo = Ammo;

    const results = CASES.map(([name, options]) => {
        const feet = restingFeet(options);
        return [name, Math.abs(feet) < TOLERANCE, `feet at ${feet.toFixed(3)} (expect ~0)`];
    });
    const feet = restingFeet({ width: 0.8, height: 1.8, floor: false });
    results.push([
        "control (no floor) lets the player fall",
        feet < -10,
        `feet at ${feet.toFixed(1)}`,
    ]);

    const standing = groundedOnStatic();
    results.push(["grounded while standing on a static box", standing, `grounded ${standing}`]);

    const jump = jumpReadings();
    results.push([
        "grounded is false from the jump tick through the highest point, true after landing",
        jump.firstTickFalse &&
            jump.neverGroundedInAir &&
            jump.sawHighestPoint &&
            jump.groundedAfterLanding,
        JSON.stringify(jump),
    ]);

    [
        ["up", { x: 0, y: 2, z: 0 }],
        ["down", { x: 0, y: -2, z: 0 }],
        ["sideways", { x: 2, y: 0, z: 0 }],
    ].forEach(([name, velocity]) => {
        const ok = onMovingPlatform(velocity, velocity.y < 0 ? CATCH_UP_FRAMES : 0);
        results.push([
            `grounded on a platform moving ${name}`,
            ok,
            `grounded on every frame${velocity.y < 0 ? ` after the first ${CATCH_UP_FRAMES}` : ""}: ${ok}`,
        ]);
    });

    const wall = wallChecks();
    results.push([
        `stopAtWalls: falls like a player with no wall (${FALL_TOLERANCE * 100}%), not grounded, can move away`,
        Math.abs(wall.stopped - wall.free) / wall.free < FALL_TOLERANCE &&
            wall.groundedAtWall === false &&
            wall.held < wall.free * 0.5 &&
            wall.awayVx < -4.5,
        `free ${wall.free.toFixed(3)}, stopAtWalls ${wall.stopped.toFixed(3)}, ` +
            `without ${wall.held.toFixed(3)}, away vx ${wall.awayVx.toFixed(2)}`,
    ]);

    SIDE_CASES.forEach(([name, options]) => {
        // The control: a player free of walls, falling for the same time.
        const free = sideFall(options, "free").fell;
        const stopped = sideFall(options, "stop");
        const held = sideFall(options, "held").fell;
        const passed = options.passX === undefined || stopped.x > options.passX;
        results.push([
            `stopAtWalls, ${name}: falls like a player with no wall (${FALL_TOLERANCE * 100}%)`,
            Math.abs(stopped.fell - free) / free < FALL_TOLERANCE && passed,
            `free ${free.toFixed(3)}, stopAtWalls ${stopped.fell.toFixed(3)} ` +
                `(${(((stopped.fell - free) / free) * 100).toFixed(1)}%), without ${held.toFixed(3)}, x ${stopped.x.toFixed(2)}`,
        ]);
    });

    [0.15, 0.2].forEach(height => {
        const withStop = walkIntoStep(height, true);
        const without = walkIntoStep(height, false);
        results.push([
            `stopAtWalls does not block a ${height} m step more than plain movement`,
            withStop > without - 0.1,
            `x after 1 s: stopAtWalls ${withStop.toFixed(2)}, without ${without.toFixed(2)}`,
        ]);
    });

    const hold = peakOf(-1);
    const hop = peakOf(3);
    results.push([
        "short hop: a cut jump peaks clearly lower than a held one",
        hold > 2.5 && hop < hold * 0.6,
        `held ${hold.toFixed(2)}, hop ${hop.toFixed(2)}`,
    ]);

    const boxVelocity = fallingBoxVelocity();
    results.push([
        "a falling box reports its real velocity",
        boxVelocity.y < -5,
        `vy ${boxVelocity.y.toFixed(2)}`,
    ]);

    results.forEach(([name, pass, detail]) =>
        console.log(`${pass ? "PASS" : "FAIL"}  ${name}  — ${detail}`),
    );
    const failed = results.filter(([, pass]) => !pass).length;
    console.log(`\n${results.length - failed}/${results.length} checks passed`);
    process.exit(failed ? 1 : 0);
});
