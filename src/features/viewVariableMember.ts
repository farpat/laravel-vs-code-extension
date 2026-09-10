import { getModels } from "@src/repositories/models";
import { config } from "@src/support/config";
import {
    findDeclaration,
    Member,
    publicMembersOf,
} from "@src/support/phpMembers";
import { typeDeclarationOf, typeOfExpression } from "@src/support/phpType";
import { CallSiteVariable, passedVariables } from "@src/support/viewCallSites";
import * as vscode from "vscode";

/** `$pricing->` or `$pricing->toA`, the arrow already typed. */
const READING_MEMBER = /\$([A-Za-z_]\w*)\s*\??->\s*(\w*)$/;

/** The first call site that spells the value out: `compact()` names without saying. */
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
 * What an Eloquent model answers to, which its own file never says: the columns come
 * from the database and the relations from methods a template never calls by name.
 */
const modelMembers = (type: string): Member[] | null => {
    const wanted = type.replace(/^\\/, "");
    const model = Object.values(getModels().items).find(
        (candidate) => candidate.class.replace(/^\\/, "") === wanted,
    );

    if (!model) {
        return null;
    }

    const attributes = model.attributes.map((attribute) => ({
        name: attribute.name,
        kind: vscode.CompletionItemKind.Property,
        detail: attribute.cast ?? attribute.type,
    }));

    const relations = model.relations.map((relation) => ({
        name: relation.name,
        kind: vscode.CompletionItemKind.Reference,
        detail: `${relation.type} ${relation.related}`,
    }));

    return [...attributes, ...relations];
};

/**
 * What can be read on the variable. A model is asked of the framework, since its columns
 * live in the database; anything else is read from the class the type points at.
 */
const membersOf = async ({
    variable,
    uri,
}: CallSiteVariable): Promise<Member[]> => {
    const type = await typeOfExpression(
        variable.value,
        uri,
        variable.valueOffset,
    );

    if (type !== null) {
        const model = modelMembers(type);

        if (model !== null) {
            return model;
        }
    }

    const declared = await typeDeclarationOf(
        variable.value,
        uri,
        variable.valueOffset,
    );

    if (declared) {
        try {
            return publicMembersOf(
                (await vscode.workspace.openTextDocument(declared)).getText(),
            );
        } catch (error) {
            // Falling through to the index is better than offering nothing.
        }
    }

    if (type === null) {
        return [];
    }

    const found = await findDeclaration(type);

    return found ? publicMembersOf(found.source) : [];
};

const asCompletion = (member: Member): vscode.CompletionItem => {
    const item = new vscode.CompletionItem(member.name, member.kind);

    item.detail = member.detail;

    return item;
};

/**
 * Nothing declares the variable in the template, so the language server offers nothing
 * once the arrow is typed. The call site says what the variable holds, and the class it
 * holds says what can be read on it.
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
            .match(READING_MEMBER);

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

        return (await membersOf(passed)).map(asCompletion);
    },
};
