import MTLLoader from "./MTLLoader";
import OBJLoader from "./OBJLoader";
import RequirementsTracer, { MODELS_REQUIREMENTS } from "./RequirementsTracer";

export interface OBJMTLLoaderOptions {
    material?: string;
    texture?: string;
    [key: string]: any;
}

const EXTENSIONS = {
    OBJ: ".obj",
    MTL: ".mtl",
};

export const buildOBJMTLLoader = () => {
    const tracer = new RequirementsTracer();

    class OBJMTLLoader {
        declare options: any;
        declare materialLoader: MTLLoader;
        declare objLoader: OBJLoader;

        constructor(options?: OBJMTLLoaderOptions) {
            this.options = options || {};
            this.materialLoader = new MTLLoader();
            this.objLoader = new OBJLoader();
        }

        setOptions(options: OBJMTLLoaderOptions) {
            this.options = options;
            this.materialLoader.setOptions(options);
        }

        tryLoadingMTL(path: string): Promise<any> {
            const { material } = this.options;
            const materialPath = material || path.replace(EXTENSIONS.OBJ, EXTENSIONS.MTL);

            return new Promise((resolve, reject) => {
                this.materialLoader.load(
                    materialPath,
                    material => {
                        material.preload();
                        resolve(material);
                    },
                    () => {},
                    () => {
                        tracer.trace(MODELS_REQUIREMENTS.MATERIAL);
                        reject();
                    },
                );
            });
        }

        loadObj(path: string, material?: any): Promise<any> {
            if (material) {
                this.objLoader.setMaterials(material);
            }

            return new Promise(resolve => this.objLoader.load(path, resolve));
        }

        load(path: string, onComplete: (object: any) => void) {
            this.tryLoadingMTL(path)
                .then(material => this.loadObj(path, material))
                .then(onComplete);
        }
    }

    return { tracer, loader: new OBJMTLLoader() };
};
