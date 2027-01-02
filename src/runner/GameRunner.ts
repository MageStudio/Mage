import Level from "../core/Level";
import type { LevelConstructor, LevelProps } from "../core/Level";
import { PATH_NOT_FOUND } from "../lib/messages";
import Physics, { PHYSICS_STATES } from "../physics";
import { Importer } from "../core/Importer";
import config from "../core/config";
import UI from "../ui/hud";
import Audio from "../audio/Audio";
import Input from "../core/input/Input";
import Universe from "../core/universe";
import { pauseAllTweens, resumeAllTweens, clearAllTweens } from "../lib/easing";
import { requestLoadingScreen, removeLoadingScreen } from "../ui";
import State from "../state";
import Analytics from "../analytics";

// Options passed to GameRunner.start; the level receives them (plus `path`) as its props.
export interface GameRunnerStartOptions {
    [key: string]: any;
}

export interface GameRunnerPauseOptions {
    // Pass false to keep the audio context running while paused.
    audio?: boolean;
}

export class GameRunner {
    declare store: Record<string, LevelConstructor>;
    declare running: Level | null;
    declare levelReady: boolean;
    declare paused: boolean;
    declare audioSuspended: boolean;
    declare restartPromise: Promise<Level> | null;
    declare currentPath: string;
    declare currentOptions: GameRunnerStartOptions;

    constructor() {
        this.store = {};
        this.running = null;
        this.levelReady = false;
        this.paused = false;
        this.audioSuspended = false;
        this.restartPromise = null;
    }

    has(path: string): boolean {
        return Object.keys(this.store).includes(path);
    }

    get(path: string): LevelConstructor | undefined {
        return this.store[path];
    }

    getCurrentLevel(): Level | null {
        return this.running;
    }

    setCurrentLevel(level: Level | null): void {
        this.running = level;
    }

    getCurrentPath(): string {
        return this.currentPath;
    }

    setCurrentPath(path: string): void {
        this.currentPath = path;
    }

    static isValidClassname(classname: unknown): boolean {
        return typeof classname === "function";
    }

    register(path: string, classname?: LevelConstructor): boolean {
        try {
            if (GameRunner.isValidClassname(classname)) {
                this.store[path] = classname;
            } else {
                this.store[path] = Level;
            }
            return true;
        } catch {
            return false;
        }
    }

    createNewLevel = (path: string, options?: GameRunnerStartOptions): Level => {
        const classname = this.get(path);
        const levelConfig: LevelProps = {
            ...options,
            path,
        };
        State._beginLevel();
        const level = new classname(levelConfig);

        return level;
    };

    assertReady(method: string): void {
        if (!this.levelReady) {
            throw new Error(`GameRunner.${method}: no level is running`);
        }
    }

    isPaused(): boolean {
        return this.levelReady && this.paused;
    }

    resumeAudioIfSuspended(): void {
        if (this.audioSuspended) {
            this.audioSuspended = false;
            Audio.resume();
        }
    }

    pause(options: GameRunnerPauseOptions = {}): void {
        this.assertReady("pause");

        if (this.paused) {
            return;
        }

        const level = this.getCurrentLevel();

        this.paused = true;
        Analytics._setPaused(true);
        level.__setPaused(true);
        Physics.pause();
        pauseAllTweens();
        if (options.audio !== false && Audio.hasContext()) {
            Audio.suspend();
            this.audioSuspended = true;
        }
        Input.setPaused(true);

        if (typeof level.onPause === "function") {
            level.onPause();
        }
        Universe.onPause();
    }

    resume(): void {
        this.assertReady("resume");

        if (!this.paused) {
            return;
        }

        const level = this.getCurrentLevel();

        this.paused = false;
        Analytics._setPaused(false);
        level.__setPaused(false);
        Physics.resume();
        resumeAllTweens();
        this.resumeAudioIfSuspended();
        Input.setPaused(false);
        Input.dispatchMissedReleases();

        if (typeof level.onResume === "function") {
            level.onResume();
        }
        Universe.onResume();
    }

