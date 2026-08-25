import { notFound } from "@src/diagnostic";
import AutocompleteResult from "@src/parser/AutocompleteResult";
import { AuthItem, getPolicies } from "@src/repositories/auth";
import { config } from "@src/support/config";
import { findHoverMatchesInDoc } from "@src/support/doc";
import { detectedRange, detectInDoc } from "@src/support/parser";
import { wordMatchRegex } from "@src/support/patterns";
import { projectPath } from "@src/support/project";
import { contract, facade, relativeMarkdownLink } from "@src/support/util";
import { AutocompleteParsingResult } from "@src/types";
import * as fs from "fs";
import * as sysPath from "path";
import * as vscode from "vscode";
import {
    CompletionProvider,
    FeatureTag,
    HoverProvider,
    LinkProvider,
    ValidDetectParamTypes,
} from "..";

const toFind: FeatureTag = [
    {
        class: "Illuminate\\Routing\\Attributes\\Controllers\\Authorize",
        argumentIndex: 0,
    },
    {
        class: contract("Auth\\Access\\Gate"),
        method: [
            "has",
            "allows",
            "denies",
            "check",
            "any",
            "authorize",
            "inspect",
        ],
        argumentIndex: 0,
    },
    {
        class: facade("Gate"),
        method: [
            "has",
            "allows",
            "denies",
            "check",
            "any",
            "none",
            "authorize",
            "inspect",
        ],
        argumentIndex: 0,
    },
    {
        class: [...facade("Route"), ...facade("Auth")],
        method: ["can", "cannot"],
        argumentIndex: 0,
    },
    {
        method: ["@can", "@cannot", "@canany"],
        argumentIndex: 0,
    },
];

// The uri handed back by PHP is relative to the project root, so it must be
// resolved locally: running through Docker or a VM would otherwise link to a
// path that only exists inside the container. A policy living outside the
// project (a symlinked package) stays absolute and is used as is.
const policyUri = (item: AuthItem): vscode.Uri => {
    const localPath =
        sysPath.isAbsolute(item.uri) && fs.existsSync(item.uri)
            ? item.uri
            : projectPath(item.uri);

    return vscode.Uri.file(localPath).with({
        fragment: `L${item.line}`,
    });
};

const shortClassName = (className: string): string => {
    return className.split("\\").pop() ?? className;
};

// Everything the call still holds after the ability, stopping at the end of the
// call itself so a following statement never leaks into the lookup.
const argumentsAfterAbility = (text: string, offset: number): string => {
    let depth = 0;

    for (let index = offset; index < text.length; index++) {
        const character = text[index];

        if (character === "(" || character === "[") {
            depth++;
            continue;
        }

        if (character === ")" || character === "]") {
            if (depth === 0) {
                return text.substring(offset, index);
            }

            depth--;
            continue;
        }

        if (character === ";" && depth === 0) {
            return text.substring(offset, index);
        }
    }

    return text.substring(offset);
};

const modelVariableName = (statement: string): string | null => {
    const match = statement.match(/\$this->([a-zA-Z_]\w*)|\$([a-zA-Z_]\w*)/);

    if (!match) {
        return null;
    }

    return match[1] ?? match[2] ?? null;
};

