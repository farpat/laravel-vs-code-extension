import { repository } from ".";
import { runInLaravel, template } from "../support/php";

export interface EventListener {
    class: string | null;
    method: string | null;
    queued: boolean;
    path: string | null;
    line: number | null;
}

export interface EventListeners {
    [event: string]: EventListener[];
}

/**
 * Listeners as the application itself knows them, which is the only place they are all
 * together: the ones registered by a provider, the auto-discovered ones, the subscribers
 * and the closures.
 */
export const getEvents = repository<EventListeners>({
    load: () => runInLaravel<EventListeners>(template("events"), "Events"),
    pattern: [
        "app/Events/{,**/}*.php",
        "app/Listeners/{,**/}*.php",
        "app/Providers/{,**/}*.php",
        "bootstrap/app.php",
    ],
    itemsDefault: {},
});
