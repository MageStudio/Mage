import { toPng } from "html-to-image";
import { SpriteMaterial, Texture, Sprite } from "three";
import Images from "../../images/Images";
import Element from "../Element";
import { render } from "inferno";
import { createElement } from "inferno-create-element";
import { getUIContainer, unmount } from "../../ui";
import { ENTITY_TYPES } from "../constants";
import { LABEL_DOMELEMENT_MISSING } from "../../lib/messages";
import { generateRandomName } from "../../lib/uuid";
import type { ElementOptions } from "../Element";

export interface LabelOptions extends ElementOptions {
    Component: any;
    format?: string;
    width?: number;
    height?: number;
}

type SpriteFactory = (element: HTMLElement) => (map: Texture) => void;

type TextureUpdater = (id: string, element: HTMLElement) => (dataUrl: string) => Promise<Texture>;

/**
 * @deprecated Use `Entity.setLabel` instead: it draws a DOM label that follows the entity, with no
 * per-change PNG conversion.
 */
export default class Label extends Element {
    declare Component: any;
    declare format: string;
    declare width: number;
    declare height: number;

    constructor({ Component, format = "png", width, height, ...options }: LabelOptions) {
        super({ format, width, height, options });
        const { name = generateRandomName("label") } = this.options;

        this.Component = Component;
        this.format = format;
        this.width = width;
        this.height = height;

        this.setName(name);
        this.render(Component);
    }

    buildContainerId = (): string => `#${this.getName()}`;

    createSprite: SpriteFactory = element => map => {
        const material = new SpriteMaterial({ map });
        const { offsetWidth, offsetHeight } = element;

        const body = new Sprite(material);
        body.scale.x = this.width || offsetHeight;
        body.scale.y = this.height || offsetWidth;

        this.setBody({ body });
        this.setEntityType(ENTITY_TYPES.LABEL.TYPE);
        // @ts-expect-error TODO(ts): setEntitySubType does not exist (setEntitySubtype does), so creating the sprite throws
        this.setEntitySubType(ENTITY_TYPES.LABEL.SUBTYPES.DEFAULT);
    };

    onLabelUpdate = (domElement: HTMLElement): Promise<any> =>
        this.convertToPng(domElement)
            .then(this.updateTexture(this.getName(), domElement))
            .catch(console.log);

    onLabelMount = (domElement: HTMLElement): Promise<any> =>
        this.convertToPng(domElement)
            .then(this.updateTexture(this.getName(), domElement))
            .then(this.createSprite(domElement))
            .catch(console.log);

    onLabelUnmount = (): void => Images.disposeTexture(this.getName());

    updateTexture: TextureUpdater = (id, element) => dataUrl => {
        let texture = Images.get(id);
        const { offsetWidth: width, offsetHeight: height } = element;

        if (!texture) {
            const image = new Image();
            texture = new Texture(image);

            Images.add(id, texture);
        }

        if (texture.image.src !== dataUrl) {
            texture.image.src = dataUrl;
            texture.image.height = height;
            texture.image.width = width;
            texture.needsUpdate = true;
        }

        return Promise.resolve(texture);
    };

    render(Component: any): void {
        render(
            createElement(Component, {
                onUpdate: this.onLabelUpdate,
                onMount: this.onLabelMount,
                onUnmount: this.onLabelUnmount,
                ...this.options,
            }),
            getUIContainer(this.buildContainerId()),
        );
    }

    convertToPng = (domElement: HTMLElement): Promise<string> =>
        domElement
            ? toPng(domElement, { cacheBust: false })
            : Promise.reject(LABEL_DOMELEMENT_MISSING);

    dispose(): void {
        super.dispose();
        unmount(this.buildContainerId());
    }
}