// The parser only reports a class name when the model is written out
// (`Post::class`), so a variable has to be typed by reading its declaration.
const declaredTypeOf = (
    doc: vscode.TextDocument,
    variableName: string,
    offset: number,
): string | null => {
    const patterns = [
        // Parameter or constructor promoted property
        `[(,]\\s*(?:(?:public|protected|private|readonly)\\s+)*\\??([A-Za-z_][\\w\\\\]*)\\s+\\$${variableName}\\b`,
        // Typed property
        `(?:public|protected|private|static|readonly|var)\\s+(?:readonly\\s+)?\\??([A-Za-z_][\\w\\\\]*)\\s+\\$${variableName}\\b`,
        // Docblock annotation
        `@var\\s+\\??([A-Za-z_][\\w\\\\]*)\\s+\\$${variableName}\\b`,
        // Instantiation
        `\\$${variableName}\\s*=\\s*new\\s+\\\\?([A-Za-z_][\\w\\\\]*)`,
    ];

    const text = doc.getText();
    let closest: { index: number; className: string } | null = null;

    for (const pattern of patterns) {
        for (const match of text.matchAll(new RegExp(pattern, "g"))) {
            if (match.index === undefined || match[1] === undefined) {
                continue;
            }

            // A declaration after the call is a different scope, keep the
            // closest one above it.
            if (match.index > offset) {
                continue;
            }

            if (closest === null || match.index > closest.index) {
                closest = { index: match.index, className: match[1] };
            }
        }
    }

    return closest?.className ?? null;
};

// Where to start reading the call from: the end of the ability itself, so the
// ability value can never be mistaken for the model argument.
const anchorFromParam = (
    param:
        | AutocompleteParsingResult.StringValue
        | AutocompleteParsingResult.ArrayValue
        | string,
): vscode.Position | null => {
    if (typeof param === "string" || param.type !== "string") {
        return null;
    }

    const position = param.end ?? param.start;

    if (!position) {
        return null;
    }

    return new vscode.Position(position.line, position.column + 1);
};

const policyForVariable = (
    doc: vscode.TextDocument,
    anchor: vscode.Position | null,
    policies: AuthItem[],
): AuthItem | null => {
    if (anchor === null) {
        return null;
    }

    const offset = doc.offsetAt(anchor);
    const statement = argumentsAfterAbility(doc.getText(), offset);
    const variableName = modelVariableName(statement);

    if (variableName === null) {
        return null;
    }

    const className = declaredTypeOf(doc, variableName, offset);

    if (className === null) {
        return null;
    }

    const matches = policies.filter(
        (item) =>
            item.model !== null &&
            shortClassName(item.model) === shortClassName(className),
    );

    const targets = new Set(matches.map((item) => `${item.uri}:${item.line}`));

    // Two models sharing a class name can't be told apart, so no link is safer
    // than the wrong one.
    if (targets.size !== 1) {
        return null;
    }

    return matches[0];
};

const analyzeParam = (
    param:
        | AutocompleteParsingResult.StringValue
        | AutocompleteParsingResult.ArrayValue
        | string,
    item: AutocompleteParsingResult.ContextValue,
    index: number,
    doc: vscode.TextDocument,
    anchor: vscode.Position | null,
):
    | { missingReason: "not_found" | "wrong_model" | "ignored" }
    | {
          policies: AuthItem[];
          values: AutocompleteParsingResult.StringValue[] | { value: string }[];
          missingReason: null;
      } => {
    if (item.type !== "methodCall" && item.type !== "object") {
        return {
            missingReason: "ignored",
        };
    }

    if (item.type === "methodCall" && (!item.methodName || index !== 0)) {
        return {
            missingReason: "ignored",
        };
    }

    let values = [];

    if (typeof param === "string") {
        values.push({
            value: param,
        });
    } else if (param.type === "array") {
        values.push(
            ...param.children
                .map((child) => {
                    if (child.value.type === "string") {
                        return child.value;
                    }

                    return null;
                })
                .filter((v) => v !== null),
        );
    } else {
        values.push(param);
    }

    values = values.filter((value) => value.value !== "");

    if (values.length === 0) {
        return {
            missingReason: "not_found",
        };
    }

    const policies = values
        .map((value) => getPolicies().items.policies[value.value])
        .flat();

    if (
        item.type === "object" ||
        (item.type === "methodCall" && ["has"].includes(item.methodName ?? ""))
    ) {
        return {
            policies,
            values,
            missingReason: null,
        };
    }

    if (item.arguments.children.length < 2) {
        // We don't have a second argument, just ignore it for now
        return {
            missingReason: "ignored",
        };
    }

    // @ts-ignore
    const nextArg = item.arguments.children[1].children[0];
    let classArg: string | null = null;

    if (nextArg?.type === "array") {
        classArg = nextArg.children[0]?.value?.className;
    } else {
        classArg = nextArg?.className;
    }

    if (!classArg) {
        const fromVariable = policyForVariable(doc, anchor, policies);

        if (fromVariable === null) {
            // If it's not a class we can even identify, just ignore it
            return {
                missingReason: "ignored",
            };
        }

        return {
            policies: [fromVariable],
            values,
            missingReason: null,
        };
    }

    const found = policies.find((items) => items.model === classArg);

    if (!found) {
        return {
            missingReason: "wrong_model",
        };
    }

    return {
        policies: [found],
        values,
        missingReason: null,
    };
};

