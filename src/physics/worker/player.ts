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
            } else if (ny > -GROUND_NORMAL_Y && onPlayer.y() - feetY > STEP_HEIGHT) {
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

// Looks ahead along the sideways velocity for walls. Touching a wall at speed lets friction eat
// the fall in the very step of the impact, so the speed towards a wall is limited to what closes
// the gap by the end of the step. A grid of rays covers the capsule's height and width, so thin
// platforms and box corners off the centre line are found. The rays start inside the capsule
// (the outermost ones at its edge), because Bullet misses a wall when a ray starts within the
// shape margin (about 4 cm) of it, and it finds nothing of the capsule itself from there.
//
// A hit only says there is a surface at that point. It is treated as a flat wall (the capsule's
// round cross-section against the plane) only when other rays of the same row confirm the plane
// reaches the point where the capsule would touch it. Otherwise (the edge ray of a box that the
// capsule only grazes, a seam between tiles) the hit is a single point, and the capsule's round
// section meets it at a sideways angle, so little of the speed is taken.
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
    const dirX = vx / speed;
    const dirZ = vz / speed;
    // Sideways, perpendicular to the direction of travel.
    const perpX = -dirZ;
    const perpZ = dirX;
    const start = radius * 0.5;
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

    for (let h = 0; h < heightCount; h++) {
        const dy = -halfHeight + (2 * halfHeight * h) / (heightCount - 1 || 1);
        // Half-width of the capsule at this height: the radius along the cylinder, narrower
        // over the caps.
        const overCap = Math.max(Math.abs(dy) - halfCylinder, 0);
        const width = Math.sqrt(Math.max(radius * radius - overCap * overCap, 0));
        if (width <= 0) continue;
        // Steps are not walls.
        if (dy + halfHeight <= STEP_HEIGHT) continue;

        const hits: RayHit[] = [];

        for (let l = 0; l < lateralCount; l++) {
            const lateral = -width + (2 * width * l) / (lateralCount - 1 || 1);
            const originX = cx + dirX * start + perpX * lateral;
            const originZ = cz + dirZ * start + perpZ * lateral;

            const from = new Ammo.btVector3(originX, cy + dy, originZ);
            const to = new Ammo.btVector3(originX + dirX * reach, cy + dy, originZ + dirZ * reach);
            const callback = new Ammo.ClosestRayResultCallback(from, to);
            dynamicsWorld.rayTest(from, to, callback);

            if (callback.hasHit()) {
                // Ghost colliders and the player itself are no walls.
                const hitObject = Ammo.castObject(
                    callback.get_m_collisionObject(),
                    Ammo.btRigidBody,
                );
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
                        hits.push({
                            lateral,
                            width,
                            nx,
                            nz,
                            planeDistance: nx * (cx - hitX) + nz * (cz - hitZ),
                            along: (hitX - cx) * dirX + (hitZ - cz) * dirZ,
                        });
                    }
                }
            }

            Ammo.destroy(callback);
            Ammo.destroy(from);
            Ammo.destroy(to);
        }

        hits.forEach(hit => {
            // Where the capsule's round section would touch the hit's plane, across the
            // direction of travel; the plane is a wall only if the row has a hit on it there.
            const touchLateral = -hit.width * (hit.nx * perpX + hit.nz * perpZ);
            const planeConfirmed = hits.some(
                other =>
                    Math.abs(other.lateral - touchLateral) <= RAY_SPACING &&
                    other.nx * hit.nx + other.nz * hit.nz > 0.98 &&
                    Math.abs(other.planeDistance - hit.planeDistance) < 0.02,
            );

            let normalX = hit.nx;
            let normalZ = hit.nz;
            let gap = hit.planeDistance - hit.width;

            if (!planeConfirmed) {
                // A single point: the capsule's round section reaches it after travelling
                // `along - sqrt(width^2 - lateral^2)`, with the contact normal from the point
                // to the capsule axis at that moment.
                const forward = Math.max(
                    hit.along - Math.sqrt(Math.max(hit.width ** 2 - hit.lateral ** 2, 0)),
                    0,
                );
                const pointX = hit.lateral * perpX + hit.along * dirX;
                const pointZ = hit.lateral * perpZ + hit.along * dirZ;
                const awayX = dirX * forward - pointX;
                const awayZ = dirZ * forward - pointZ;
                const awayLen = Math.sqrt(awayX * awayX + awayZ * awayZ);
                if (awayLen === 0) return;
                normalX = awayX / awayLen;
                normalZ = awayZ / awayLen;
                gap = forward * Math.max(-(normalX * dirX + normalZ * dirZ), 0);
            }

            // Speed towards the wall, and the most that closes the gap this step.
            const into = -(vx * normalX + vz * normalZ);
            const allowed = Math.max(gap - WALL_SKIN, 0) / step;
            if (into > allowed) {
                vx += (into - allowed) * normalX;
                vz += (into - allowed) * normalZ;
            }
        });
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
        const current = body.getLinearVelocity();
        if (current.y() > jumpCut.above) {
            const cutVel = new Ammo.btVector3(
                current.x(),
                current.y() * jumpCut.factor,
                current.z(),
            );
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
