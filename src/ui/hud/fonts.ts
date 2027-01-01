import Config from "../../core/config";
import env from "../../env";

export const FONT_LOAD_LIMIT_MS = 3000;
export const FONT_WEIGHT_RANGE = "1 1000";

export interface FontDefinition {
    path: string;
}

const isAbsoluteURL = (path: string): boolean => {
    try {
        new URL(path);
        return true;
    } catch {
        return false;
    }
};

// Characters that would end the quoted url("...") or cut the URL short.
const UNSAFE_IN_URL = /[\s"'\\#]/g;

const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

// Same rules as the image loader: absolute and root-relative paths are used as they are,
// the rest sits under MAGE_ASSETS_BASE_URL. File names can hold spaces, "#" or quotes, so each
// segment of a relative path is encoded.
export const resolveFontPath = (path: string): string => {
    // Already a URL: keep it, only escaping what would break the quoted url("...") or cut the URL.
    if (isAbsoluteURL(path) || path.startsWith("/")) {
        return path.replace(
            UNSAFE_IN_URL,
            char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
        );
    }

    const baseUrl = env.MAGE_ASSETS_BASE_URL;
    const encoded = encodePath(path);

    return baseUrl ? `${baseUrl}/${encoded}` : encoded;
};

const supportsFonts = (): boolean =>
    typeof FontFace !== "undefined" && typeof document !== "undefined" && Boolean(document.fonts);

class FontsManager {
    declare ready: Promise<void>;

    constructor() {
        this.ready = Promise.resolve();
    }

    reset(): void {
        this.ready = Promise.resolve();
    }

    // Starts loading every font of the common config. Never rejects and never throws.
    start(): void {
        const fonts: Record<string, FontDefinition> = (Config.config.common as any).fonts || {};
        const names = Object.keys(fonts);

        if (!names.length || !supportsFonts()) {
            this.ready = Promise.resolve();
            return;
        }

        this.ready = Promise.all(names.map(name => this.loadFont(name, fonts[name]))).then(
            () => undefined,
        );
    }

    whenReady(): Promise<void> {
        return this.ready;
    }

    private loadFont(name: string, definition?: FontDefinition): Promise<void> {
        return new Promise<void>(resolve => {
            let expired = false;
            let warned = false;
            const timer = setTimeout(() => {
                expired = true;
                warned = true;
                console.warn(`[Mage] Font "${name}" did not load in time, using the default font.`);
                resolve();
            }, FONT_LOAD_LIMIT_MS);

            const done = () => {
                clearTimeout(timer);
                resolve();
            };

            try {
                const url = resolveFontPath(String(definition && definition.path));
                const face = new FontFace(name, `url("${url}")`, { weight: FONT_WEIGHT_RANGE });

                face.load().then(
                    () => {
                        if (!expired) {
                            try {
                                document.fonts.add(face);
                            } catch (e) {
                                console.warn(`[Mage] Font "${name}" could not be added.`, e);
                            }
                        }
                        done();
                    },
                    e => {
                        if (!warned) {
                            console.warn(`[Mage] Font "${name}" failed to load, skipping it.`, e);
                        }
                        done();
                    },
                );
            } catch (e) {
                console.warn(`[Mage] Font "${name}" failed to load, skipping it.`, e);
                done();
            }
        });
    }
}

export default new FontsManager();
