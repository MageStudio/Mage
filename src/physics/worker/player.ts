import { createRigidBody } from "./elements";
import world from "./world";
import dispatcher from "./lib/dispatcher";

import { TYPES, DEFAULT_RIGIDBODY_STATE } from "../constants";

export const addPlayer = data => {
    const {
        uuid,
        width,
        height,
        position,
        mass,
        friction,
        originOffset = { x: 0, y: 0, z: 0 },
    } = data;

    // btCapsuleShape expects (radius, cylinderHeight) and adds a cap of `radius`
    // at each end, so the cylinder is the height left after both caps. The radius
    // stops at half the height so a wide player's capsule is never taller than it.
    const radius = Math.min(width, height) * 0.5;
    const capsule = new Ammo.btCapsuleShape(radius, height - 2 * radius);

    // Always create the player body upright (identity quaternion).
    // The visual rotation is driven by the control, not by physics.
    const uprightQuaternion = { x: 0, y: 0, z: 0, w: 1 };

    // Position the capsule at the model's AABB centre so it wraps the
    // visual mesh correctly.  originOffset is the vector from the model's
    // origin to its AABB centre — computed on the main thread where
    // Three.js geometry is available.
    const capsulePosition = {
        x: position.x + originOffset.x,
        y: position.y + originOffset.y,
        z: position.z + originOffset.z,
    };

    const body = createRigidBody(capsule, {
        uuid,
        position: capsulePosition,
        quaternion: uprightQuaternion,
        mass,
        friction,
        restitution: 0,
        damping: { linear: 0.1, angular: 1 },
    });

    // Disable rotation on all axes — the visual rotation is driven by the control.
    // Use btVector3 instead of scalar for compatibility across Ammo.js builds.
    const zeroAngular = new Ammo.btVector3(0, 0, 0);
    body.setAngularFactor(zeroAngular);
    Ammo.destroy(zeroAngular);

    // Enable continuous collision detection to prevent tunneling at high speeds.
    body.setCcdMotionThreshold(radius * 0.5);
    body.setCcdSweptSphereRadius(radius * 0.8);

    // Store for use in handlePlayerUpdate — offset is subtracted when
    // sending position back so the visual stays at the model origin.
    body._mass = mass;
    body._radius = radius;
    body._halfHeight = height * 0.5;
    body._originOffset = originOffset;

    world.addElement({ uuid, body, type: TYPES.PLAYER, state: DEFAULT_RIGIDBODY_STATE });
};

// A contact counts when the surfaces are this close (Bullet keeps contacts up to its breaking
// threshold, 0.02, away).
const CONTACT_DISTANCE = 0.02;
// A normal pointing up by more than this is ground; a flatter one (but not a ceiling) is a wall.
const GROUND_NORMAL_Y = 0.5;
// Contact points closer than this to the player's centre plane say nothing about the side.
const SIDE_EPSILON = 0.01;

interface PlayerContacts {
    ground: boolean;
    // Horizontal unit normals, pointing from the wall to the player.
    walls: { x: number; z: number }[];
}

// Reads the dispatcher's contact manifolds that include the player body. Bullet reports the
// normal from body B to body A, so it is flipped when the player is B. Persistent contacts can
// still arrive with the opposite sign, so when the contact point is clearly to one side of the
// player's centre the normal is turned to point from the contact towards the player.
const readContacts = (body: any, uuid: string): PlayerContacts => {
    const contacts: PlayerContacts = { ground: false, walls: [] };
    const ammoDispatcher = world.getDynamicsWorld().getDispatcher();
    const numManifolds = ammoDispatcher.getNumManifolds();
    const centre = body.getWorldTransform().getOrigin();
    const feetY = centre.y() - (body._halfHeight ?? 0.9);
    const stepHeight = stepHeightOf(body);

    for (let i = 0; i < numManifolds; i++) {
        const manifold = ammoDispatcher.getManifoldByIndexInternal(i);
        const playerIsA = Ammo.castObject(manifold.getBody0(), Ammo.btRigidBody).uuid === uuid;
        const playerIsB =
            !playerIsA && Ammo.castObject(manifold.getBody1(), Ammo.btRigidBody).uuid === uuid;
        if (!playerIsA && !playerIsB) continue;

        const numContacts = manifold.getNumContacts();
        for (let j = 0; j < numContacts; j++) {
            const point = manifold.getContactPoint(j);
            if (point.getDistance() > CONTACT_DISTANCE) continue;

            const normal = point.get_m_normalWorldOnB();
            const onPlayer = playerIsA
                ? point.get_m_positionWorldOnA()
                : point.get_m_positionWorldOnB();
            let sign = playerIsA ? 1 : -1;
            const towardsPlayer =
                normal.x() * (centre.x() - onPlayer.x()) +
                normal.y() * (centre.y() - onPlayer.y()) +
                normal.z() * (centre.z() - onPlayer.z());
            if (Math.abs(towardsPlayer) > SIDE_EPSILON) sign = towardsPlayer > 0 ? 1 : -1;

            const ny = normal.y() * sign;
            if (ny > GROUND_NORMAL_Y) {
                contacts.ground = true;
            } else if (ny > -GROUND_NORMAL_Y && onPlayer.y() - feetY > stepHeight) {
                const nx = normal.x() * sign;
                const nz = normal.z() * sign;
                const len = Math.sqrt(nx * nx + nz * nz);
                if (len > 0) contacts.walls.push({ x: nx / len, z: nz / len });
            }
        }
    }

    return contacts;
};

