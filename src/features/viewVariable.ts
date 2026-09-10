import { config } from "@src/support/config";
import { localTypeOf } from "@src/support/phpType";
import { indexedText } from "@src/support/usages";
import {
    CallSiteVariable,
    passedVariables,
    positionOf,
} from "@src/support/viewCallSites";
import * as vscode from "vscode";

/** `$pric` being typed: the completion replaces the dollar sign along with the name. */
const TYPED_VARIABLE = /\$[A-Za-z_]\w*$|\$$/;

/** `$pricing` under the cursor, dollar sign included. */
const VARIABLE_AT_POSITION = /\$[A-Za-z_]\w*/;

const UNKNOWN = "Passed to this view";

/** `\App\Models\Customer` reads as `Customer` in a one-line detail. */
const shortName = (type: string): string => {
    return type.split("\\").filter(Boolean).pop() ?? type;
};

/**
 * The type the first call site that spells the value out gives it. Only the answers the
 * project holds itself are asked for: a completion list resolves every name it shows, and
 * waiting on the language server that many times would be felt.
 */
const typeOfName = async (
    passed: CallSiteVariable[],
    name: string,
): Promise<string | null> => {
    const found = passed.find(
        ({ variable }) => variable.name === name && variable.value !== "",
    );

    return found
        ? localTypeOf(
              found.variable.value,
              found.uri,
              found.variable.valueOffset,
          )
        : null;
};

/**
 * A template never declares the data it renders, so the editor has nothing to complete
 * from. Reading the call sites gives back what the controller promised to pass.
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

        const typed = doc
            .lineAt(pos.line)
            .text.slice(0, pos.character)
            .match(TYPED_VARIABLE);

        if (!typed) {
            return [];
        }

        const range = new vscode.Range(
            pos.translate(0, -typed[0].length),
            pos,
        );

        const passed = await passedVariables(doc, token);
        const names = [
            ...new Set(passed.map(({ variable }) => variable.name)),
        ];

        return Promise.all(
            names.map(async (name) => {
                const item = new vscode.CompletionItem(
                    `$${name}`,
                    vscode.CompletionItemKind.Variable,
                );

                const type = await typeOfName(passed, name);

                // No documentation on purpose: VS Code hides the detail of the
                // focused item as soon as it has any, which is when it is read.
                item.detail = type === null ? UNKNOWN : shortName(type);
                item.range = range;

                return item;
            }),
        );
    },
};

/**
 * The template only reads the variable, so the editor has no declaration to jump to.
 * The keys of the render calls are the closest thing to one.
 */
export const definitionProvider: vscode.DefinitionProvider = {
    async provideDefinition(
        doc: vscode.TextDocument,
        pos: vscode.Position,
        token: vscode.CancellationToken,
    ): Promise<vscode.LocationLink[]> {
        if (!config("viewVariable.completion", true)) {
            return [];
        }

        const origin = doc.getWordRangeAtPosition(pos, VARIABLE_AT_POSITION);

        if (!origin) {
            return [];
        }

        const name = doc.getText(origin).slice(1);
        const passed = await passedVariables(doc, token);
        const links: vscode.LocationLink[] = [];

        for (const { variable, uri } of passed) {
            if (variable.name !== name) {
                continue;
            }

            const text = await indexedText(uri);

            if (text === null) {
                continue;
            }

            const start = positionOf(text, variable.offset);

            links.push({
                originSelectionRange: origin,
                targetUri: uri,
                targetRange: new vscode.Range(
                    start,
                    start.translate(0, name.length),
                ),
            });
        }

        return links;
    },
};
