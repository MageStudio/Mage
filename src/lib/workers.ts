import { WORKERS_NOT_AVAILABLE } from "./messages";
import Features, { FEATURES } from "./features";

const BLOB_TYPE = "application/javascript";

export const createBlob = (task: (...args: any[]) => any): Blob =>
    new Blob(["(", task.toString(), ")()"], { type: BLOB_TYPE });

export const createWorker = (task: (...args: any[]) => any, message?: any): Worker | null => {
    if (Features.isFeatureSupported(FEATURES.WEBWORKER)) {
        const url = URL.createObjectURL(createBlob(task));
        const worker = new Worker(url);

        // Won't be needing this anymore
        URL.revokeObjectURL(url);

        if (message) {
            worker.postMessage(message);
        }

        return worker;
    } else {
        console.error(WORKERS_NOT_AVAILABLE);
        return null;
    }
};

export const createPromiseWorker = (task: (...args: any[]) => any, message?: any): Promise<any> => {
    return new Promise<any>((resolve, reject) => {
        const worker = createWorker(task, message);

        if (worker) {
            worker.onmessage = data => {
                resolve(data);
                worker.terminate();
            };
        } else {
            reject(WORKERS_NOT_AVAILABLE);
        }
    });
};
