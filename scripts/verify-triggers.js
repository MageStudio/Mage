/* global require, __dirname, process */
//
// Real-physics checks for trigger areas (worker/triggers.ts), on the vendored Ammo build.
//
//   S1  a player walking through a trigger ends exactly where the same run without it does
//   S2  staying inside for 2 simulated seconds: one enter, no leave; walking out: one leave
//   S5  a trigger moved onto a standing player: one enter
//   S6  disposing the visitor while inside: one leave, later steps don't throw
//   plus: trigger shapes, visitor kinds, compound children, ignore list, dispose reasons
//
// Run with:  node scripts/verify-triggers.js
// (Ammo is required before @babel/register, see verify-compound-colliders.js.)

const path = require("path");

global.self = global;
const dispatched = [];
global.postMessage = msg => dispatched.push(msg);

const ammoFactory = require(path.resolve(__dirname, "../dist/ammo.js"));

require("@babel/register")({
    extensions: [".js", ".ts"],
    ignore: [/node_modules/, /dist[\\/]ammo\.js$/],
});

const world = require("../src/physics/worker/world").default;
const elements = require("../src/physics/worker/elements");
const triggers = require("../src/physics/worker/triggers");
const { addPlayer, handlePlayerUpdate } = require("../src/physics/worker/player");
const { PHYSICS_EVENTS } = require("../src/physics/messages");
const { COLLIDER_TYPES, TYPES } = require("../src/physics/constants");

const Q = { x: 0, y: 0, z: 0, w: 1 };
const DT = 1 / 60;

const results = [];
const check = (name, pass, detail) => {
    results.push({ name, pass });
    console.log(`${pass ? "PASS" : "FAIL"}  ${name}  - ${detail}`);
};

const resetWorld = () => {
    triggers.terminateTriggers();
    // Free the previous world, or repeated resets run the Ammo heap out of memory.
    if (world.dynamicsWorld) {
        [
            world.dynamicsWorld,
            world.solver,
            world.broadphase,
            world.dispatcher,
            world.collisionConfiguration,
        ].forEach(obj => Ammo.destroy(obj));
    }
    dispatched.length = 0;
    world.elements = {};
    world.initialised = false;
    world.init({ gravity: { x: 0, y: -30, z: 0 }, fixedTimeStep: 1 / 120, maxSubSteps: 5 });
};

// Same order as World.simulate: step, element updates, collisions, triggers.
const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
        world.stepSimulation(DT);
        Object.keys(world.elements).forEach(uuid => {
            const element = world.getElement(uuid);
            if (element.type === TYPES.PLAYER) handlePlayerUpdate(element, DT);
        });
        world.calculateCollisions();
        world.calculateTriggers();
    }
};

const events = (name, trigger = "t") =>
    dispatched.filter(
        m =>
            m.event === PHYSICS_EVENTS.DISPATCH &&
            m.eventName === name &&
            (trigger === null || m.uuid === trigger),
    );
const enters = (trigger, other) =>
    events(PHYSICS_EVENTS.ELEMENT.TRIGGER.ENTER, trigger).filter(
        m => !other || m.eventData.otherUuid === other,
    ).length;
const leaves = (trigger, other) =>
    events(PHYSICS_EVENTS.ELEMENT.TRIGGER.LEAVE, trigger).filter(
        m => !other || m.eventData.otherUuid === other,
    ).length;

const state = uuid => {
    const body = world.getElement(uuid).body;
    const tr = new Ammo.btTransform();
    body.getMotionState().getWorldTransform(tr);
    const o = tr.getOrigin();
    const v = body.getLinearVelocity();
    const out = { x: o.x(), y: o.y(), z: o.z(), vx: v.x(), vy: v.y(), vz: v.z() };
    Ammo.destroy(tr);
    return out;
};

const addFloor = () =>
    elements.addBox({
        uuid: "floor",
        width: 100,
        height: 1,
        length: 100,
        position: { x: 0, y: -0.5, z: 0 },
        quaternion: Q,
    });

const addTestPlayer = (x = 0) =>
    addPlayer({
        uuid: "player",
        width: 1,
        height: 2,
        position: { x, y: 1.05, z: 0 },
        mass: 80,
        friction: 0.5,
    });

const boxTrigger = (extra = {}) => ({
    uuid: "t",
    position: { x: 5, y: 1, z: 0 },
    quaternion: Q,
    ignore: [],
    shapes: [
        {
            childUuid: "t",
            colliderType: COLLIDER_TYPES.BOX,
            width: 2,
            height: 4,
            length: 4,
            localPosition: { x: 0, y: 0, z: 0 },
            localQuaternion: Q,
        },
    ],
    ...extra,
});

