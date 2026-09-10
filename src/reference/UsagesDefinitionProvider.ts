import { usagesAt } from "@src/reference/ReferenceProvider";
import { config as getConfig } from "@src/support/config";
import * as vscode from "vscode";
import { usageSources } from "./sources";

/**
 * A declaration has no definition to jump to, so the editor leaves it inert. Answering
 * with its usages turns the same ctrl+click into "where is this used", which is the
 * only question a declaration leaves open.
 */
export class UsagesDefinitionProvider implements vscode.DefinitionProvider {
    async provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
    ): Promise<vscode.LocationLink[]> {
        if (!getConfig("usages.definition", true)) {
            return [];
        }

        const origin = usageSources
            .filter((source) => getConfig(source.configKey, true))
            .map((source) => source.declarationRange?.(document, position))
            .find((range) => range !== null && range !== undefined);

        if (!origin) {
            return [];
        }

        const usages = await usagesAt(document, position, token);

        return usages.map(({ location }) => ({
            originSelectionRange: origin,
            targetUri: location.uri,
            targetRange: location.range,
        }));
    }
}
