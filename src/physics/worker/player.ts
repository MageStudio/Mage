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
    body._originOffset = originOffset;

    world.addElement({ uuid, body, type: TYPES.PLAYER, state: DEFAULT_RIGIDBODY_STATE });
};

// A contact counts when the surfaces are this close (Bullet keeps contacts up to its breaking
// threshold, 0.02, away).
const CONTACT_DISTANCE = 0.02;
// A normal pointing up by more than this is ground; a flatter one (but not a ceiling) is a wall.
const GROUND_NORMAL_Y = 0.5;

interface PlayerContacts {
    ground: boolean;
    // Horizontal unit normals, pointing from the wall to the player.
    walls: { x: number; z: number }[];
}

// Reads the dispatcher's contact manifolds that include the player body. The normal Bullet
// reports points from body B to body A, so it is flipped when the player is B.
const readContacts = (uuid: string): PlayerContacts => {
    const contacts: PlayerContacts = { ground: false, walls: [] };
    const ammoDispatcher = world.getDynamicsWorld().getDispatcher();
    const numManifolds = ammoDispatcher.getNumManifolds();

    for (let i = 0; i < numManifolds; i++) {
        const manifold = ammoDispatcher.getManifoldByIndexInternal(i);
        const playerIsA = Ammo.castObject(manifold.getBody0(), Ammo.btRigidBody).uuid === uuid;
        const playerIsB =
            !playerIsA && Ammo.castObject(manifold.getBody1(), Ammo.btRigidBody).uuid === uuid;
        if (!playerIsA && !playerIsB) continue;

        const sign = playerIsA ? 1 : -1;
        const numContacts = manifold.getNumContacts();
        for (let j = 0; j < numContacts; j++) {
            const point = manifold.getContactPoint(j);
            if (point.getDistance() > CONTACT_DISTANCE) continue;

            const normal = point.get_m_normalWorldOnB();
            const ny = normal.y() * sign;
            if (ny > GROUND_NORMAL_Y) {
                contacts.ground = true;
            } else if (ny > -GROUND_NORMAL_Y) {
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
    const contacts = readContacts(uuid);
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
            const cutVel = new Ammo.btVector3(current.x(), current.y() * jumpCut.factor, current.z());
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
        if (stopAtWalls) ({ vx, vz } = removeIntoWalls(vx, vz, contacts.walls));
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
