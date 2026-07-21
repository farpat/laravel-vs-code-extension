import { repository } from "@src/repositories";
import { detectedRange, detectInDoc } from "@src/support/parser";
import * as vscode from "vscode";
import { FeatureTag, ValidDetectParamTypes } from "..";

const EXCLUDED = "{**/vendor/**,**/node_modules/**,**/storage/**,**/public/**}";

/**
 * Files are pre-filtered with a plain text search before the parser runs on them:
 * reading every PHP file of a project is cheap, parsing every one of them is not.
 */
const candidateFiles = async (
    needles: string[],
    token: vscode.CancellationToken,
): Promise<vscode.Uri[]> => {
    const files = await vscode.workspace.findFiles("**/*.php", EXCLUDED);
    const candidates: vscode.Uri[] = [];

    for (const file of files) {
        if (token.isCancellationRequested) {
            return [];
        }

        const content = await vscode.workspace.fs.readFile(file);
        const text = Buffer.from(content).toString("utf8");

        if (needles.some((needle) => text.includes(needle))) {
            candidates.push(file);
        }
    }

    return candidates;
};

/**
 * Find every call site matching `tags` whose detected string is accepted by `matches`.
 */
export const findUsages = async ({
    needles,
    tags,
    repo,
    matches,
    paramTypes = ["string"],
    token,
}: {
    needles: string[];
    tags: FeatureTag;
    repo: ReturnType<typeof repository>;
    matches: (value: string) => boolean;
    paramTypes?: ValidDetectParamTypes[];
    token: vscode.CancellationToken;
}): Promise<vscode.Location[]> => {
    const files = await candidateFiles(needles, token);
    const locations: vscode.Location[] = [];

    for (const file of files) {
        if (token.isCancellationRequested) {
            return locations;
        }

        const doc = await vscode.workspace.openTextDocument(file);

        const found = await detectInDoc<vscode.Location, "string" | "array">(
            doc,
            tags,
            repo,
            ({ param }) => {
                if (param.type !== "string" || !matches(param.value)) {
                    return null;
                }

                return new vscode.Location(file, detectedRange(param));
            },
            paramTypes,
        );

        locations.push(...found);
    }

    return locations;
};
