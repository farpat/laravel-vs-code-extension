import { relativePath } from "@src/support/project";
import { findUsages } from "@src/support/usages";
import * as vscode from "vscode";

/**
 * Dispatchable classes: jobs, but also anything else pushed onto the queue the same way.
 */
const DISPATCHABLE =
    /implements[^{]*\bShouldQueue\b|use\s+[^;]*\bDispatchable\b/;

const classNameOf = (doc: vscode.TextDocument): string | null => {
    const name = doc.getText().match(/^\s*(?:final\s+)?class\s+(\w+)/m);

    return name ? name[1] : null;
};

export const hasUsages = (doc: vscode.TextDocument): boolean => {
    return DISPATCHABLE.test(doc.getText()) && classNameOf(doc) !== null;
};

export const referenceProvider = async (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
): Promise<vscode.Location[]> => {
    const name = classNameOf(doc);

    if (!name || !DISPATCHABLE.test(doc.getText())) {
        return [];
    }

    const self = relativePath(doc.uri.fsPath);

    // Only the places that actually push the job: `new Job(...)` and `Job::dispatch()`.
    // Imports and type hints are references, but they are not usages.
    const locations = await findUsages({
        patterns: [
            `\\bnew\\s+\\\\?[\\w\\\\]*?(${name})\\s*\\(`,
            `\\b(${name})::dispatch\\w*\\s*\\(`,
        ],
        prefilter: [name],
        token,
    });

    return locations.filter(
        (location) => relativePath(location.uri.fsPath) !== self,
    );
};
