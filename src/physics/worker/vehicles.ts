import {
    DISABLE_DEACTIVATION,
    TYPES,
    DEFAULT_VEHICLE_STATE,
    BACK_LEFT,
    BACK_RIGHT,
    FRONT_LEFT,
    FRONT_RIGHT,
    DEFAULT_MAX_ENGINE_FORCE,
    DEFAULT_MAX_BREAKING_FORCE,
    DEFAULT_STEERING_CLAMP,
    DEFAULT_STEERING_INCREMENT,
} from "../constants";

import world from "./world";
import dispatcher from "./lib/dispatcher";

const DEFAULT_ROLL_INFLUENCE = 0.2;
const DEFAULT_FRICTION = 1000;
const DEFAULT_MASS = 800;

export const addVehicle = data => {
    const {
        position,
        quaternion,
        uuid,
        wheels,
        mass = DEFAULT_MASS,
        width = 1.8,
        height = 0.6,
        length = 4,
        friction = DEFAULT_FRICTION,
        rollInfluence = DEFAULT_ROLL_INFLUENCE,
        wheelsOptions = {},
        suspensions = {},
    } = data;

    const { back = {}, front = {} } = wheelsOptions;
    const {
        axisPosition: axisPositionBack = -1,
        radius: wheelRadiusBack = 0.4,
        halfTrack: wheelHalfTrackBack = 1,
        axisHeight: wheelAxisHeightBack = 0.3,
    } = back;

    const {
        axisPosition: axisPositionFront = 1.7,
        radius: wheelRadiusFront = 0.4,
        halfTrack: wheelHalfTrackFront = 1,
        axisHeight: wheelAxisHeightFront = 0.3,
    } = front;

    const { stiffness = 20.0, damping = 2.3, compression = 4.4, restLength = 0.6 } = suspensions;

    // Chassis
    const halfExtents = new Ammo.btVector3(width * 0.5, height * 0.5, length * 0.5);
    const geometry = new Ammo.btBoxShape(halfExtents);
    Ammo.destroy(halfExtents);

    const transform = new Ammo.btTransform();
    const origin = new Ammo.btVector3(position.x, position.y, position.z);
    const rotation = new Ammo.btQuaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    transform.setIdentity();
    transform.setOrigin(origin);
    transform.setRotation(rotation);
    const motionState = new Ammo.btDefaultMotionState(transform);
    const localInertia = new Ammo.btVector3(0, 0, 0);
    geometry.calculateLocalInertia(mass, localInertia);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(mass, motionState, geometry, localInertia);
    const chassis = new Ammo.btRigidBody(rbInfo);
    Ammo.destroy(rbInfo);
    Ammo.destroy(localInertia);
    Ammo.destroy(transform);
    Ammo.destroy(origin);
    Ammo.destroy(rotation);
    chassis.setActivationState(DISABLE_DEACTIVATION);
    world.addRigidBody(chassis);

    // Raycast Vehicle
    const tuning = new Ammo.btVehicleTuning();
    const rayCaster = new Ammo.btDefaultVehicleRaycaster(world.getDynamicsWorld());
    const vehicle = new Ammo.btRaycastVehicle(tuning, chassis, rayCaster);
    vehicle.setCoordinateSystem(0, 1, 2);
    world.addAction(vehicle);

    const wheelDirectionCS0 = new Ammo.btVector3(0, -1, 0);
    const wheelAxleCS = new Ammo.btVector3(-1, 0, 0);

    const addWheel = (isFront, pos, radius) => {
        const wheelInfo = vehicle.addWheel(
            pos,
            wheelDirectionCS0,
            wheelAxleCS,
            restLength,
            radius,
            tuning,
            isFront,
        );

        wheelInfo.set_m_suspensionStiffness(stiffness);
        wheelInfo.set_m_wheelsDampingRelaxation(damping);
        wheelInfo.set_m_wheelsDampingCompression(compression);
        wheelInfo.set_m_frictionSlip(friction);
        wheelInfo.set_m_rollInfluence(rollInfluence);

        // addWheel copies the connection point.
        Ammo.destroy(pos);
    };

    addWheel(
        true,
        new Ammo.btVector3(wheelHalfTrackFront, wheelAxisHeightFront, axisPositionFront),
        wheelRadiusFront,
    );
    addWheel(
        true,
        new Ammo.btVector3(-wheelHalfTrackFront, wheelAxisHeightFront, axisPositionFront),
        wheelRadiusFront,
    );
    addWheel(
        false,
        new Ammo.btVector3(-wheelHalfTrackBack, wheelAxisHeightBack, axisPositionBack),
        wheelRadiusBack,
    );
    addWheel(
        false,
        new Ammo.btVector3(wheelHalfTrackBack, wheelAxisHeightBack, axisPositionBack),
        wheelRadiusBack,
    );

    Ammo.destroy(wheelDirectionCS0);
    Ammo.destroy(wheelAxleCS);

    vehicle.uuid = uuid;

    world.addElement({
        type: TYPES.VEHICLE,
        uuid,
        vehicle: vehicle,
        chassis,
        motionState,
        shape: geometry,
        tuning,
        rayCaster,
        wheels,
        options: data,
        state: DEFAULT_VEHICLE_STATE,
    });
};

