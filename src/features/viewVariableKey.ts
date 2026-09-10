import { config } from "@src/support/config";
import {
    arrayKeysIn,
    findFunction,
    returnedArrayIn,
} from "@src/support/phpMembers";
import {
    declarationOfExpression,
    lastMemberOf,
} from "@src/support/phpType";
import { CallSiteVariable, passedVariables } from "@src/support/viewCallSites";
import * as vscode from "vscode";

/** `$pricing['` or `$pricing['month`, the opening quote already typed. */
const READING_KEY = /\$([A-Za-z_]\w*)\s*\[\s*(['"])(\w*)$/;

const spelledOut = (
    passed: CallSiteVariable[],
    name: string,
): CallSiteVariable | null => {
    return (
        passed.find(
            ({ variable }) => variable.name === name && variable.value !== "",
        ) ?? null
    );
};

/**
 * The array the call site hands over, spelled out on the spot or handed back by the
 * function it calls. Either way the keys are written down somewhere, which is all a
 * template needs to be completed.
 */
const literalFor = async ({
    variable,
    uri,
}: CallSiteVariable): Promise<string | null> => {
    if (variable.value.startsWith("[")) {
        return variable.value.slice(1, -1);
    }

    const declared = await declarationOfExpression(
        variable.value,
        uri,
        variable.valueOffset,
    );

    if (declared) {
        try {
            const source = await vscode.workspace.openTextDocument(
                declared.uri,
            );

            const found = returnedArrayIn(
                source.getText(),
                source.offsetAt(declared.range.start),
            );

            if (found !== null) {
                return found;
            }
        } catch (error) {
            // The index answers next, which is better than offering nothing.
        }
    }

    const member = lastMemberOf(variable.value);

    if (member === null) {
        return null;
    }

    const fallback = await findFunction(member);

    return fallback
        ? returnedArrayIn(fallback.source, fallback.offset)
        : null;
};

/**
 * `$pricing['…']` reads a key nobody declared in the template. The function the call
 * site calls builds that array, and its keys are the only honest completion for it.
 */
export const completionProvider: vscode.CompletionItemProvider = {
    async provideCompletionItems(
        doc: vscode.TextDocument,
        pos: vscode.Position,
        token: vscode.CancellationToken,
    ): Promise<vscode.CompletionItem[]> {
        if (!config("viewVariable.completion", true)) {
            return [];
        }

        const reading = doc
            .lineAt(pos.line)
            .text.slice(0, pos.character)
            .match(READING_KEY);

        if (!reading) {
            return [];
        }

        const passed = spelledOut(
            await passedVariables(doc, token),
            reading[1],
        );

        if (passed === null) {
            return [];
        }

        const literal = await literalFor(passed);

        if (literal === null) {
            return [];
        }

        return arrayKeysIn(literal).map(
            (key) =>
                new vscode.CompletionItem(
                    key,
                    vscode.CompletionItemKind.Field,
                ),
        );
    },
};
