"use strict";

import { referenceProvider as middleware } from "@src/features/middleware";
import { GeneratedConfigKey } from "@src/support/generated-config";
import { config as getConfig } from "@src/support/config";
import * as vscode from "vscode";

type ReferenceProviderFunc = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
) => Promise<vscode.Location[]>;

const allProviders: Partial<Record<GeneratedConfigKey, ReferenceProviderFunc>> =
    {
        "middleware.references": middleware,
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

        return provider(doc, pos, token);
    },
}));