export const linkProvider: LinkProvider = (doc: vscode.TextDocument) => {
    return detectInDoc<vscode.DocumentLink, ValidDetectParamTypes>(
        doc,
        toFind,
        getPolicies,
        ({ param, item, index }) => {
            const result = analyzeParam(
                param,
                item,
                index,
                doc,
                anchorFromParam(param),
            );

            if (result.missingReason) {
                return null;
            }

            if (result.policies.length > 1) {
                // We can't link to multiple policies, just ignore it
                return null;
            }

            return result.policies
                .map((item) => {
                    return result.values
                        .map(
                            (
                                param:
                                    | AutocompleteParsingResult.StringValue
                                    | { value: string },
                            ) => {
                                return new vscode.DocumentLink(
                                    detectedRange(
                                        param as AutocompleteParsingResult.StringValue,
                                    ),
                                    policyUri(item),
                                );
                            },
                        )
                        .flat();
                })
                .flat();
        },
        ["array", "string"],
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
        getPolicies,
        (match, { index, item }) => {
            const result = analyzeParam(match, item, index, doc, pos);

            if (result.missingReason) {
                return null;
            }

            const text = result.policies.map((item) => {
                if (item.policy) {
                    return [
                        "`" + item.policy + "`",
                        relativeMarkdownLink(policyUri(item)),
                    ].join("\n\n");
                }

                return relativeMarkdownLink(policyUri(item));
            });

            return new vscode.Hover(
                new vscode.MarkdownString(text.join("\n\n")),
            );
        },
        ["array", "string"],
    );
};

export const diagnosticProvider = (
    doc: vscode.TextDocument,
): Promise<vscode.Diagnostic[]> => {
    return detectInDoc<vscode.Diagnostic, "string">(
        doc,
        toFind,
        getPolicies,
        ({ param, item, index }) => {
            const result = analyzeParam(
                param,
                item,
                index,
                doc,
                anchorFromParam(param),
            );

            if (result.missingReason === null || param.value === "") {
                return null;
            }

            if (result.missingReason === "not_found") {
                return notFound(
                    "Policy",
                    param.value,
                    detectedRange(param),
                    "auth",
                );
            }

            if (result.missingReason === "wrong_model") {
                return notFound(
                    "Policy/Model match",
                    param.value,
                    detectedRange(param),
                    "auth",
                );
            }

            return null;
        },
        ["array", "string"],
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
        if (!config("auth.completion", true)) {
            return [];
        }

        if (result.paramIndex() > 0) {
            return [];
        }

        return Object.entries(getPolicies().items.policies).map(
            ([key, value]) => {
                let completeItem = new vscode.CompletionItem(
                    key,
                    vscode.CompletionItemKind.Value,
                );

                completeItem.range = document.getWordRangeAtPosition(
                    position,
                    wordMatchRegex,
                );

                const policyClasses = value
                    .map((item) => item.policy)
                    .filter(String);

                if (policyClasses.length > 0) {
                    completeItem.detail = policyClasses.join("\n\n");
                }

                return completeItem;
            },
        );
    },
};
