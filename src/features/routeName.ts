import { relativePath } from "@src/support/project";
import { findUsages, Usage } from "@src/support/usages";
import * as vscode from "vscode";

/** Route name declared with `->name('...')` on the cursor line of a routes file. */
const nameAtPosition = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): string | null => {
    if (!relativePath(doc.uri.fsPath).startsWith("routes/")) {
        return null;
    }

    const declaration = doc
        .lineAt(pos.line)
        .text.match(/->name\(\s*['"]([^'"]+)['"]/);

    return declaration ? declaration[1] : null;
};

export const hasUsages = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): boolean => {
    return nameAtPosition(doc, pos) !== null;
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
