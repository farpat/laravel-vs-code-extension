import { getModels } from "@src/repositories/models";
import { findHoverMatchesInDoc } from "@src/support/doc";
import { detectedRange, detectInDoc } from "@src/support/parser";
import { projectPath } from "@src/support/project";
import * as vscode from "vscode";
import { FeatureTag, HoverProvider, LinkProvider } from "..";

/**
 * Methods taking a relation name as their first argument, as listed by the Eloquent
 * completion provider.
 */
const RELATION_METHODS = [
    "doesntHave",
    "has",
    "load",
    "loadCount",
    "loadMissing",
    "orDoesntHave",
    "orHas",
    "orWhereDoesntHave",
    "orWhereHas",
    "whereDoesntHave",
    "whereHas",
    "with",
    "withCount",
    "withWhereHas",
];

/**
 * Built from the models found in the project: a relation name only means something
 * relative to the model the query started from.
 */
const toFind = (): FeatureTag => {
    return Object.keys(getModels().items).map((className) => ({
        class: className,
        method: RELATION_METHODS,
        argumentIndex: 0,
    }));
};

/**
 * Follows a dotted path such as `products.campaign`, moving to the related model at
 * each step, and returns the relation the last segment refers to.
 */
const relationAt = (className: string | null, path: string) => {
    let model = className ? getModels().items[className] : null;
    const segments = path.split(".");

    for (const name of segments.slice(0, -1)) {
        const relation = model?.relations.find((r) => r.name === name);

        model = relation ? getModels().items[relation.related] : null;

        if (!model) {
            return null;
        }
    }

    const last = segments[segments.length - 1];

    return model?.relations.find((r) => r.name === last) ?? null;
};

export const linkProvider: LinkProvider = (doc: vscode.TextDocument) => {
    return detectInDoc<vscode.DocumentLink, "string">(
        doc,
        toFind(),
        getModels,
        ({ param, item }) => {
            // @ts-ignore
            const relation = relationAt(item.className ?? null, param.value);

            if (!relation?.path || !relation.line) {
                return null;
            }

            // Underline only the last segment: `products.campaign` links `campaign`.
            const full = detectedRange(param);
            const dot = param.value.lastIndexOf(".");
            const range =
                dot === -1
                    ? full
                    : new vscode.Range(
                          full.start.translate(0, dot + 1),
                          full.end,
                      );

            return new vscode.DocumentLink(
                range,
                vscode.Uri.file(projectPath(relation.path)).with({
                    fragment: `L${relation.line}`,
                }),
            );
        },
    );
};

export const hoverProvider: HoverProvider = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): vscode.ProviderResult<vscode.Hover> => {
    return findHoverMatchesInDoc(
        doc,
        pos,
        toFind(),
        getModels,
        (match, { item }) => {
            // @ts-ignore
            const relation = relationAt(item.className ?? null, match);

            if (!relation) {
                return null;
            }

            const text = [`\`${relation.type}\` → \`${relation.related}\``];

            if (relation.path) {
                text.push(
                    `[${relation.path}](${vscode.Uri.file(
                        projectPath(relation.path),
                    ).with({ fragment: `L${relation.line}` })})`,
                );
            }

            return new vscode.Hover(
                new vscode.MarkdownString(text.join("\n\n")),
            );
        },
    );
};