// Removes, from a sideways velocity, the part that goes into each wall.
const removeIntoWalls = (vx: number, vz: number, walls: PlayerContacts["walls"]) => {
    walls.forEach(wall => {
        const into = vx * wall.x + vz * wall.z;
        if (into < 0) {
            vx -= into * wall.x;
            vz -= into * wall.z;
        }
    });
    return { vx, vz };
};

// Clearance left between the capsule and a wall when the player is stopped short of it.
const WALL_SKIN = 0.005;
// Spacing of the look-ahead rays; a platform thinner than this can fall between two rays.
const RAY_SPACING = 0.15;
// A low edge is a step the capsule's rounded bottom rides over, not a wall: contacts and rays
// below this height above the feet are left alone.
const STEP_HEIGHT = 0.25;
// Scaled down for a small player, whose whole body is lower than a step.
const stepHeightOf = (body: any) => Math.min(STEP_HEIGHT, (body._radius ?? 0.4) * 0.625);
// A wall met at a flatter angle than this (cosine to its normal) is not looked for ahead.
const MIN_APPROACH_COSINE = 0.25;

interface RayHit {
    // Position of the ray across the direction of travel, relative to the capsule axis.
    lateral: number;
    // Half-width of the capsule at the ray's height.
    width: number;
    // Horizontal unit normal, pointing from the wall to the player.
    nx: number;
    nz: number;
    // Distance from the capsule axis to the wall's plane, along the normal.
    planeDistance: number;
    // The hit point, relative to the capsule axis: along the direction of travel and across it.
    along: number;
}

// How many times an edge between a hit and a miss is halved to find where a face ends.
const EDGE_BISECTIONS = 4;

