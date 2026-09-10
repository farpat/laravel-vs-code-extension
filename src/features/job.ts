import { relativePath } from "@src/support/project";
import { findUsages, onClassDeclaration, spanAt, Usage } from "@src/support/usages";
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

const DECLARED_CLASS = /\b(?:class|interface|trait|enum)\s+(\w+)/;

export const hasUsages = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): boolean => {
    return (
        onClassDeclaration(doc, pos) &&
        DISPATCHABLE.test(doc.getText()) &&
        classNameOf(doc) !== null
    );
};

/** The class name: the rest of the declaration line already resolves on its own. */
export const declarationRange = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): vscode.Range | null => {
    return hasUsages(doc, pos) ? spanAt(doc, pos, DECLARED_CLASS) : null;
};

export const referenceProvider = async (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
): Promise<Usage[]> => {
    const name = classNameOf(doc);

    if (!name || !DISPATCHABLE.test(doc.getText())) {
        return [];
    }

    const self = relativePath(doc.uri.fsPath);

    // Ordered by what people look for: where the job actually runs, then what merely
    // builds or asserts it. Imports and type hints are references, not usages.
    const usages = await findUsages({
        patterns: [
            {
                category: "Dispatched",
                pattern: `\\bdispatch\\w*\\s*\\(\\s*new\\s+\\\\?[\\w\\\\]*?(${name})\\b`,
            },
            {
                category: "Dispatched",
                pattern: `\\b(${name})::dispatch\\w*\\s*\\(`,
            },
            {
                category: "Asserted in tests",
                pattern: `\\bassert\\w*\\s*\\(\\s*\\\\?[\\w\\\\]*?(${name})::class`,
            },
            {
                category: "Instantiated",
                pattern: `\\bnew\\s+\\\\?[\\w\\\\]*?(${name})\\s*\\(`,
            },
        ],
        prefilter: [name],
        token,
    });

    return usages.filter(
        ({ location }) => relativePath(location.uri.fsPath) !== self,
    );
};
