import { getTranslations } from "@src/repositories/translations";
import { findUsages, spanAt, Usage } from "@src/support/usages";
import * as vscode from "vscode";

const DECLARED_KEY = /^\s*['"]([^'"]+)['"]\s*=>/;

/**
 * Translation keys declared on the cursor line, across every locale file. A key such as
 * `auth.failed` is defined once per language, so any locale line pointing here counts.
 */
const keysAtPosition = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): string[] => {
    const file = doc.uri.fsPath;
    const translations = getTranslations().items.translations;

    return Object.entries(translations)
        .filter(([, locales]) =>
            Object.values(locales).some(
                (item) => item.path === file && item.line === pos.line + 1,
            ),
        )
        .map(([key]) => key);
};

export const hasUsages = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): boolean => {
    return keysAtPosition(doc, pos).length > 0;
};

/** The quoted key opening the line, not the translated sentence it points at. */
export const declarationRange = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): vscode.Range | null => {
    return hasUsages(doc, pos) ? spanAt(doc, pos, DECLARED_KEY) : null;
};

export const referenceProvider = async (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    token: vscode.CancellationToken,
): Promise<Usage[]> => {
    const keys = keysAtPosition(doc, pos);

    if (keys.length === 0) {
        return [];
    }

    return findUsages({
        needles: keys,
        methods: ["__", "trans", "trans_choice", "@lang"],
        token,
    });
};