// Looks ahead along the sideways velocity for walls. Touching a wall at speed lets friction eat
// the fall in the very step of the impact, so the speed towards a wall is limited to what closes
// the gap by the end of the step. A grid of rays covers the capsule's height and width, so thin
// platforms and box corners off the centre line are found. The rays start level with
// the capsule's axis: any farther ahead and they start past the face of a box while the capsule is
// still rounding its corner; any farther back and the outer ones hit the capsule itself.
//
// Neighbouring hits on one plane make a face. Where a face ends next to a miss, the end is found
// by halving the gap between the two rays. The face is a flat wall (the capsule's round
// cross-section against the plane) when it reaches the point where the capsule would touch the
// plane. Otherwise (a box the capsule only overlaps at its corner, a seam between tiles) its
// end is a single point, and the capsule's round section meets that point at a sideways angle.
const limitApproach = (body: any, uuid: string, vx: number, vz: number, dt: number) => {
    const speed = Math.sqrt(vx * vx + vz * vz);
    if (speed === 0) return { vx, vz };

    // Bullet moves in fixed steps, whatever the length of this tick: a tick of dt runs the
    // whole steps that fit plus possibly one more.
    const fixed = world.fixedTimeStep || 0;
    const step = (fixed > 0 ? (Math.floor((dt > 0 ? dt : 0) / fixed) + 1) * fixed : dt) || 1 / 60;
    const radius = body._radius ?? 0.4;
    const halfHeight = body._halfHeight ?? 0.9;
    const halfCylinder = Math.max(halfHeight - radius, 0);
    const stepHeight = stepHeightOf(body);
    const dirX = vx / speed;
    const dirZ = vz / speed;
    // Sideways, perpendicular to the direction of travel.
    const perpX = -dirZ;
    const perpZ = dirX;
    // How far from the capsule a wall can be and still be reached in the next two steps; an
    // oblique wall is farther along the ray for the same gap.
    const maxGap = speed * step * 2 + 0.05;
    const reach = (radius + maxGap) / MIN_APPROACH_COSINE + radius;
    const centre = body.getWorldTransform().getOrigin();
    const cx = centre.x();
    const cy = centre.y();
    const cz = centre.z();
    const dynamicsWorld = world.getDynamicsWorld();

    const lateralCount = Math.max(Math.ceil((2 * radius) / RAY_SPACING), 1) + 1;
    const heightCount = Math.max(Math.ceil((2 * halfHeight) / RAY_SPACING), 1) + 1;

    // One ray at a height and across-position; the wall it hits, or null.
    const cast = (dy: number, width: number, lateral: number): RayHit | null => {
        const originX = cx + perpX * lateral;
        const originZ = cz + perpZ * lateral;
        const from = new Ammo.btVector3(originX, cy + dy, originZ);
        const to = new Ammo.btVector3(originX + dirX * reach, cy + dy, originZ + dirZ * reach);
        const callback = new Ammo.ClosestRayResultCallback(from, to);
        dynamicsWorld.rayTest(from, to, callback);

        let result: RayHit | null = null;
        if (callback.hasHit()) {
            // Ghost colliders and the player itself are no walls.
            const hitObject = Ammo.castObject(callback.get_m_collisionObject(), Ammo.btRigidBody);
            const normal = callback.get_m_hitNormalWorld();
            const len = Math.sqrt(normal.x() * normal.x() + normal.z() * normal.z());

            if (hitObject.uuid && hitObject.uuid !== uuid && len > 0) {
                const nx = normal.x() / len;
                const nz = normal.z() / len;
                const travelled = callback.get_m_closestHitFraction() * reach;
                const hitX = originX + dirX * travelled;
                const hitZ = originZ + dirZ * travelled;

                // A wall: nearly vertical, and facing the player.
                if (Math.abs(normal.y()) < GROUND_NORMAL_Y && nx * dirX + nz * dirZ < 0) {
                    result = {
                        lateral,
                        width,
                        nx,
                        nz,
                        planeDistance: nx * (cx - hitX) + nz * (cz - hitZ),
                        along: (hitX - cx) * dirX + (hitZ - cz) * dirZ,
                    };
                }
            }
        }

        Ammo.destroy(callback);
        Ammo.destroy(from);
        Ammo.destroy(to);
        return result;
    };

    const samePlane = (a: RayHit, b: RayHit | null) =>
        !!b &&
        a.nx * b.nx + a.nz * b.nz > 0.98 &&
        Math.abs(a.planeDistance - b.planeDistance) < 0.02;

    // Finds where the face of `inside` ends between its lateral and that of a ray that missed.
    const findEdge = (dy: number, inside: RayHit, missLateral: number): RayHit => {
        let edge = inside;
        let miss = missLateral;
        for (let i = 0; i < EDGE_BISECTIONS; i++) {
            const middle = (edge.lateral + miss) / 2;
            const hit = cast(dy, inside.width, middle);
            if (samePlane(inside, hit)) edge = hit as RayHit;
            else miss = middle;
        }
        return edge;
    };

    // Speed towards a wall, and the most that closes the gap this step.
    const limit = (normalX: number, normalZ: number, gap: number) => {
        const into = -(vx * normalX + vz * normalZ);
        const allowed = Math.max(gap - WALL_SKIN, 0) / step;
        if (into > allowed) {
            vx += (into - allowed) * normalX;
            vz += (into - allowed) * normalZ;
        }
    };

    for (let h = 0; h < heightCount; h++) {
        const dy = -halfHeight + (2 * halfHeight * h) / (heightCount - 1 || 1);
        // Half-width of the capsule at this height: the radius along the cylinder, narrower
        // over the caps.
        const overCap = Math.max(Math.abs(dy) - halfCylinder, 0);
        const width = Math.sqrt(Math.max(radius * radius - overCap * overCap, 0));
        if (width <= 0) continue;
        // Steps are not walls.
        if (dy + halfHeight <= stepHeight) continue;

        const row: (RayHit | null)[] = [];
        for (let l = 0; l < lateralCount; l++) {
            row.push(cast(dy, width, -width + (2 * width * l) / (lateralCount - 1 || 1)));
        }

        // Faces: runs of neighbouring hits on one plane.
        let l = 0;
        while (l < lateralCount) {
            const first = row[l];
            if (!first) {
                l++;
                continue;
            }
            let last = l;
            while (last + 1 < lateralCount && samePlane(first, row[last + 1])) last++;

            let low = first;
            let high = row[last] as RayHit;
            if (l > 0)
                low = findEdge(
                    dy,
                    first,
                    row[l - 1]
                        ? (row[l - 1] as RayHit).lateral
                        : -width + (2 * width * (l - 1)) / (lateralCount - 1),
                );
            if (last < lateralCount - 1) {
                const next = row[last + 1];
                high = findEdge(
                    dy,
                    high,
                    next ? next.lateral : -width + (2 * width * (last + 1)) / (lateralCount - 1),
                );
            }

            // Where the capsule's round section would touch the face's plane, across the
            // direction of travel.
            const touch = -width * (first.nx * perpX + first.nz * perpZ);
            if (touch >= low.lateral - 0.01 && touch <= high.lateral + 0.01) {
                limit(first.nx, first.nz, first.planeDistance - width);
            } else {
                // The face ends before that point: its nearest end is a single point. The
                // capsule reaches it after `along - sqrt(width^2 - lateral^2)`, with the
                // contact normal from the point to the capsule axis at that moment.
                const end = touch < low.lateral ? low : high;
                const forward = Math.max(
                    end.along - Math.sqrt(Math.max(width ** 2 - end.lateral ** 2, 0)),
                    0,
                );
                const awayX = dirX * forward - (end.lateral * perpX + end.along * dirX);
                const awayZ = dirZ * forward - (end.lateral * perpZ + end.along * dirZ);
                const awayLen = Math.sqrt(awayX * awayX + awayZ * awayZ);
                if (awayLen > 0) {
                    const normalX = awayX / awayLen;
                    const normalZ = awayZ / awayLen;
                    limit(
                        normalX,
                        normalZ,
                        forward * Math.max(-(normalX * dirX + normalZ * dirZ), 0),
                    );
                }
            }

            l = last + 1;
        }
    }

    return { vx, vz };
};

