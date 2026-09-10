import { notFound, NotFoundCode } from "@src/diagnostic";
import AutocompleteResult from "@src/parser/AutocompleteResult";
import { getConfigPathByName, getConfigs } from "@src/repositories/configs";
import { config } from "@src/support/config";
import { findHoverMatchesInDoc } from "@src/support/doc";
import { detectedRange, detectInDoc } from "@src/support/parser";
import { wordMatchRegex } from "@src/support/patterns";
import { projectPath, relativePath } from "@src/support/project";
import { findUsages, spanAt, Usage } from "@src/support/usages";
import { attribute, contract, facade } from "@src/support/util";
import { AutocompleteParsingResult } from "@src/types";
import * as vscode from "vscode";
import {
    CompletionProvider,
    FeatureTag,
    HoverProvider,
    LinkProvider,
} from "..";

const toFind: FeatureTag = [
    { method: "config", argumentIndex: 0 },
    {
        class: attribute("Config"),
        argumentIndex: 0,
    },
    {
        class: [contract("Config\\Repository")],
        method: ["get", "prepend", "push"],
        argumentIndex: 0,
    },
    {
        class: [...facade("Config"), "config"],
        method: [
            "get",
            "getMany",
            "string",
            "integer",
            "boolean",
            "float",
            "array",
            "prepend",
            "push",
        ],
        argumentIndex: 0,
    },
];

const isCorrectIndexForMethod = (
    item: AutocompleteParsingResult.ContextValue,
    index: number,
) => {
    if (
        [
            "get",
            "getMany",
            "string",
            "integer",
            "boolean",
            "float",
            "array",
            "prepend",
            "push",
            "config",
            // @ts-ignore
        ].includes(item.methodName ?? "")
    ) {
        return index === 0;
    }

    return true;
};

const DECLARED_KEY = /^\s*['"]([^'"]+)['"]\s*=>/;

/**
 * Keys declared on the given line of a config file. The repository already knows the
 * file and line of every key, so no parsing of the config array is needed here.
 */
const keysAtPosition = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): string[] => {
    const file = relativePath(doc.uri.fsPath);

    return getConfigs()
        .items.configs.filter(
            (config) =>
                config.file === file &&
                config.line !== null &&
                Number(config.line) === pos.line + 1,
        )
        .map((config) => config.name);
};

export const hasUsages = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): boolean => {
    return keysAtPosition(doc, pos).length > 0;
};

/** The quoted key opening the line, not the `env(...)` call it is given as a value. */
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
        methods: [
            "config",
            "get",
            "getMany",
            "string",
            "integer",
            "boolean",
            "float",
            "array",
            "prepend",
            "push",
        ],
        withChildren: true,
        token,
    });
};

/**
 * `config('app.url')` reads a key, `config(['app.url' => $value])` writes one: in the
 * second form the key is the array key, so both name the same config entry.
 */
const processParam = <T>(
    param: AutocompleteParsingResult.ContextValue,
    cb: (value: AutocompleteParsingResult.StringValue) => T | null,
) => {
    if (param.type === "string") {
        return cb(param);
    }

    return (param as AutocompleteParsingResult.ArrayValue).children
        .map((child) => {
            // `hasKey` is declared by the parser types but not emitted by the binary,
            // so the key itself is what tells a map from a list.
            return child.key?.type === "string" ? cb(child.key) : null;
        })
        .filter((i: T | null) => i !== null);
};

export const linkProvider: LinkProvider = (doc: vscode.TextDocument) => {
    return detectInDoc<vscode.DocumentLink, "string" | "array">(
        doc,
        toFind,
        getConfigs,
        ({ param, item, index }) => {
            if (!isCorrectIndexForMethod(item, index)) {
                return null;
            }

            return processParam(param, (value) => {
                const configItem = getConfigs().items.configs.find(
                    (config) => config.name === value.value,
                );

                if (!configItem || !configItem.file) {
                    return null;
                }

                return new vscode.DocumentLink(
                    detectedRange(value),
                    vscode.Uri.file(projectPath(configItem.file)).with({
                        fragment: `L${configItem.line}`,
                    }),
                );
            });
        },
        ["string", "array"],
    );
};

export const hoverProvider: HoverProvider = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): vscode.ProviderResult<vscode.Hover> => {
    return findHoverMatchesInDoc(
        doc,
        pos,
        toFind,
        getConfigs,
        (match, { index, item }) => {
            if (!isCorrectIndexForMethod(item, index)) {
                return null;
            }

            const configItem = getConfigs().items.configs.find(
                (config) => config.name === match,
            );

            if (!configItem) {
                return null;
            }

            const text = [];

            if (configItem.value !== null) {
                const display =
                    configItem.value === ""
                        ? "[empty string]"
                        : configItem.value;

                text.push("`" + display + "`");
            }

            if (configItem.file) {
                text.push(
                    `[${configItem.file}](${vscode.Uri.file(
                        projectPath(configItem.file),
                    ).with({
                        fragment: `L${configItem.line}`,
                    })})`,
                );
            }

            if (text.length === 0) {
                return null;
            }

            return new vscode.Hover(
                new vscode.MarkdownString(text.join("\n\n")),
            );
        },
        ["string", "array"],
    );
};

export const diagnosticProvider = (
    doc: vscode.TextDocument,
): Promise<vscode.Diagnostic[]> => {
    return detectInDoc<vscode.Diagnostic, "string">(
        doc,
        toFind,
        getConfigs,
        ({ param, item, index }) => {
            if (!isCorrectIndexForMethod(item, index)) {
                return null;
            }

            const config = getConfigs().items.configs.find(
                (c) => c.name === param.value,
            );

            if (config) {
                return null;
            }

            const pathToFile = getConfigPathByName(param.value);

            const code: NotFoundCode = pathToFile
                ? {
                      value: "config",
                      target: vscode.Uri.file(projectPath(pathToFile)),
                  }
                : "config";

            return notFound("Config", param.value, detectedRange(param), code);
        },
    );
};

export const completionProvider: CompletionProvider = {
    tags() {
        return toFind;
    },

    provideCompletionItems(
        result: AutocompleteResult,
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
        context: vscode.CompletionContext,
    ): vscode.CompletionItem[] {
        if (!config("config.completion", true)) {
            return [];
        }

        if (result.func() === "getMany" && !result.currentParamIsArray()) {
            return [];
        }

        return getConfigs().items.configs.map((config) => {
            let completeItem = new vscode.CompletionItem(
                config.name,
                vscode.CompletionItemKind.Value,
            );

            completeItem.range = document.getWordRangeAtPosition(
                position,
                wordMatchRegex,
            );

            if (config.value) {
                completeItem.detail = config.value.toString();
            }

            return completeItem;
        });
    },
};
