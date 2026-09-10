import { relativePath } from "@src/support/project";
import { findUsages, spanAt, Usage } from "@src/support/usages";
import * as vscode from "vscode";

const NAME_CALL = /->name\(\s*['"]([^'"]+)['"]/;

/** Route name declared with `->name('...')` on the cursor line of a routes file. */
const nameAtPosition = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): string | null => {
    if (!relativePath(doc.uri.fsPath).startsWith("routes/")) {
        return null;
    }

    const declaration = doc.lineAt(pos.line).text.match(NAME_CALL);

    return declaration ? declaration[1] : null;
};

export const hasUsages = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): boolean => {
    return nameAtPosition(doc, pos) !== null;
};

/**
 * The name itself, quotes excluded. A click anywhere else on the line belongs to the
 * controller or the URI, which already have a definition of their own.
 */
export const declarationRange = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): vscode.Range | null => {
    return hasUsages(doc, pos) ? spanAt(doc, pos, NAME_CALL) : null;
};

export const referenceProvider = async (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
): Promise<Usage[]> => {
    const name = nameAtPosition(doc, pos);

    if (name === null) {
        return [];
    }

    return findUsages({
        needles: [name],
        methods: ["route", "signedRoute", "to_route", "temporarySignedRoute"],
        token,
    });
};
