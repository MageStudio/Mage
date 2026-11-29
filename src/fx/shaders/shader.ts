import { ShaderMaterial } from "three";
import Shaders from "./Shaders";

export default class Shader {
    declare instance: any;
    declare name: string;
    declare vertex: string;
    declare fragment: string;
    declare attributes: any;
    declare uniforms: any;
    declare material: ShaderMaterial;
    // TODO(ts): `shader` is never assigned, so constructing a Shader throws
    declare shader: any;

    constructor(name: string, attributes?: any, uniforms?: any, options?: any) {
        this.instance = Shaders.get(name);

        if (!this.instance) {
            this.name = this.shader.name;
            this.vertex = this.shader.vertex;
            this.fragment = this.shader.fragment;
            this.attributes = attributes ? attributes : this.shader.attributes;
            this.uniforms = uniforms ? uniforms : this.shader.uniforms;

            //creating shader options
            const object: { [key: string]: any } = {
                attributes: this.attributes,
                uniforms: this.uniforms,
                vertexShader: this.shader.vertex,
                fragmentShader: this.shader.fragment,
            };

            //storing user options in shader options
            const opt = options ? options : this.shader.options;
            for (const o in opt) {
                object[o] = opt[o];
            }

            //creating the actual material
            this.material = new ShaderMaterial(object);
        } else {
            this.instance = this.shader.instance;
        }
    }
}
