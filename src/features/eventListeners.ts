import { openFileCommand } from "@src/commands";
import { getEvents, type EventListener } from "@src/repositories/events";
import { projectPath } from "@src/support/project";
import * as vscode from "vscode";
import { HoverProvider } from "..";

/**
 * The ways an event reaches the dispatcher. Each one names the class it carries, which is
 * all we read: whether that class is an event is answered by the application, not guessed
 * from the call.
 */
const DISPATCHES = [
    /\b(?:event|broadcast|dispatch)\s*\(\s*new\s+\\?([\w\\]+)/g,
    /\b(?:Event|Bus)::dispatch\w*\s*\(\s*new\s+\\?([\w\\]+)/g,
    /\b\\?([\w\\]+)::dispatch\w*\s*\(/g,
];

/** Fully qualified name of the class a PHP file declares. */
const classIn = (doc: vscode.TextDocument): string | null => {
    const text = doc.getText();
    const namespace = text.match(/^\s*namespace\s+([\w\\]+)\s*;/m);
    const name = text.match(
        /^\s*(?:final\s+|abstract\s+|readonly\s+)*class\s+(\w+)/m,
    );

    if (!name) {
        return null;
    }

    return namespace ? `${namespace[1]}\\${name[1]}` : name[1];
};

/**
 * The event a name written in a file refers to, resolved the way PHP resolves it: an
 * import, then the current namespace. Returns null when the application knows no such
 * event, which is also how a job or a plain class dispatched nearby is left alone.
 */
const eventNamed = (
    doc: vscode.TextDocument,
    written: string,
): string | null => {
    const events = getEvents().items;
    const short = written.split("\\").pop() ?? written;

    if (events[written]) {
        return written;
    }

    const text = doc.getText();
    const imported = text.match(
        new RegExp(`^\\s*use\\s+([\\w\\\\]+\\\\${short})\\s*;`, "m"),
    );

    if (imported && events[imported[1]]) {
        return imported[1];
    }

    const namespace = text.match(/^\s*namespace\s+([\w\\]+)\s*;/m);

    if (namespace && events[`${namespace[1]}\\${short}`]) {
        return `${namespace[1]}\\${short}`;
    }

    // Written without an import, from a namespace that is not the event's own: only worth
    // answering when a single known event bears that name.
    const known = Object.keys(events).filter(
        (fqn) => fqn.split("\\").pop() === short,
    );

    return known.length === 1 ? known[0] : null;
};

/** An event dispatched on a line, and where its name sits. */
interface DispatchSite {
    event: string;
    range: vscode.Range;
}

/** Every event dispatched on the given line. */
const dispatchesOn = (
    doc: vscode.TextDocument,
    line: number,
): DispatchSite[] => {
    const text = doc.lineAt(line).text;
    const sites: DispatchSite[] = [];

    for (const pattern of DISPATCHES) {
        pattern.lastIndex = 0;

        let match = pattern.exec(text);

        while (match !== null) {
            const written = match[1];
            const start = match.index + match[0].lastIndexOf(written);
            const event = eventNamed(doc, written);

            if (event) {
                sites.push({
                    event,
                    range: new vscode.Range(
                        line,
                        start,
                        line,
                        start + written.length,
                    ),
                });
            }

            match = pattern.exec(text);
        }
    }

    return sites;
};

export const listenersOf = (event: string | null): EventListener[] => {
    return event ? (getEvents().items[event] ?? []) : [];
};

/** The event in play at a position: the one dispatched there, or the one the file declares. */
const eventAt = (doc: vscode.TextDocument, line: number): string | null => {
    return dispatchesOn(doc, line)[0]?.event ?? classIn(doc);
};

const label = (listener: EventListener): string => {
    if (!listener.class) {
        return "$(symbol-event) Closure";
    }

    const name = listener.class.split("\\").pop();
    const method =
        listener.method && listener.method !== "handle"
            ? `::${listener.method}`
            : "";

    return `$(symbol-class) ${name}${method}`;
};

/**
 * Lists what an event ends up calling, from its own class or from where it is dispatched.
 *
 * An event says nothing about who reacts to it — the wiring lives in a provider, in an
 * attribute or nowhere at all when it is auto-discovered — so the answer has to come from
 * the application itself.
 */
export const showListeners = async (event?: string): Promise<void> => {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
        return;
    }

    const target =
        event ?? eventAt(editor.document, editor.selection.active.line);
    const listeners = listenersOf(target);

    if (listeners.length === 0) {
        vscode.window.showInformationMessage(
            target
                ? `Nothing listens to ${target.split("\\").pop()}.`
                : "No event here.",
        );

        return;
    }

    const picked = await vscode.window.showQuickPick(
        listeners.map((listener) => ({
            label: label(listener),
            description: listener.queued ? "queued" : "",
            detail: listener.path ?? "",
            listener,
        })),
        {
            title: `${listeners.length} listener(s) of ${target?.split("\\").pop()}`,
            matchOnDescription: true,
            matchOnDetail: true,
        },
    );

    if (!picked?.listener.path) {
        return;
    }

    openFileCommand(
        vscode.Uri.file(projectPath(picked.listener.path)),
        Math.max((picked.listener.line ?? 1) - 1, 0),
        0,
    );
};

/** Reading a dispatch, what matters is what it triggers — so it is written right there. */
export const hoverProvider: HoverProvider = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): vscode.ProviderResult<vscode.Hover> => {
    const site = dispatchesOn(doc, pos.line).find((candidate) =>
        candidate.range.contains(pos),
    );

    if (!site) {
        return null;
    }

    const listeners = listenersOf(site.event);

    if (listeners.length === 0) {
        return null;
    }

    const lines = [`**${listeners.length} listener(s)**`];

    listeners.forEach((listener) => {
        const name = label(listener).replace(/^\$\([\w-]+\)\s*/, "");
        const queued = listener.queued ? " _(queued)_" : "";

        if (!listener.path) {
            lines.push(`- ${name}${queued}`);

            return;
        }

        const uri = vscode.Uri.file(projectPath(listener.path)).with({
            fragment: `L${listener.line ?? 1}`,
        });

        lines.push(`- [${name}](${uri})${queued}`);
    });

    return new vscode.Hover(
        new vscode.MarkdownString(lines.join("\n")),
        site.range,
    );
};

/** Offers the list where the event is declared and where it is dispatched. */
export class EventListenersCodeActionProvider
    implements vscode.CodeActionProvider
{
    public static readonly providedCodeActionKinds = [
        vscode.CodeActionKind.Empty,
    ];

    provideCodeActions(
        doc: vscode.TextDocument,
        range: vscode.Range | vscode.Selection,
    ): vscode.CodeAction[] {
        const event = eventAt(doc, range.start.line);
        const listeners = listenersOf(event);

        if (listeners.length === 0) {
            return [];
        }

        const title = `Show ${listeners.length} listener(s)`;
        const action = new vscode.CodeAction(
            title,
            vscode.CodeActionKind.Empty,
        );

        action.command = {
            command: "laravel.showEventListeners",
            title,
            arguments: [event],
        };

        return [action];
    }
}
