export default class NodeFrame {
    declare time: number;
    declare id: number;
    declare delta: number;
    declare renderer: any;
    declare renderTexture: any;

    constructor(time?: number) {
        this.time = time !== undefined ? time : 0;
        this.id = 0;
    }

    update(delta: number): this {
        ++this.id;

        this.time += delta;
        this.delta = delta;

        return this;
    }

    setRenderer(renderer: any): this {
        this.renderer = renderer;

        return this;
    }

    setRenderTexture(renderTexture: any): this {
        this.renderTexture = renderTexture;
        return this;
    }

    updateNode(node: any): this {
        if (node.frameId === this.id) return this;

        node.updateFrame(this);

        node.frameId = this.id;

        return this;
    }
}
