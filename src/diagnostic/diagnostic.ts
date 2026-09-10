import { diagnosticProvider as appBinding } from "@src/features/appBinding";
import { diagnosticProvider as asset } from "@src/features/asset";
import { diagnosticProvider as auth } from "@src/features/auth";
import { diagnosticProvider as command } from "@src/features/command";
import { diagnosticProvider as config } from "@src/features/config";
import { diagnosticProvider as controllerAction } from "@src/features/controllerAction";
import { diagnosticProvider as env } from "@src/features/env";
import { diagnosticProvider as inertia } from "@src/features/inertia";
import { diagnosticProvider as middleware } from "@src/features/middleware";
import { diagnosticProvider as mix } from "@src/features/mix";
import { diagnosticProvider as requestInput } from "@src/features/requestInput";
import { diagnosticProvider as route } from "@src/features/route";
import { diagnosticProvider as storage } from "@src/features/storage";
import { diagnosticProvider as translation } from "@src/features/translation";
import { diagnosticProvider as view } from "@src/features/view";
import { config as getConfig } from "@src/support/config";
import { GeneratedConfigKey } from "@src/support/generated-config";
import * as vscode from "vscode";

const collection = vscode.languages.createDiagnosticCollection("laravel");

const providers: {
    provider: (doc: vscode.TextDocument) => Promise<vscode.Diagnostic[]>;
    configKey: GeneratedConfigKey;
}[] = [
    { provider: appBinding, configKey: "appBinding.diagnostics" },
    { provider: asset, configKey: "asset.diagnostics" },
    { provider: auth, configKey: "auth.diagnostics" },
    { provider: command, configKey: "command.diagnostics" },
    { provider: config, configKey: "config.diagnostics" },
    { provider: controllerAction, configKey: "controllerAction.diagnostics" },
    { provider: env, configKey: "env.diagnostics" },
    { provider: inertia, configKey: "inertia.diagnostics" },
    { provider: middleware, configKey: "middleware.diagnostics" },
    { provider: mix, configKey: "mix.diagnostics" },
    { provider: requestInput, configKey: "requestInput.diagnostics" },
    { provider: route, configKey: "route.diagnostics" },
    { provider: storage, configKey: "storage.diagnostics" },
    { provider: translation, configKey: "translation.diagnostics" },
    { provider: view, configKey: "view.diagnostics" },
];

/** The same call can be detected twice; saying it twice helps nobody. */
const distinct = (diagnostics: vscode.Diagnostic[]): vscode.Diagnostic[] => {
    const seen = new Set<string>();

    return diagnostics.filter((diagnostic) => {
        const key = `${diagnostic.range.start.line}:${diagnostic.range.start.character}:${diagnostic.message}`;

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    });
};

let refreshing: ReturnType<typeof setTimeout> | undefined;

/**
 * Repositories load in the background, so the first pass often ran against an empty
 * list and marked every key as missing. Debounced: they all finish around the same
 * moment, and one pass is enough for all of them.
 */
export const refreshDiagnostics = (): void => {
    clearTimeout(refreshing);

    refreshing = setTimeout(
        () => updateDiagnostics(vscode.window.activeTextEditor),
        500,
    );
};

export const updateDiagnostics = (
    editor: vscode.TextEditor | undefined,
): void => {
    collection.clear();

    const document = editor?.document;

    if (!document) {
        return;
    }

    if (!["php", "blade", "laravel-blade"].includes(document.languageId)) {
        return;
    }

    Promise.all(
        providers
            .filter((provider) => getConfig(provider.configKey, true))
            .map((provider) => provider.provider(document)),
    ).then((diagnostics) => {
        collection.set(document.uri, distinct(diagnostics.flat(2)));
    });
};
