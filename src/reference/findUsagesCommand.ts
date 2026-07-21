import { usagesAt } from "@src/reference/ReferenceProvider";
import { Usage } from "@src/support/usages";
import { relativePath } from "@src/support/project";
import * as vscode from "vscode";

const MAX_LABEL = 100;

interface UsageItem extends vscode.QuickPickItem {
    location?: vscode.Location;
}

const codeAt = async (location: vscode.Location): Promise<string> => {
    const doc = await vscode.workspace.openTextDocument(location.uri);
    const code = doc.lineAt(location.range.start.line).text.trim();

    return code.length > MAX_LABEL ? `${code.slice(0, MAX_LABEL)}…` : code;
};

/**
 * Grouped by file: one separator holding the path, then two lines per usage. Repeating
 * the full path on every row squeezes the code out and is unreadable.
 */
const toItems = async (usages: Usage[]): Promise<UsageItem[]> => {
    const sorted = [...usages].sort((a, b) =>
        a.location.uri.fsPath === b.location.uri.fsPath
            ? a.location.range.start.line - b.location.range.start.line
            : a.location.uri.fsPath.localeCompare(b.location.uri.fsPath),
    );

    // Grouped by what the code does with the key when the source says so, by file
    // otherwise: a flat list of a dozen hits reads as noise either way.
    const groupOf = (usage: Usage) =>
        usage.category ?? relativePath(usage.location.uri.fsPath);

    const groups = [...new Set(sorted.map(groupOf))];
    const items: UsageItem[] = [];

    for (const group of groups) {
        const inGroup = sorted.filter((usage) => groupOf(usage) === group);

        items.push({
            label: `${group}${inGroup[0].category ? ` (${inGroup.length})` : ""}`,
            kind: vscode.QuickPickItemKind.Separator,
        });

        for (const { location } of inGroup) {
            const file = relativePath(location.uri.fsPath);

            items.push({
                label: `$(file-code)  ${file.split("/").pop()}`,
                description: `${file} · line ${location.range.start.line + 1}`,
                detail: `        ${await codeAt(location)}`,
                location,
            });
        }
    }

    return items;
};

export const findUsagesCommand = async () => {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
        return;
    }

    // No progress indicator: the search runs off an in-memory index and is over in
    // milliseconds, so the indicator only ever flashed.
    const source = new vscode.CancellationTokenSource();
    const locations = await usagesAt(
        editor.document,
        editor.selection.active,
        source.token,
    ).finally(() => source.dispose());

    if (locations.length === 0) {
        vscode.window.showInformationMessage("No usages found.");

        return;
    }

    const picked = await vscode.window.showQuickPick(await toItems(locations), {
        placeHolder: `${locations.length} usages`,
        matchOnDescription: true,
        matchOnDetail: true,
    });

    if (!picked?.location) {
        return;
    }

    await vscode.window.showTextDocument(picked.location.uri, {
        selection: picked.location.range,
    });
};
