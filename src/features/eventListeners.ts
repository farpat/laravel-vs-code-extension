import { openFileCommand } from "@src/commands";
import { getEvents, type EventListener } from "@src/repositories/events";
import { projectPath } from "@src/support/project";
import * as vscode from "vscode";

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

export const listenersOf = (doc: vscode.TextDocument): EventListener[] => {
    const event = classIn(doc);

    return event ? (getEvents().items[event] ?? []) : [];
};

export const hasListeners = (doc: vscode.TextDocument): boolean => {
    return listenersOf(doc).length > 0;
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
 * Lists what an event class ends up calling.
 *
 * An event says nothing about who reacts to it — the wiring lives in a provider, in an
 * attribute or nowhere at all when it is auto-discovered — so the answer has to come from
 * the application itself.
 */
export const showListeners = async (): Promise<void> => {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
        return;
    }

    const event = classIn(editor.document);
    const listeners = listenersOf(editor.document);

    if (listeners.length === 0) {
        vscode.window.showInformationMessage(
            event
                ? `Nothing listens to ${event.split("\\").pop()}.`
                : "This file declares no class.",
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
            title: `${listeners.length} listener(s) of ${event?.split("\\").pop()}`,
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

/** Offers the list where the event is declared, next to the other Laravel searches. */
export class EventListenersCodeActionProvider
    implements vscode.CodeActionProvider
{
    public static readonly providedCodeActionKinds = [
        vscode.CodeActionKind.Empty,
    ];

    provideCodeActions(doc: vscode.TextDocument): vscode.CodeAction[] {
        const listeners = listenersOf(doc);

        if (listeners.length === 0) {
            return [];
        }

        const title = `Show ${listeners.length} listener(s)`;
        const action = new vscode.CodeAction(
            title,
            vscode.CodeActionKind.Empty,
        );

        action.command = { command: "laravel.showEventListeners", title };

        return [action];
    }
}
