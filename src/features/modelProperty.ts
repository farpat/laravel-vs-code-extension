import { getModels } from "@src/repositories/models";
import { config } from "@src/support/config";
import * as vscode from "vscode";
import { Eloquent } from "..";

/** A relation read as a property, right before the cursor: `$invoice->cus`. */
const RECEIVER = /\$(\w+)\s*\??->\w*$/;

/** Relations returning several records: everything else hands back a single model, or null. */
const MANY = /many/i;

/** The model a variable holds, as the PHP language server understands it. */
const modelOf = async (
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

    const models = getModels().items;
    const byShortName = new Map<string, Eloquent.Model | null>();

    Object.entries(models).forEach(([fqn, model]) => {
        const short = fqn.split("\\").pop() as string;

        // A name borne by two models says nothing: reading it would be a guess.
        byShortName.set(short, byShortName.has(short) ? null : model);
    });

    for (const written of text.match(/[\w\\]+/g) ?? []) {
        const found =
            models[written.replace(/^\\/, "")] ??
            byShortName.get(written.split("\\").pop() as string);

        if (found) {
            return found;
        }
    }

    return null;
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
 *
 * The type of the variable is asked of the language server rather than worked out here:
 * whatever it took to know it — a type hint, an assignment, a docblock — is already done.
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

        const model = await modelOf(
            doc,
            new vscode.Position(position.line, (receiver.index ?? 0) + 1),
        );

        if (!model || token.isCancellationRequested) {
            return [];
        }

        return model.relations.map(toCompletionItem);
    }
}