const walkRight = () => {
    world.getElement("player").state = {
        movement: { right: false, left: false, forward: true, backwards: false },
        cameraDirection: { x: 1, y: 0, z: 0 },
        speed: 4,
    };
};
const stand = () => {
    world.getElement("player").state = {};
};

ammoFactory().then(A => {
    global.Ammo = A;

    // S1: with and without a trigger on the path
    const walk = withTrigger => {
        resetWorld();
        addFloor();
        addTestPlayer(0);
        if (withTrigger) triggers.addTrigger(boxTrigger());
        walkRight();
        tick(180);
        return { s: state("player"), enter: enters("t"), leave: leaves("t") };
    };
    const plain = walk(false);
    const through = walk(true);
    const diff = Math.max(
        ...["x", "y", "z", "vx", "vy", "vz"].map(k => Math.abs(plain.s[k] - through.s[k])),
    );
    check(
        "S1 walking through a trigger changes nothing",
        diff <= 0.001 && through.enter === 1 && through.leave === 1 && plain.s.x > 7,
        `max diff=${diff.toExponential(2)}, enters=${through.enter}, leaves=${through.leave}, x=${plain.s.x.toFixed(2)}`,
    );

    // S2: stay inside 2 s, then walk out
    resetWorld();
    addFloor();
    addTestPlayer(5);
    triggers.addTrigger(boxTrigger());
    stand();
    tick(120);
    const e2 = enters("t");
    const l2 = leaves("t");
    walkRight();
    tick(120);
    check(
        "S2 one enter while staying, one leave on exit",
        e2 === 1 && l2 === 0 && enters("t") === 1 && leaves("t") === 1,
        `stay: enters=${e2} leaves=${l2}; after exit: enters=${enters("t")} leaves=${leaves("t")}`,
    );

    // S5: trigger moved onto a standing player
    resetWorld();
    addFloor();
    addTestPlayer(0);
    triggers.addTrigger(boxTrigger());
    stand();
    tick(30);
    triggers.setTriggerTransform({ uuid: "t", position: { x: 0, y: 1, z: 0 }, quaternion: Q });
    tick(60);
    check(
        "S5 moved trigger gives one enter",
        enters("t") === 1 && leaves("t") === 0,
        `enters=${enters("t")}`,
    );

    // S6: dispose the visitor while inside
    resetWorld();
    addFloor();
    addTestPlayer(5);
    triggers.addTrigger(boxTrigger());
    stand();
    tick(30);
    world.disposeBody({ uuid: "player" });
    let threw = false;
    try {
        tick(30);
    } catch (e) {
        threw = true;
        console.error(e);
    }
    check(
        "S6 disposing the visitor gives one leave",
        !threw && leaves("t") === 1,
        `leaves=${leaves("t")} threw=${threw}`,
    );

    // Visitor kinds and non-visitors
    resetWorld();
    const box = (uuid, x, extra = {}) =>
        elements.addBox({
            uuid,
            width: 0.5,
            height: 0.5,
            length: 0.5,
            position: { x, y: 1, z: 0 },
            quaternion: Q,
            ...extra,
        });
    box("dyn", 4.6, { mass: 1 });
    box("kin", 5, { kinematic: true });
    box("static", 5.4);
    box("scripted", 5.2);
    box("ignored", 4.8, { mass: 1 });
    elements.setPosition({ uuid: "scripted", position: { x: 5.2, y: 1, z: 0 } });
    triggers.addTrigger(boxTrigger({ ignore: ["ignored"] }));
    world.getDynamicsWorld().setGravity(new Ammo.btVector3(0, 0, 0));
    tick(5);
    check(
        "visitors: dynamic, kinematic and moved count; static and ignored don't",
        enters("t", "dyn") === 1 &&
            enters("t", "kin") === 1 &&
            enters("t", "scripted") === 1 &&
            enters("t", "static") === 0 &&
            enters("t", "ignored") === 0,
        `dyn=${enters("t", "dyn")} kin=${enters("t", "kin")} scripted=${enters("t", "scripted")} static=${enters("t", "static")} ignored=${enters("t", "ignored")}`,
    );
    check(
        "no collision or update message is sent for a trigger",
        dispatched.filter(
            m =>
                m.uuid === "t" &&
                (m.eventName === PHYSICS_EVENTS.ELEMENT.COLLISION ||
                    m.event === PHYSICS_EVENTS.ELEMENT.UPDATE),
        ).length === 0,
        "none sent",
    );

    // Trigger shapes: sphere and model shape, with a visitor fully inside
    [
        ["SPHERE", { colliderType: COLLIDER_TYPES.SPHERE, radius: 6 }],
        [
            "MODEL_SHAPE",
            {
                colliderType: COLLIDER_TYPES.MODEL_SHAPE,
                points: [
                    -6, -6, -6, 6, -6, -6, -6, 6, -6, -6, -6, 6, 6, 6, 6, 6, 6, -6, 6, -6, 6, -6, 6,
                    6,
                ],
            },
        ],
        ["BOX (large)", { colliderType: COLLIDER_TYPES.BOX, width: 12, height: 12, length: 12 }],
    ].forEach(([name, shape]) => {
        resetWorld();
        world.getDynamicsWorld().setGravity(new Ammo.btVector3(0, 0, 0));
        box("small", 0, { mass: 1 });
        triggers.addTrigger({
            uuid: "t",
            position: { x: 0, y: 1, z: 0 },
            quaternion: Q,
            shapes: [
                {
                    childUuid: "t",
                    localPosition: { x: 0, y: 0, z: 0 },
                    localQuaternion: Q,
                    ...shape,
                },
            ],
        });
        tick(3);
        check(
            `${name} trigger, visitor fully inside`,
            enters("t", "small") === 1,
            `enters=${enters("t", "small")}`,
        );
    });

    // Compound visitors
    resetWorld();
    world.getDynamicsWorld().setGravity(new Ammo.btVector3(0, 0, 0));
    const compoundShapes = [
        {
            childUuid: "c",
            colliderType: COLLIDER_TYPES.BOX,
            width: 1,
            height: 1,
            length: 1,
            localPosition: { x: 0, y: 0, z: 0 },
            localQuaternion: Q,
        },
        {
            childUuid: "c1",
            colliderType: COLLIDER_TYPES.BOX,
            width: 1,
            height: 1,
            length: 1,
            localPosition: { x: 5, y: 0, z: 0 },
            localQuaternion: Q,
        },
        {
            childUuid: "c2",
            colliderType: COLLIDER_TYPES.BOX,
            width: 1,
            height: 1,
            length: 1,
            localPosition: { x: -5, y: 0, z: 0 },
            localQuaternion: Q,
        },
    ];
    elements.addCompound({
        uuid: "c",
        position: { x: 0, y: 1, z: 0 },
        quaternion: Q,
        mass: 0,
        shapes: compoundShapes,
    });
    triggers.addTrigger(boxTrigger({ position: { x: 5, y: 1, z: 0 } }));
    tick(3);
    check("static compound, nothing moved: no visitor", enters("t") === 0, `enters=${enters("t")}`);
    elements.setChildTransform({
        uuid: "c",
        children: [{ uuid: "c1", localPosition: { x: 5, y: 0, z: 0 }, localQuaternion: Q }],
    });
    tick(3);
    check(
        "static compound, moved child overlapping: child uuid reported",
        enters("t", "c1") === 1 && enters("t") === 1,
        `c1=${enters("t", "c1")} total=${enters("t")}`,
    );

    // Dispose reasons
    const disposeScenario = (what, reason, readd) => {
        resetWorld();
        world.getDynamicsWorld().setGravity(new Ammo.btVector3(0, 0, 0));
        box("v", 5, { mass: 1 });
        triggers.addTrigger(boxTrigger());
        tick(3);
        dispatched.length = 0;
        if (what === "trigger") {
            world.disposeBody({ uuid: "t", reason });
            tick(2);
            if (readd)
                triggers.addTrigger(
                    boxTrigger(readd === "away" ? { position: { x: 50, y: 1, z: 0 } } : {}),
                );
        } else {
            world.disposeBody({ uuid: "v", reason });
            tick(2);
            if (readd) box("v", readd === "away" ? 50 : 5, { mass: 1 });
        }
        tick(3);
        return leaves("t") + enters("t") * 100;
    };
    const expectations = [
        ["trigger", "destroy", false, 0],
        ["trigger", "disable", false, 1],
        ["visitor", "destroy", false, 1],
        ["visitor", "disable", false, 1],
        ["trigger", "rebuild", "same", 0],
        ["trigger", "rebuild", "away", 1],
        ["visitor", "rebuild", "same", 0],
        ["visitor", "rebuild", "away", 1],
    ];
    expectations.forEach(([what, reason, readd, want]) => {
        const got = disposeScenario(what, reason, readd);
        check(
            `dispose ${what} ${reason}${readd ? ` then re-add (${readd})` : ""}`,
            got === want,
            `leaves+100*enters=${got}, expected ${want}`,
        );
    });

    // Frees everything it made
    resetWorld();
    triggers.addTrigger(boxTrigger());
    tick(2);
    let ok = true;
    try {
        world.disposeBody({ uuid: "t" });
        tick(2);
        triggers.terminateTriggers();
    } catch (e) {
        ok = false;
        console.error(e);
    }
    check("dispose a trigger, then step", ok, "no throw");

    const failed = results.filter(r => !r.pass);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    process.exit(failed.length ? 1 : 0);
});