    togglePause(options: GameRunnerPauseOptions = {}): void {
        this.assertReady("togglePause");

        if (this.paused) {
            this.resume();
        } else {
            this.pause(options);
        }
    }

    restart(): Promise<Level> {
        if (this.restartPromise) {
            return this.restartPromise;
        }

        this.assertReady("restart");

        const settle = () => {
            this.restartPromise = null;
        };

        this.restartPromise = new Promise<Level>((resolve, reject) => {
            setTimeout(() => {
                const fail = (error: unknown): void => {
                    removeLoadingScreen();
                    reject(error);
                };

                try {
                    requestLoadingScreen();
                    // Sent while the level is still running, so its play time is counted.
                    Analytics._levelRestarted();
                    // Level.dispose() disables Input and drops its devices; put them
                    // back before the new level's scripts run.
                    const inputWasEnabled = Input.isEnabled();
                    const inputOptions = Input.enableOptions;
                    this.disposeCurrentLevel();
                    if (inputWasEnabled) {
                        Input.enable(inputOptions);
                    }
                    this.start(this.currentPath, this.currentOptions)
                        .then(level => {
                            removeLoadingScreen();
                            resolve(level);
                        })
                        .catch(fail);
                } catch (error) {
                    fail(error);
                }
            }, 0);
        });
        this.restartPromise.then(settle, settle);

        return this.restartPromise;
    }

    disposeCurrentLevel = (): void => {
        if (this.paused) {
            this.resumeAudioIfSuspended();
            Input.setPaused(false);
            this.paused = false;
            Analytics._setPaused(false);
        }
        clearAllTweens();
        this.levelReady = false;
        UI.clear();
        this.running.dispose();
        State._endLevel();
        State._resetLevel();
        State.history.clear();
        this.running = null;
    };

    start = (path: string, options: GameRunnerStartOptions = {}): Promise<Level> => {
        return new Promise<Level>((resolve, reject) => {
            if (!this.has(path)) {
                reject(PATH_NOT_FOUND);
                return;
            }

            if (this.running) {
                // Before the new level exists, so its onCreate tracks carry the new path.
                // A level that never got ready was never started, so it isn't left.
                if (this.levelReady) {
                    Analytics._levelLeft(path);
                }
                this.disposeCurrentLevel();
            }

            this.setCurrentPath(path);
            Analytics._setPath(path);
            this.currentOptions = options;
            this.setCurrentLevel(this.createNewLevel(path, options));
            // Trigger events that arrive before onStart() wait for it: scripts add their
            // listeners there.
            Physics.holdTriggerEvents?.();
            // Built even when Config.ui().enabled is false, before init() so
            // onCreate, scripts and onStart can reach the widgets.
            UI.loadHUD(config.ui?.(path)?.hud);

            // A level that fails to start must not keep trigger events held.
            const fail = error => {
                Physics.releaseTriggerEvents?.();
                reject(error);
            };

            Physics.waitForState(PHYSICS_STATES.READY).then(() => {
                this.getCurrentLevel().prepareScene();
                this.getCurrentLevel()
                    .init()
                    .then(() => {
                        const levelData =
                            config.getLevelData(this.getCurrentLevel().getPath()) || {};

                        Importer.importLevelSnapshot(levelData)
                            .then(() => {
                                this.levelReady = true;
                                Analytics._levelReady(path);
                                try {
                                    if (typeof this.getCurrentLevel().onStart === "function") {
                                        this.getCurrentLevel().onStart();
                                    }
                                } finally {
                                    // Held trigger events go out in order, after onStart().
                                    Physics.releaseTriggerEvents?.();
                                }
                                resolve(this.getCurrentLevel());
                            })
                            .catch(fail);
                    })
                    .catch(fail);
            });
        });
    };
}

export default new GameRunner();
