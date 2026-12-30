import { AnimationClip, Group } from "three";
import type { Object3D } from "three";

const listNodes = (root: Object3D): Object3D[] => {
    const nodes: Object3D[] = [];
    root.traverse(node => nodes.push(node));
    return nodes;
};

/**
 * Points the clips of a Collada file at a fresh copy of its scene.
 *
 * The Collada loader names a track after the uuid of the node it moves, and a copy has uuids of
 * its own. THREE applies a track whose node it cannot find to the root, so the file's clips would
 * overwrite the position, rotation and scale of the whole model. For the same reason a track whose
 * node is not in the scene is left out.
 *
 * `copy` must still have the hierarchy of `scene`. Keyframes are shared with the file's clips.
 */
export const retargetClips = (
    clips: AnimationClip[],
    scene: Object3D,
    copy: Object3D,
): AnimationClip[] => {
    const copies = listNodes(copy);
    const uuids = new Map(listNodes(scene).map((node, i) => [node.uuid, copies[i].uuid]));

    return clips.map(({ name, duration, tracks, blendMode }) => {
        const retargeted = tracks.flatMap((track: any) => {
            const dot = track.name.indexOf(".");
            const uuid = uuids.get(track.name.slice(0, dot));
            if (!uuid) return [];

            const target = uuid + track.name.slice(dot);
            return new track.constructor(
                target,
                track.times,
                track.values,
                track.getInterpolation(),
            );
        });

        return new AnimationClip(name, duration, retargeted, blendMode);
    });
};

/**
 * Moves the rotation of a model's root to a group between the root and its children.
 *
 * The Collada loader stands a Z_UP file upright by rotating its root, but the root's rotation
 * belongs to the entity. The children cannot take it, because clips overwrite their rotation.
 */
export const moveRotationBelowRoot = (root: Object3D): void => {
    const upright = new Group();
    upright.quaternion.copy(root.quaternion);
    upright.add(...root.children);
    root.add(upright);
    root.quaternion.identity();
};
