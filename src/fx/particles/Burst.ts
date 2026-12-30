import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from "three";
import ParticleEmitter from "./ParticleEmitter";
import type { ParticleEmitterOptions } from "./ParticleEmitter";
import { toWorldPosition } from "./ProtonParticleEmitter";
import {
    BURST_DEFAULTS,
    MAX_LIVE_BURSTS,
    addBurst,
    advanceBursts,
    clampBurstSetting,
    countPieces,
    createBurst,
    pieceAt,
} from "./burstSimulation";
import type { BurstOrigin, LiveBurst, PieceState } from "./burstSimulation";
import Scene from "../../core/Scene";
import { ENTITY_TYPES } from "../../entities/constants";
import type { Vector3Like } from "../../entities/Entity";
import { isLoadingScreenVisible } from "../../ui/index";

export interface BurstOptions extends ParticleEmitterOptions {
    color?: string;
    amount?: number;
    force?: number;
    fall?: number;
    lifetime?: number;
    size?: number;
    autoEmit?: boolean;
}

const toColor = (value: unknown): string => {
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) {
        return `#${Math.max(0, Math.min(0xffffff, Math.round(value)))
            .toString(16)
            .padStart(6, "0")}`;
    }
    return BURST_DEFAULTS.color;
};

/**
 * Short bursts of coloured pieces. Every live piece of the effect is drawn by one
 * InstancedMesh with one material, so the cost is one draw however many bursts are alive.
 * The mesh sits in the scene, not under the effect's body, so moving the effect leaves live
 * pieces where they are. Pieces move only in `step`, which `Particles.update` calls once a frame.
 */
export default class Burst extends ParticleEmitter {
    declare bursts: LiveBurst[];
    declare mesh: InstancedMesh | null;
    declare geometry: BoxGeometry | null;
    declare material: MeshBasicMaterial | null;
    declare capacity: number;
    declare released: boolean;
    declare autoEmitPending: boolean;
    declare disposeListeners: Array<() => void>;
    declare piece: PieceState;
    declare scratchColor: Color;
    declare scratchMatrix: Matrix4;

    constructor(options: BurstOptions = {}) {
        super(options);

        const { autoEmit = false } = options;

        this.bursts = [];
        this.mesh = null;
        this.geometry = null;
        this.material = null;
        this.capacity = 0;
        this.released = false;
        this.disposeListeners = [];
        this.piece = { x: 0, y: 0, z: 0, scale: 0 };
        this.scratchColor = new Color();
        this.scratchMatrix = new Matrix4();

        this.setPreset("burst");
        this.setEntitySubtype(ENTITY_TYPES.PARTICLE.SUBTYPES.BURST);
        this.setParticleConfig({
            color: toColor(options.color),
            amount: clampBurstSetting("amount", options.amount),
            force: clampBurstSetting("force", options.force),
            fall: clampBurstSetting("fall", options.fall),
            lifetime: clampBurstSetting("lifetime", options.lifetime),
            size: clampBurstSetting("size", options.size),
            autoEmit: !!autoEmit,
        });

        // The importer sets the position after this constructor, so Auto Emit waits for a step.
        this.autoEmitPending = !!autoEmit;
        this.createMesh();
    }

    createMesh(): void {
        this.releaseMesh();

        const { amount } = this.particleConfig;
        const capacity = amount * MAX_LIVE_BURSTS;
        const geometry = new BoxGeometry(1, 1, 1);
        const material = new MeshBasicMaterial({ color: 0xffffff });
        const mesh = new InstancedMesh(geometry, material, capacity);

        mesh.name = "burst";
        mesh.frustumCulled = false;
        mesh.raycast = () => {};
        // Give the mesh its colour buffer now (sized from the count), so the shader does not
        // change on the first burst.
        mesh.setColorAt(0, this.scratchColor.set(0xffffff));
        mesh.count = 0;
        mesh.visible = false;

        this.geometry = geometry;
        this.material = material;
        this.mesh = mesh;
        this.capacity = capacity;

        Scene.getScene().add(mesh);
        this.refresh();
    }

    releaseMesh(): void {
        if (this.mesh) {
            Scene.getScene().remove(this.mesh);
        }
        if (this.geometry) this.geometry.dispose();
        if (this.material) this.material.dispose();

        this.mesh = null;
        this.geometry = null;
        this.material = null;
        this.capacity = 0;
    }

