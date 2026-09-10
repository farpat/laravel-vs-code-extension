import { commandName } from "@src/commands";
import { usagesAt } from "@src/reference/ReferenceProvider";
import { config as getConfig } from "@src/support/config";
import * as vscode from "vscode";
import { usageSources } from "./sources";

/** resolveCodeLens is handed the lens alone, so each one carries its own document. */
class UsageCodeLens extends vscode.CodeLens {
    constructor(
        range: vscode.Range,
        public readonly document: vscode.TextDocument,
    ) {
        super(range);
    }
}

const usageLabel = (count: number): string => {
    return count === 1 ? "1 usage" : `${count} usages`;
};

/**
 * A declaration says nothing about who reads it. Counting the usages above the line
 * turns "is this route still called anywhere" into something the file answers itself.
 * The count is left to resolveCodeLens: VS Code only resolves what it puts on screen,
 * and a routes file holds hundreds of declarations.
 */
export class UsagesCodeLensProvider implements vscode.CodeLensProvider {
    provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        if (!getConfig("usages.codeLens", true)) {
            return [];
        }

        const enabled = usageSources.filter(
            (source) =>
                source.codeLens !== false && getConfig(source.configKey, true),
        );

        if (enabled.length === 0) {
            return [];
        }

        const lenses: UsageCodeLens[] = [];

        for (let line = 0; line < document.lineCount; line++) {
            const position = new vscode.Position(line, 0);
            const declares = enabled.some((source) =>
                source.hasUsages(document, position),
            );

            if (declares) {
                lenses.push(
                    new UsageCodeLens(document.lineAt(line).range, document),
                );
            }
        }

        return lenses;
    }

    async resolveCodeLens(
        codeLens: vscode.CodeLens,
        token: vscode.CancellationToken,
    ): Promise<vscode.CodeLens> {
        if (!(codeLens instanceof UsageCodeLens)) {
            return codeLens;
        }

        const position = codeLens.range.start;
        const usages = await usagesAt(codeLens.document, position, token);

        codeLens.command = {
            command: commandName("laravel.findUsages"),
            title:
                usages.length === 0 ? "No usages" : usageLabel(usages.length),
            arguments: [codeLens.document.uri, position],
        };

        return codeLens;
    }
}
