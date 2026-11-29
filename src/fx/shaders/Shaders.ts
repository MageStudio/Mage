import Atmosphere from "../materials/Atmosphere";
import Mirror from "../materials/Mirror";
import Ocean from "../materials/Ocean";
import Water from "../materials/Water";
import OceanShaders from "../materials/OceanShaders";
import Skybox from "../scenery/Skybox";
import Sky from "../scenery/Sky";

export interface ShaderParams {
    vertex?: string;
    fragment?: string;
    options?: any;
    attributes?: any;
    uniforms?: any;
    instance?: any;
}

export class Shaders {
    declare map: { [name: string]: any };
    declare shaders: { [name: string]: any };
    declare numShaders: number;
    declare shadersLoaded: number;

    constructor() {
        this.map = {
            Atmosphere,
            Mirror,
            Ocean,
            OceanShaders,
            Skybox,
            Sky,
            Water,
        };

        this.shaders = {};

        this.numShaders = 0;
        this.shadersLoaded = 0;
    }

    get = (id: string): any => {
        return this.map[id] || false;
    };

    create(name: string, params: ShaderParams): void {
        this.map[name] = {
            name,
            vertex: params.vertex || "",
            fragment: params.fragment || "",
            options: params.options || {},
            attributes: params.attributes || {},
            uniforms: params.uniforms || {},
            instance: params.instance || false,
        };
    }

    add(name: string, shader: any): void {
        this.map[name] = shader;
    }
}

export default new Shaders();