    // Writes every live piece into the mesh.
    refresh(): void {
        const { mesh } = this;
        if (!mesh) return;

        let index = 0;
        const { piece, scratchColor, scratchMatrix } = this;

        for (const burst of this.bursts) {
            scratchColor.set(burst.color);

            for (let i = 0; i < burst.count && index < this.capacity; i++) {
                pieceAt(burst, i, piece);
                const s = piece.scale;
                scratchMatrix.set(s, 0, 0, piece.x, 0, s, 0, piece.y, 0, 0, s, piece.z, 0, 0, 0, 1);
                mesh.setMatrixAt(index, scratchMatrix);
                mesh.setColorAt(index, scratchColor);
                index++;
            }
        }

        mesh.count = index;
        mesh.visible = index > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    getWorldPlacement(): BurstOrigin {
        const { x, y, z } = this.getBody().getWorldPosition(new Vector3());
        return { x, y, z };
    }

    // Shows one burst at `position` (world space), or at the effect's own world position.
    play({ position }: { position?: Vector3Like } = {}): void {
        if (this.released) return;

        const origin =
            (toWorldPosition(position) as BurstOrigin | null) || this.getWorldPlacement();
        const { color, amount, force, fall, lifetime, size } = this.particleConfig;

        addBurst(this.bursts, createBurst({ color, amount, force, fall, lifetime, size }, origin));
        this.refresh();
    }

    emit(..._options: any[]): this {
        this.play();
        return this;
    }

    // Live pieces always finish.
    stop(): void {}

    // Called once a frame by Particles. Not `update`: Universe already calls that on every
    // element, and pieces must not move twice or scripts run twice.
    step(dt: number): void {
        if (this.released) return;

        if (this.autoEmitPending && !isLoadingScreenVisible()) {
            this.autoEmitPending = false;
            if (this.getAutoEmit()) this.play();
        }

        if (this.bursts.length === 0) return;

        advanceBursts(this.bursts, dt);
        this.refresh();
    }

    getLivePieces(): number {
        return countPieces(this.bursts);
    }

    getEmitMode(): string {
        return "burst";
    }

    setColor(color: string): void {
        this.particleConfig.color = toColor(color);
    }
    getColor(): string {
        return this.particleConfig.color;
    }

    setAmount(amount: number): void {
        const next = clampBurstSetting("amount", amount);
        if (next === this.particleConfig.amount) return;

        this.particleConfig.amount = next;
        if (!this.released) this.createMesh();
    }
    getAmount(): number {
        return this.particleConfig.amount;
    }

    setForce(force: number): void {
        this.particleConfig.force = clampBurstSetting("force", force);
    }
    getForce(): number {
        return this.particleConfig.force;
    }

    setFall(fall: number): void {
        this.particleConfig.fall = clampBurstSetting("fall", fall);
    }
    getFall(): number {
        return this.particleConfig.fall;
    }

    setLifetime(lifetime: number): void {
        this.particleConfig.lifetime = clampBurstSetting("lifetime", lifetime);
    }
    getLifetime(): number {
        return this.particleConfig.lifetime;
    }

    setSize(size: number): void {
        this.particleConfig.size = clampBurstSetting("size", size);
    }
    getSize(): number {
        return this.particleConfig.size;
    }

    // Only stored: Auto Emit is armed at construction, so turning it on later fires nothing.
    setAutoEmit(autoEmit: boolean): void {
        this.particleConfig.autoEmit = !!autoEmit;
    }
    getAutoEmit(): boolean {
        return this.particleConfig.autoEmit;
    }

    // Lets Particles forget the effect when it is disposed.
    onDispose(listener: () => void): void {
        this.disposeListeners.push(listener);
    }

    // Takes the pieces out of the scene and frees the geometry and material. Idempotent.
    release(): void {
        if (this.released) return;

        this.released = true;
        this.bursts = [];
        this.releaseMesh();
    }

    dispose(): void {
        if (this.isDisposed()) return;

        this.release();

        super.dispose();
        this.disposeListeners.splice(0).forEach(listener => listener());
    }
}
