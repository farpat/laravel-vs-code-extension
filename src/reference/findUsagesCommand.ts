import { usagesAt } from "@src/reference/ReferenceProvider";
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
const toItems = async (locations: vscode.Location[]): Promise<UsageItem[]> => {
    const sorted = [...locations].sort((a, b) =>
        a.uri.fsPath === b.uri.fsPath
            ? a.range.start.line - b.range.start.line
            : a.uri.fsPath.localeCompare(b.uri.fsPath),
    );

    const items: UsageItem[] = [];
    let currentFile = "";

    for (const location of sorted) {
        const file = relativePath(location.uri.fsPath);

        if (file !== currentFile) {
            currentFile = file;

            items.push({
                label: file,
                kind: vscode.QuickPickItemKind.Separator,
            });
        }

        items.push({
            label: `$(file-code)  ${file.split("/").pop()}`,
            description: `line ${location.range.start.line + 1}`,
            detail: `        ${await codeAt(location)}`,
            location,
        });
    }

    return items;
};

export const findUsagesCommand = async () => {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
        return;
    }

    const source = new vscode.CancellationTokenSource();

    const locations = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Window,
            title: "Laravel: searching usages",
            cancellable: true,
        },
        (_progress, token) => {
            token.onCancellationRequested(() => source.cancel());

            return usagesAt(
                editor.document,
                editor.selection.active,
                source.token,
            );
        },
    );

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
