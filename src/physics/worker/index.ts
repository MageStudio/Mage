import { LIBRARY_NAME } from "../constants";

import { addVehicle, resetVehicle, setVehiclePosition, setVehicleQuaternion } from "./vehicles";
import {
    addBox,
    addModel,
    addCompound,
    setLinearVelocity,
    applyImpuse,
    addSphere,
    setPosition,
    setQuaternion,
    setChildTransform,
    resetElement,
} from "./elements";
import { addTrigger, setTriggerTransform } from "./triggers";
import { createExplosion } from "./effects";
import { addPlayer } from "./player";

import dispatcher from "./lib/dispatcher";
import world from "./world";
import { PHYSICS_EVENTS } from "../messages";

// Set when TERMINATE arrives before Ammo has finished loading.
let terminatedBeforeLoad = false;

const handleLoadEvent = options => Ammo => {
    if (terminatedBeforeLoad) return;

    (self as any).Ammo = Ammo;

    onmessage = ({ data }) => {
        switch (data.event) {
            case PHYSICS_EVENTS.ADD.BOX:
                addBox(data);
                break;
            case PHYSICS_EVENTS.ADD.SPHERE:
                addSphere(data);
                break;
            case PHYSICS_EVENTS.ADD.COMPOUND:
                addCompound(data);
                break;
            case PHYSICS_EVENTS.ADD.TRIGGER:
                addTrigger(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.SET.TRIGGER_TRANSFORM:
                setTriggerTransform(data);
                break;
            case PHYSICS_EVENTS.ADD.VEHICLE:
                addVehicle(data);
                break;
            case PHYSICS_EVENTS.ADD.MODEL:
                addModel(data);
                break;
            case PHYSICS_EVENTS.ADD.PLAYER:
                addPlayer(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.SET.LINEAR_VELOCITY:
                setLinearVelocity(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.RESET:
                resetElement(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.SET.POSITION:
                setPosition(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.SET.QUATERNION:
                setQuaternion(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.SET.CHILD_TRANSFORM:
                setChildTransform(data);
                break;
            case PHYSICS_EVENTS.VEHICLE.SET.POSITION:
                setVehiclePosition(data);
                break;
            case PHYSICS_EVENTS.VEHICLE.SET.QUATERNION:
                setVehicleQuaternion(data);
                break;
            case PHYSICS_EVENTS.VEHICLE.RESET:
                resetVehicle(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.APPLY.IMPULSE:
                applyImpuse(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.UPDATE:
                world.updateBodyState(data);
                break;
            case PHYSICS_EVENTS.ELEMENT.DISPOSE:
                world.disposeBody(data);
                break;
            case PHYSICS_EVENTS.EFFECTS.EXPLOSION:
                createExplosion(data);
                break;
            case PHYSICS_EVENTS.PAUSE:
                world.pause();
                break;
            case PHYSICS_EVENTS.RESUME:
                world.resume();
                break;
            case PHYSICS_EVENTS.TERMINATE:
                world.terminate();
                break;
        }
    };

    world.init(options);
    dispatcher.sendReadyEvent();
    world.simulate();
};

const loadAmmo = options => {
    const scriptUrl = options.host + "/" + (options.path || LIBRARY_NAME);
    importScripts(scriptUrl);

    Ammo().then(handleLoadEvent(options));
};

onmessage = ({ data }) => {
    switch (data.event) {
        case PHYSICS_EVENTS.LOAD.AMMO:
            loadAmmo(data);
            break;
        case PHYSICS_EVENTS.TERMINATE:
            // Nothing to free yet: just stop the pending load from starting a world.
            terminatedBeforeLoad = true;
            dispatcher.sendTerminateEvent();
            break;
        default:
            break;
    }
};
