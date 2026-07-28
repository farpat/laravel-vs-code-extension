import AutocompleteResult from "@src/parser/AutocompleteResult";
import { getFormRequests } from "@src/repositories/formRequests";
import { config } from "@src/support/config";
import { detect } from "@src/support/parser";
import { wordMatchRegex } from "@src/support/patterns";
import { facade } from "@src/support/util";
import { AutocompleteParsingResult } from "@src/types";
import * as vscode from "vscode";
import { CompletionProvider, FeatureTag } from "..";

/** Every way the current request is reached: injected, helper, facade. */
export const requestClasses = [
    "Illuminate\\Http\\Request",
    "request",
    ...facade("Request"),
];

/** Methods reading one input by name, the name always being the first argument. */
const readingMethods = [
    "anyFilled",
    "array",
    "boolean",
    "collect",
    "date",
    "enum",
    "except",
    "exists",
    "filled",
    "float",
    "has",
    "hasAny",
    "input",
    "integer",
    "isNotFilled",
    "json",
    "missing",
    "old",
    "only",
    "post",
    "query",
    "str",
    "string",
    "validated",
    "whenFilled",
    "whenHas",
    "whenMissing",
];

const toFind: FeatureTag = {
    class: requestClasses,
    method: readingMethods,
    argumentIndex: 0,
};

export interface InputKey {
    name: string;
    rules: string;
    line: number;
}

/** Calls declaring the inputs of the current request, with the index of their rules. */
const declaringCalls = [
    { classes: requestClasses, method: "validate", argumentIndex: 0 },
    { classes: facade("Validator"), method: "make", argumentIndex: 1 },
];

const isMethodCall = (
    node: AutocompleteParsingResult.ContextValue,
): node is AutocompleteParsingResult.MethodCall => {
    return node.type === "methodCall";
};

const rulesArrayOf = (
    node: AutocompleteParsingResult.MethodCall,
): AutocompleteParsingResult.ArrayValue | null => {
    const declaringCall = declaringCalls.find((call) => {
        return (
            call.method === node.methodName &&
            call.classes.includes(node.className ?? "")
        );
    });

    if (!declaringCall) {
        return null;
    }

    const argument = node.arguments.children[declaringCall.argumentIndex] as
        | AutocompleteParsingResult.Argument
        | undefined;

    const rules = argument?.children.find((child) => child.type === "array");

    return (rules as AutocompleteParsingResult.ArrayValue) ?? null;
};

/** `['sometimes', 'integer']` and `'sometimes|integer'` are the same rules to a reader. */
const rulesToString = (
    value: AutocompleteParsingResult.ContextValue,
): string => {
    if (value.type === "string") {
        return value.value;
    }

    if (value.type !== "array") {
        return "";
    }

    return value.children
        .map((item) => (item.value.type === "string" ? item.value.value : null))
        .filter((rule) => rule !== null)
        .join("|");
};

/** Keys declared by a `validate()` call in the document itself. */
export const inlineKeys = async (
    doc: vscode.TextDocument,
): Promise<InputKey[]> => {
    const results = await detect(doc);

    if (!Array.isArray(results)) {
        return [];
    }

    return results.filter(isMethodCall).flatMap((node) => {
        const rules = rulesArrayOf(node);

        if (!rules) {
            return [];
        }

        return rules.children
            .filter((item) => item.key?.type === "string" && item.key.start)
            .map((item) => ({
                name: item.key.value,
                rules: rulesToString(item.value),
                line: item.key.start!.line,
            }));
    });
};

/**
 * The parser hands back the calls of a document without their enclosing method, so the
 * method is located in the text instead: inputs declared by a sibling method of the same
 * controller belong to another request and must not be read here.
 */
const enclosingMethodLine = (
    doc: vscode.TextDocument,
    line: number,
): number => {
    const declaration = /\bfunction\s+\w+\s*\(/;

    for (let current = line; current >= 0; current--) {
        if (declaration.test(doc.lineAt(current).text)) {
            return current;
        }
    }

    return 0;
};

/** Inputs the request read on the given line is known to carry, closest declaration first. */
const keysAt = (
    doc: vscode.TextDocument,
    declaredInDoc: InputKey[],
    line: number,
    className: string | null,
): InputKey[] => {
    const methodLine = enclosingMethodLine(doc, line);

    return uniqueByName([
        ...declaredInDoc.filter(
            (key) => key.line >= methodLine && key.line <= line,
        ),
        ...formRequestKeys(className),
    ]);
};

/** Keys declared by the form request the current request is typed as. */
export const formRequestKeys = (className: string | null): InputKey[] => {
    const formRequest = getFormRequests().items[className ?? ""];

    if (!formRequest) {
        return [];
    }

    return formRequest.keys;
};

/**
 * A form request is a class of the project, so it can never be listed among the classes a
 * feature is looking for: it is recognized from the requests the application declares.
 */
export const isFormRequest = (className: string | null): boolean => {
    return getFormRequests().items[className ?? ""] !== undefined;
};

const uniqueByName = (keys: InputKey[]): InputKey[] => {
    const names = new Set<string>();

    return keys.filter((key) => {
        if (names.has(key.name)) {
            return false;
        }

        names.add(key.name);

        return true;
    });
};

export const completionProvider: CompletionProvider = {
    tags() {
        return toFind;
    },

    customCheck(result: AutocompleteResult) {
        if (!readingMethods.includes(result.func() ?? "")) {
            return false;
        }

        if (!result.isParamIndex(0)) {
            return false;
        }

        return isFormRequest(result.class());
    },

    async provideCompletionItems(
        result: AutocompleteResult,
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
        context: vscode.CompletionContext,
    ): Promise<vscode.CompletionItem[]> {
        if (!config("requestInput.completion", true)) {
            return [];
        }

        const keys = keysAt(
            document,
            await inlineKeys(document),
            position.line,
            result.class(),
        );

        return keys.map((key) => {
            const completeItem = new vscode.CompletionItem(
                key.name,
                vscode.CompletionItemKind.Value,
            );

            completeItem.range = document.getWordRangeAtPosition(
                position,
                wordMatchRegex,
            );

            completeItem.detail = key.rules;

            return completeItem;
        });
    },
};
