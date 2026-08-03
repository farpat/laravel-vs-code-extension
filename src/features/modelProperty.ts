import { getModels } from "@src/repositories/models";
import { config } from "@src/support/config";
import { info } from "@src/support/logger";
import * as vscode from "vscode";
import { Eloquent } from "..";

/** A relation read as a property, right before the cursor: `$invoice->cus`. */
const RECEIVER = /\$(\w+)\s*\??->\w*$/;

/** Relations returning several records: everything else hands back a single model, or null. */
const MANY = /many/i;

const TYPE = String.raw`\\?[\w\\]+`;

/**
 * How a variable announces its type, most explicit first: a docblock, a promoted or plain
 * property, a parameter, then what it was assigned.
 */
const declarations = (variable: string): RegExp[] => [
    new RegExp(`@var\\s+\\??(${TYPE})\\s+\\$${variable}\\b`),
    new RegExp(
        `(?:public|protected|private)\\s+(?:readonly\\s+)?\\??(${TYPE})\\s+\\$${variable}\\b`,
    ),
    new RegExp(`\\(\\s*[^)]*?\\??(${TYPE})\\s+\\$${variable}\\b`, "s"),
    new RegExp(`\\$${variable}\\s*=\\s*new\\s+(${TYPE})\\s*\\(`),
    new RegExp(`\\$${variable}\\s*=\\s*(${TYPE})::`),
];

let hasWarned = false;

/**
 * Said once: with no model loaded, nothing here can answer, and the reason lies in how the
 * project is read — not in what was typed.
 */
const warnOnce = (): void => {
    if (hasWarned) {
        return;
    }

    hasWarned = true;
    info("No Eloquent model loaded: relations cannot be completed.");
};

/** Models by short name, dropping the ones two classes would answer to. */
const byShortName = (): Map<string, Eloquent.Model | null> => {
    const found = new Map<string, Eloquent.Model | null>();

    Object.entries(getModels().items).forEach(([fqn, model]) => {
        const short = fqn.split("\\").pop() as string;

        found.set(short, found.has(short) ? null : model);
    });

    return found;
};

/** The model a type name refers to, resolved through the imports of the file it is written in. */
const modelNamed = (
    doc: vscode.TextDocument,
    written: string,
): Eloquent.Model | null => {
    const models = getModels().items;
    const name = written.replace(/^\\/, "");

    if (models[name]) {
        return models[name];
    }

    const short = name.split("\\").pop() as string;
    const text = doc.getText();
    const imported = text.match(
        new RegExp(`^\\s*use\\s+([\\w\\\\]+\\\\${short})\\s*;`, "m"),
    );

    if (imported && models[imported[1]]) {
        return models[imported[1]];
    }

    const namespace = text.match(/^\s*namespace\s+([\w\\]+)\s*;/m);

    if (namespace && models[`${namespace[1]}\\${short}`]) {
        return models[`${namespace[1]}\\${short}`];
    }

    return byShortName().get(short) ?? null;
};

/** What the language server makes of the variable: it sees the whole project, we only see this file. */
const fromLanguageServer = async (
    doc: vscode.TextDocument,
    position: vscode.Position,
): Promise<Eloquent.Model | null> => {
    const hovers =
        (await vscode.commands.executeCommand<vscode.Hover[]>(
            "vscode.executeHoverProvider",
            doc.uri,
            position,
        )) ?? [];

    const text = hovers
        .flatMap((hover) => hover.contents)
        .map((content) =>
            typeof content === "string" ? content : content.value,
        )
        .join("\n");

    for (const written of text.match(/[\w\\]+/g) ?? []) {
        const found = modelNamed(doc, written);

        if (found) {
            return found;
        }
    }

    return null;
};

/** What the file itself says, when the language server has nothing to offer. */
const fromDocument = (
    doc: vscode.TextDocument,
    variable: string,
): Eloquent.Model | null => {
    const text = doc.getText();

    if (variable === "this") {
        const declared = text.match(
            /^\s*(?:final\s+|abstract\s+|readonly\s+)*class\s+(\w+)/m,
        );

        return declared ? modelNamed(doc, declared[1]) : null;
    }

    for (const pattern of declarations(variable)) {
        const written = pattern.exec(text);
        const found = written ? modelNamed(doc, written[1]) : null;

        if (found) {
            return found;
        }
    }

    return null;
};

/**
 * Last resort: a variable named after a model usually holds one. Nothing else is left to
 * read when the type comes from a call the file does not show, as in
 * `$invoice = $this->invoices->recordPayment(…)`.
 */
const fromVariableName = (variable: string): Eloquent.Model | null => {
    const pascal = variable
        .split(/[_\s]+/)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join("");

    return byShortName().get(pascal) ?? null;
};

const toCompletionItem = (
    relation: Eloquent.Relation,
): vscode.CompletionItem => {
    const item = new vscode.CompletionItem(
        relation.name,
        vscode.CompletionItemKind.Property,
    );

    const related = relation.related.split("\\").pop();

    item.detail = MANY.test(relation.type)
        ? `Collection<${related}>`
        : `?${related}`;
    item.documentation = new vscode.MarkdownString(
        `\`${relation.type}\` → \`${relation.related}\``,
    );

    return item;
};

/**
 * Completes the relations read as properties, which nothing else can offer: `customer()`
 * is a method the language server knows, but `$invoice->customer` is an attribute Eloquent
 * only builds at runtime.
 */
export class ModelPropertyCompletionProvider
    implements vscode.CompletionItemProvider
{
    async provideCompletionItems(
        doc: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
    ): Promise<vscode.CompletionItem[]> {
        if (!config("modelProperty.completion", true)) {
            return [];
        }

        const before = doc.getText(
            new vscode.Range(new vscode.Position(position.line, 0), position),
        );
        const receiver = RECEIVER.exec(before);

        if (!receiver) {
            return [];
        }

        if (Object.keys(getModels().items).length === 0) {
            warnOnce();

            return [];
        }

        const variable = receiver[1];
        const model =
            (await fromLanguageServer(
                doc,
                new vscode.Position(position.line, (receiver.index ?? 0) + 1),
            )) ??
            fromDocument(doc, variable) ??
            fromVariableName(variable);

        if (!model || token.isCancellationRequested) {
            return [];
        }

        return model.relations.map(toCompletionItem);
    }
}
