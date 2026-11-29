import Pass from "./Pass";

export default class ClearMaskPass extends Pass {
    constructor() {
        super();
        this.needsSwap = false;
    }

    render(renderer: any /*, writeBuffer, readBuffer, deltaTime, maskActive */): void {
        renderer.state.buffers.stencil.setLocked(false);
        renderer.state.buffers.stencil.setTest(false);
    }
}
