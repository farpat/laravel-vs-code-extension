"use strict";

import { referenceProvider as command } from "@src/features/command";
import { referenceProvider as config } from "@src/features/config";
import { referenceProvider as env } from "@src/features/env";
import { referenceProvider as job } from "@src/features/job";
import { referenceProvider as middleware } from "@src/features/middleware";
import { referenceProvider as routeName } from "@src/features/routeName";
import { referenceProvider as translationKey } from "@src/features/translationKey";
import { referenceProvider as viewName } from "@src/features/viewName";
import { GeneratedConfigKey } from "@src/support/generated-config";
import { config as getConfig } from "@src/support/config";
import { Usage } from "@src/support/usages";
import * as vscode from "vscode";

type ReferenceProviderFunc = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
) => Promise<Usage[]>;

const allProviders: Partial<Record<GeneratedConfigKey, ReferenceProviderFunc>> =
    {
        "command.references": command,
        "config.references": config,
        "env.references": env,
        "job.references": job,
        "middleware.references": middleware,
        "routeName.references": routeName,
        "translationKey.references": translationKey,
        "viewName.references": viewName,
    };

/**
 * Every usage the enabled sources know about at that position.
 */
export const usagesAt = async (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
): Promise<Usage[]> => {
    const results = await Promise.all(
        Object.entries(allProviders)
            .filter(([configKey]) =>
                getConfig(configKey as GeneratedConfigKey, true),
            )
            .map(([, provider]) => provider(doc, pos, token)),
    );

    return results.flat();
};

export const referenceProviders: vscode.ReferenceProvider[] = Object.entries(
    allProviders,
).map(([configKey, provider]) => ({
    provideReferences(
        doc: vscode.TextDocument,
        pos: vscode.Position,
        context: vscode.ReferenceContext,
        token: vscode.CancellationToken,
    ): vscode.ProviderResult<vscode.Location[]> {
        if (!getConfig(configKey as GeneratedConfigKey, true)) {
            return [];
        }

        return provider(doc, pos, token).then((usages) =>
            usages.map(({ location }) => location),
        );
    },
}));
