import { relativePath } from "@src/support/project";
import { findUsages, Usage } from "@src/support/usages";
import * as vscode from "vscode";

/** Dotted view name of a Blade template, e.g. `resources/views/mail/welcome.blade.php`. */
const viewName = (doc: vscode.TextDocument): string | null => {
    const path = relativePath(doc.uri.fsPath);
    const match = path.match(/(?:^|\/)views\/(.+)\.blade\.php$/);

    return match ? match[1].split("/").join(".") : null;
};

export const hasUsages = (doc: vscode.TextDocument): boolean => {
    return viewName(doc) !== null;
};

export const referenceProvider = async (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
): Promise<Usage[]> => {
    const name = viewName(doc);

    if (name === null) {
        return [];
    }

    return findUsages({
        needles: [name],
        methods: [
            "view",
            "markdown",
            "make",
            "assertViewIs",
            "@include",
            "@extends",
            "@component",
        ],
        token,
    });
};
