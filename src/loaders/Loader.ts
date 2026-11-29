import { ObjectLoader } from "three";

export default class Loader {
    declare loader: ObjectLoader;

    constructor() {
        this.loader = new ObjectLoader();
    }

    load() {}
}
