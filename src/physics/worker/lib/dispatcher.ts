import { PHYSICS_EVENTS } from "../../messages";

export class Dispatcher {
    sendPhysicsUpdate = (dt: number) => postMessage({ event: PHYSICS_EVENTS.UPDATE, dt });
    sendReadyEvent = () => postMessage({ event: PHYSICS_EVENTS.READY });
    sendTerminateEvent = () => postMessage({ event: PHYSICS_EVENTS.TERMINATE });

    sendBodyUpdate = (
        uuid: string,
        position: any,
        rotation: any,
        dt: number,
        extraData?: Record<string, any>,
    ) =>
        postMessage({
            event: PHYSICS_EVENTS.ELEMENT.UPDATE,
            uuid,
            position: { x: position.x(), y: position.y(), z: position.z() },
            quaternion: { x: rotation.x(), y: rotation.y(), z: rotation.z(), w: rotation.w() },
            ...extraData,
            dt,
        });

    sendDispatchEvent = (uuid: string, eventName: string, eventData: any) =>
        postMessage({
            event: PHYSICS_EVENTS.DISPATCH,
            uuid,
            eventName,
            eventData,
        });

    sendElementDisposed = ({ uuid }: { uuid: string }) =>
        postMessage({
            event: PHYSICS_EVENTS.ELEMENT.DISPOSE,
            uuid,
        });
}

export default new Dispatcher();
