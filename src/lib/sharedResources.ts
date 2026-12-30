import { TEXTURES } from "./constants";

interface Disposable {
    dispose?: () => void;
}

// Copies of a model share the geometries and textures of its file. Counting the copies that use
// each one tells when the last of them is gone.
const users = new WeakMap<object, number>();
const usedBy = new WeakMap<object, Set<Disposable>>();

const collect = (body: any): Set<Disposable> => {
    const resources = new Set<Disposable>();
    body.traverse((child: any) => {
        if (child.geometry) resources.add(child.geometry);
        [child.material].flat().forEach((material: any) => {
            Object.values(TEXTURES).forEach(key => {
                if (material?.[key]) resources.add(material[key]);
            });
        });
    });
    return resources;
};

/** Counts `body` as a user of its geometries and textures until `releaseSharedResources`. */
export const holdSharedResources = (body: any): void => {
    if (usedBy.has(body)) return;
    const resources = collect(body);
    usedBy.set(body, resources);
    resources.forEach(resource => users.set(resource, (users.get(resource) || 0) + 1));
};

/** Ends the use by `body`, and disposes what no other body holds. */
export const releaseSharedResources = (body: any): void => {
    const resources = usedBy.get(body);
    if (!resources) return;
    usedBy.delete(body);
    resources.forEach(resource => {
        const left = users.get(resource) - 1;
        if (left > 0) {
            users.set(resource, left);
        } else {
            users.delete(resource);
            resource.dispose?.();
        }
    });
};

/** Whether a live copy of a model still uses this geometry or texture. */
export const isHeld = (resource: object): boolean => users.has(resource);