export const setVehiclePosition = data => {
    const { uuid, position } = data;
    const element = world.getElement(uuid);

    if (element.type === TYPES.VEHICLE) {
        const body = element.vehicle.getRigidBody();
        const transform = new Ammo.btTransform();

        body.getWorldTransform(transform);
        const origin = new Ammo.btVector3(position.x, position.y, position.z);
        transform.setOrigin(origin);

        body.setWorldTransform(transform);
        Ammo.destroy(origin);
        Ammo.destroy(transform);
    }
};

export const setVehicleQuaternion = data => {
    const { uuid, quaternion } = data;
    const element = world.getElement(uuid);

    if (element.type === TYPES.VEHICLE) {
        const body = element.vehicle.getRigidBody();
        const transform = new Ammo.btTransform();

        body.getWorldTransform(transform);
        const rotation = new Ammo.btQuaternion(
            quaternion.x,
            quaternion.y,
            quaternion.z,
            quaternion.w,
        );
        transform.setRotation(rotation);

        body.setWorldTransform(transform);
        Ammo.destroy(rotation);
        Ammo.destroy(transform);
    }
};

export const resetVehicle = data => {
    const { uuid, quaternion, position } = data;
    const element = world.getElement(uuid);

    if (element.type === TYPES.VEHICLE) {
        const body = element.vehicle.getRigidBody();
        const transform = new Ammo.btTransform();

        body.getWorldTransform(transform);

        const origin = new Ammo.btVector3(position.x, position.y, position.z);
        const rotation = new Ammo.btQuaternion(
            quaternion.x,
            quaternion.y,
            quaternion.z,
            quaternion.w,
        );

        transform.setIdentity();
        transform.setOrigin(origin);
        transform.setRotation(rotation);

        body.setWorldTransform(transform);
        Ammo.destroy(origin);
        Ammo.destroy(rotation);
        Ammo.destroy(transform);
    }
};

export const handleVehicleUpdate = (
    {
        vehicle,
        chassis,
        wheels,
        uuid,
        state = DEFAULT_VEHICLE_STATE,
        options = {},
    }: {
        vehicle: any;
        chassis?: any;
        wheels: any;
        uuid: string;
        state?: any;
        options?: Record<string, any>;
    },
    dt: number,
) => {
    let breakingForce = 0;
    let engineForce = 0;

    const {
        steeringClamp = DEFAULT_STEERING_CLAMP,
        steeringIncrement = DEFAULT_STEERING_INCREMENT,
        maxEngineForce = DEFAULT_MAX_ENGINE_FORCE,
        maxBreakingForce = DEFAULT_MAX_BREAKING_FORCE,
    } = options;

    const speed = vehicle.getCurrentSpeedKmHour();

    if (state.acceleration) {
        if (speed < -1) breakingForce = maxBreakingForce;
        else engineForce = maxEngineForce;
    }
    // TODO(ts): DEFAULT_VEHICLE_STATE names this flag `breaking`, so `braking` is never set by default.
    if (state.braking) {
        if (speed > 1) breakingForce = maxBreakingForce;
        else engineForce = -maxEngineForce / 2;
    }
    if (state.left) {
        if (state.vehicleSteering < steeringClamp) state.vehicleSteering += steeringIncrement;
    } else {
        if (state.right) {
            if (state.vehicleSteering > -steeringClamp) state.vehicleSteering -= steeringIncrement;
        } else {
            if (state.vehicleSteering < -steeringIncrement)
                state.vehicleSteering += steeringIncrement;
            else {
                if (state.vehicleSteering > steeringIncrement)
                    state.vehicleSteering -= steeringIncrement;
                else {
                    state.vehicleSteering = 0;
                }
            }
        }
    }

    vehicle.applyEngineForce(engineForce, BACK_LEFT);
    vehicle.applyEngineForce(engineForce, BACK_RIGHT);

    vehicle.setBrake(breakingForce / 2, FRONT_LEFT);
    vehicle.setBrake(breakingForce / 2, FRONT_RIGHT);
    vehicle.setBrake(breakingForce, BACK_LEFT);
    vehicle.setBrake(breakingForce, BACK_RIGHT);

    vehicle.setSteeringValue(state.vehicleSteering, FRONT_LEFT);
    vehicle.setSteeringValue(state.vehicleSteering, FRONT_RIGHT);

    let tm, p, q, i;
    const n = vehicle.getNumWheels();
    for (i = 0; i < n; i++) {
        vehicle.updateWheelTransform(i, true);
        tm = vehicle.getWheelTransformWS(i);
        p = tm.getOrigin();
        q = tm.getRotation();

        const wheelUUID = wheels[i];
        dispatcher.sendBodyUpdate(wheelUUID, p, q, dt);
    }

    tm = vehicle.getChassisWorldTransform();
    p = tm.getOrigin();
    q = tm.getRotation();

    const direction = vehicle.getForwardVector();
    const velocity = (chassis || vehicle.getRigidBody()).getLinearVelocity();

    const extraData = {
        direction: {
            x: direction.x(),
            y: direction.y(),
            z: direction.z(),
        },
        speed,
        linearVelocity: { x: velocity.x(), y: velocity.y(), z: velocity.z() },
    };

    dispatcher.sendBodyUpdate(uuid, p, q, dt, extraData);
    // TODO(ts): World.updateBodyState destructures ({ uuid, state }) but is called with (uuid, state) here.
    // @ts-expect-error pre-existing argument mismatch, behaviour kept as is
    world.updateBodyState(uuid, state);
};
