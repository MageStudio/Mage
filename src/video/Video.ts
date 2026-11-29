class Video {
    constructor() {}

    load(): Promise<void> {
        return Promise.resolve();
    }
}

const engine = new Video();

export default engine;
