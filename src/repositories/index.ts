import * as vscode from "vscode";
import {
    type FileEvent,
    WatcherPattern,
    defaultFileEvents,
    loadAndWatch,
} from "../support/fileWatcher";

const loaded = new vscode.EventEmitter<void>();

/**
 * Fires whenever a repository finishes loading, first time or after a file change.
 * Anything computed from a repository ran too early until this says otherwise.
 */
export const onRepositoryLoaded = loaded.event;

export const repository = <T>({
    load,
    pattern,
    itemsDefault,
    fileWatcherEvents = defaultFileEvents,
    reloadOnComposerChanges = true,
}: {
    load: () => Promise<T>;
    pattern: WatcherPattern;
    itemsDefault: T;
    fileWatcherEvents?: FileEvent[];
    reloadOnComposerChanges?: boolean;
}) => {
    let items: T = itemsDefault;
    let hasLoaded = false;

    loadAndWatch(
        () => {
            load()
                .then((result) => {
                    if (typeof result === "undefined") {
                        throw new Error("Failed to load items");
                    }

                    items = result;
                    hasLoaded = true;
                    loaded.fire();
                })
                .catch((e) => {
                    console.error(e);
                });
        },
        pattern,
        fileWatcherEvents,
        reloadOnComposerChanges,
    );

    const whenLoaded = async (callback: (items: T) => any, maxTries = 20) => {
        let tries = 0;

        while (!hasLoaded && tries < maxTries) {
            tries++;
            await new Promise((resolve) => setTimeout(resolve, 100));
        }

        if (hasLoaded) {
            return callback(items);
        }
    };

    return () => ({
        loaded: hasLoaded,
        items,
        whenLoaded,
    });
};
