import { commandName } from "@src/commands";
import { config as getConfig } from "@src/support/config";
import * as vscode from "vscode";
import { usageSources } from "./sources";

/**
 * Offers "find usages" in the quick fix menu when the current file is a known
 * Laravel concept, so the reference search is discoverable without a shortcut.
 */
export class UsagesCodeActionProvider implements vscode.CodeActionProvider {
    public static readonly providedCodeActionKinds = [
        vscode.CodeActionKind.Empty,
    ];

    provideCodeActions(
        document: vscode.TextDocument,
        range: vscode.Range | vscode.Selection,
    ): vscode.CodeAction[] {
        return usageSources
            .filter((source) => getConfig(source.configKey, true))
            .filter((source) => source.hasUsages(document, range.start))
            .map((source) => {
                const action = new vscode.CodeAction(
                    source.title,
                    vscode.CodeActionKind.Empty,
                );

                action.command = {
                    command: commandName("laravel.findUsages"),
                    title: source.title,
                };

                return action;
            });
    }
}