export const handlePlayerUpdate = (
    { body, uuid, state = DEFAULT_RIGIDBODY_STATE }: { body: any; uuid: string; state?: any },
    dt: number,
) => {
    const {
        movement,
        cameraDirection,
        jump,
        jumpSpeed,
        speed: moveSpeed,
        stopAtWalls,
        jumpSetsVelocity,
        jumpCut,
    } = state;

    const motionState = body.getMotionState();
    if (!motionState) return;

    // Force-clear angular velocity every tick. The player capsule must stay
    // upright — rotation is handled visually by the control, not by physics.
    const zeroAngVel = new Ammo.btVector3(0, 0, 0);
    body.setAngularVelocity(zeroAngVel);
    Ammo.destroy(zeroAngVel);

    // Force the physics body rotation to identity (upright) every tick.
    // Contact forces can still rotate the capsule in some Ammo.js builds
    // even with angularFactor=(0,0,0). We must reset BOTH the body world
    // transform AND the motionState — they can diverge.
    const worldTransform = body.getWorldTransform();
    const uprightQuat = new Ammo.btQuaternion(0, 0, 0, 1);
    worldTransform.setRotation(uprightQuat);
    body.setWorldTransform(worldTransform);
    motionState.setWorldTransform(worldTransform);
    Ammo.destroy(uprightQuat);

    const characterSpeed = moveSpeed || 5;

    // What the player touches, as left by the last physics step.
    const contacts = readContacts(body, uuid);
    let jumped = false;

    // Jump — apply a one-time impulse (or set the vertical speed), then clear the flag so it
    // doesn't repeat
    if (jump && jumpSpeed) {
        if (jumpSetsVelocity) {
            const current = body.getLinearVelocity();
            const jumpVel = new Ammo.btVector3(current.x(), jumpSpeed, current.z());
            body.setLinearVelocity(jumpVel);
            Ammo.destroy(jumpVel);
        } else {
            const mass = body._mass || 80;
            const impulse = new Ammo.btVector3(0, jumpSpeed * mass, 0);
            body.applyCentralImpulse(impulse);
            Ammo.destroy(impulse);
        }
        state.jump = false;
        jumped = true;
    }

    // Short hop — cut a rising speed once, after the jump of the same tick
    if (jumpCut) {
        // A plain number is a factor applied to any rising speed; an object sets a limit
        const { above, factor } =
            typeof jumpCut === "number" ? { above: 0, factor: jumpCut } : jumpCut;
        const current = body.getLinearVelocity();
        if (current.y() > above) {
            const cutVel = new Ammo.btVector3(current.x(), current.y() * factor, current.z());
            body.setLinearVelocity(cutVel);
            Ammo.destroy(cutVel);
        }
        state.jumpCut = undefined;
    }

    // After a jump the contacts of the last step can still be there (a short tick may run no
    // sub-step), so the player is not grounded until it has left the ground.
    if (jumped) {
        body._leaving = true;
    } else if (!contacts.ground) {
        body._leaving = false;
    }

    // A jump request is one-shot: clear it every time it is processed, so a request
    // kept by World.updateBodyState never repeats (even without a jumpSpeed).
    if (jump) state.jump = false;

    const isMoving =
        movement && (movement.forward || movement.backwards || movement.left || movement.right);

    const linearVelocity = body.getLinearVelocity();
    const currentY = linearVelocity.y();

    if (isMoving && cameraDirection) {
        // Compute camera-relative movement direction
        let moveX = 0;
        let moveZ = 0;

        if (movement.forward) {
            moveX += cameraDirection.x;
            moveZ += cameraDirection.z;
        }
        if (movement.backwards) {
            moveX -= cameraDirection.x;
            moveZ -= cameraDirection.z;
        }
        if (movement.left) {
            moveX += cameraDirection.z;
            moveZ -= cameraDirection.x;
        }
        if (movement.right) {
            moveX -= cameraDirection.z;
            moveZ += cameraDirection.x;
        }

        // Normalize direction
        const len = Math.sqrt(moveX * moveX + moveZ * moveZ);
        if (len > 0) {
            moveX /= len;
            moveZ /= len;
        }

        // Set horizontal velocity directly for responsive movement
        let vx = moveX * characterSpeed;
        let vz = moveZ * characterSpeed;
        if (stopAtWalls) {
            ({ vx, vz } = removeIntoWalls(vx, vz, contacts.walls));
            ({ vx, vz } = limitApproach(body, uuid, vx, vz, dt));
        }
        const newVel = new Ammo.btVector3(vx, currentY, vz);
        body.setLinearVelocity(newVel);
        Ammo.destroy(newVel);
    } else {
        // When idle, only dampen if there's meaningful horizontal velocity.
        // Avoid touching the velocity every frame to let the solver
        // handle floor contact without interference.
        const vx = linearVelocity.x();
        const vz = linearVelocity.z();
        if (Math.abs(vx) > 0.01 || Math.abs(vz) > 0.01) {
            let dx = vx * 0.85;
            let dz = vz * 0.85;
            if (stopAtWalls) ({ vx: dx, vz: dz } = removeIntoWalls(dx, dz, contacts.walls));
            const newVel = new Ammo.btVector3(dx, currentY, dz);
            body.setLinearVelocity(newVel);
            Ammo.destroy(newVel);
        }
        // Otherwise let physics handle everything — don't override velocity
    }

    // Read from the body's world transform (not motionState) because we
    // maintain it directly above — position comes from physics, rotation
    // is always identity.
    const finalTransform = body.getWorldTransform();
    const origin = finalTransform.getOrigin();
    const rotation = finalTransform.getRotation();
    const grounded = contacts.ground && !body._leaving;
    const after = body.getLinearVelocity();
    const velocity = { x: after.x(), y: after.y(), z: after.z() };

    // The physics capsule is offset upward so its bottom aligns with the
    // character's feet.  Subtract the offset before sending the position
    // back so the visual stays at the feet, not the capsule centre.
    // Subtract the origin offset so the position maps back to model-origin
    // space (the visual's transform origin), not the AABB centre.
    const off = body._originOffset || { x: 0, y: 0, z: 0 };
    const adjustedOrigin = new Ammo.btVector3(
        origin.x() - off.x,
        origin.y() - off.y,
        origin.z() - off.z,
    );
    dispatcher.sendBodyUpdate(uuid, adjustedOrigin, rotation, dt, {
        grounded,
        linearVelocity: velocity,
    });
    Ammo.destroy(adjustedOrigin);
};
