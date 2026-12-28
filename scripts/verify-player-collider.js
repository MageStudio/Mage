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
const { addBox } = require("../src/physics/worker/elements");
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

    results.forEach(([name, pass, detail]) =>
        console.log(`${pass ? "PASS" : "FAIL"}  ${name}  — ${detail}`),
    );
    const failed = results.filter(([, pass]) => !pass).length;
    console.log(`\n${results.length - failed}/${results.length} checks passed`);
    process.exit(failed ? 1 : 0);
});
