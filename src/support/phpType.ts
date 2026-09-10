import { getModels } from "@src/repositories/models";
import { indexedText } from "@src/support/usages";
import * as vscode from "vscode";

/** Types the editor answers with that say nothing worth writing in a docblock. */
const USELESS = ["void", "never", "static", "self", "$this", "mixed", ""];

const LITERALS: { pattern: RegExp; type: string }[] = [
    { pattern: /^-?\d+$/, type: "int" },
    { pattern: /^-?\d*\.\d+$/, type: "float" },
    { pattern: /^['"]/, type: "string" },
    { pattern: /^(?:true|false)$/i, type: "bool" },
    { pattern: /^null$/i, type: "null" },
    { pattern: /^\[/, type: "array" },
    { pattern: /^array\s*\(/, type: "array" },
];

const NEW_INSTANCE = /^new\s+(\\?[\w\\]+)/;

const SCALARS = ["int", "float", "string", "bool", "array", "mixed", "object", "callable", "iterable"];

/** A parameter or a property declaring the type of that variable, never an expression. */
const declarationOf = (name: string) =>
    new RegExp(
        `(?:[(,]|\\bpublic\\b|\\bprotected\\b|\\bprivate\\b|\\breadonly\\b|\\bstatic\\b)\\s*` +
            `(?:(?:public|protected|private|readonly|static)\\s+)*` +
            `(\\??[\\w\\\\]+)\\s+\\$${name}\\b`,
        "g",
    );

const ANNOTATED = (name: string) =>
    new RegExp(`@var\\s+(\\\\?[\\w\\\\]+)\\s+\\$${name}\\b`, "g");

/** A short name means whatever the file's imports say it means. */
const qualify = (text: string, name: string): string => {
    const bare = name.replace(/^\?/, "");

    if (bare.startsWith("\\")) {
        return bare;
    }

    if (SCALARS.includes(bare.toLowerCase())) {
        return bare.toLowerCase();
    }

    const short = bare.split("\\")[0];
    const imported = text.match(
        new RegExp(`^\\s*use\\s+([\\w\\\\]*\\\\${short})\\s*;`, "m"),
    );

    if (imported) {
        return `\\${imported[1]}${bare.slice(short.length)}`;
    }

    const namespace = text.match(NAMESPACE)?.[1];

    return namespace ? `\\${namespace}\\${bare}` : `\\${bare}`;
};

/** A relation that stands for one record, so reading further on it makes sense. */
const TO_ONE = ["BelongsTo", "HasOne", "HasOneThrough", "MorphOne", "MorphTo"];

/** The model a relation of `type` leads to, when it leads to a single one. */
const relatedModel = (type: string, name: string): string | null => {
    const wanted = type.replace(/^\\/, "");
    const model = Object.values(getModels().items).find(
        (candidate) => candidate.class.replace(/^\\/, "") === wanted,
    );

    const relation = model?.relations.find(
        (candidate) => candidate.name === name,
    );

    if (!relation || !TO_ONE.includes(relation.type)) {
        return null;
    }

    return `\\${relation.related.replace(/^\\/, "")}`;
};

/**
 * The type the calling file already writes down for the variable: a typed parameter, a
 * property, or a `@var` line. Reading it costs nothing and answers before the language
 * server has finished starting up.
 */
const declaredTypeOf = (
    text: string,
    name: string,
    before: number,
): string | null => {
    let found: string | null = null;

    for (const pattern of [declarationOf(name), ANNOTATED(name)]) {
        for (const match of text.matchAll(pattern)) {
            if (match.index > before) {
                break;
            }

            found = match[1];
        }

        if (found !== null) {
            return qualify(text, found);
        }
    }

    return null;
};
const LAST_MEMBER = /(?:->|\?->|::)(\w+)\s*(?:\(|$)/g;
const NAMESPACE = /^\s*namespace\s+([\w\\]+)\s*;/m;
const DECLARED_CLASS = /\b(?:class|interface|trait|enum)\s+(\w+)/;
const RETURN_TYPE = /\)\s*:\s*(\??[\w\\|]+(?:\[\])?)/;
const DECLARED_TYPE = /(?:^|\n)\s*(\??[\w\\|]+(?:\[\])?)\s+\$\w+/;

/** What the expression is worth on its own, without asking anyone. */
const literalType = (expression: string): string | null => {
    const instance = expression.match(NEW_INSTANCE);

    if (instance) {
        return instance[1].startsWith("\\") ? instance[1] : `\\${instance[1]}`;
    }

    return (
        LITERALS.find(({ pattern }) => pattern.test(expression))?.type ?? null
    );
};

/**
 * Where in the expression the editor can answer about it: the last member it names,
 * or the variable itself. Asking about `$reader->getPricing()->toAmounts()` as a whole
 * gets nothing, asking about `toAmounts` gets its return type.
 */
const anchorIn = (expression: string): number | null => {
    const members = [...expression.matchAll(LAST_MEMBER)];

    if (members.length > 0) {
        const last = members[members.length - 1];

        return last.index + last[0].indexOf(last[1]);
    }

    return expression.startsWith("$") ? 0 : null;
};

const asText = (hover: vscode.Hover): string => {
    return hover.contents
        .map((content) => (typeof content === "string" ? content : content.value))
        .join("\n");
};

const usable = (type: string | undefined): string | null => {
    return type && !USELESS.includes(type) ? type : null;
};

/** The type spelled out in what the editor shows on hover. */
const fromHover = (hovers: vscode.Hover[]): string | null => {
    for (const hover of hovers) {
        const text = asText(hover);

        const found =
            usable(text.match(RETURN_TYPE)?.[1]) ??
            usable(text.match(DECLARED_TYPE)?.[1]);

        if (found) {
            return found;
        }
    }

    return null;
};

/**
 * A docblock in a template has no `use` statements behind it, so a short name would
 * resolve against the global namespace. Reading the file the type is declared in is
 * what turns `Amounts` into `\App\…\Amounts`.
 */
const fullyQualified = async (
    location: vscode.Location | vscode.LocationLink,
): Promise<string | null> => {
    const uri = "targetUri" in location ? location.targetUri : location.uri;
    const range = "targetRange" in location ? location.targetRange : location.range;

    let doc: vscode.TextDocument;

    try {
        doc = await vscode.workspace.openTextDocument(uri);
    } catch (error) {
        return null;
    }

    const declared = doc
        .lineAt(range.start.line)
        .text.match(DECLARED_CLASS)?.[1];

    if (!declared) {
        return null;
    }

    const namespace = doc.getText().match(NAMESPACE)?.[1];

    return namespace ? `\\${namespace}\\${declared}` : `\\${declared}`;
};

/** `$accountDeletion`, or `$accountDeletion->customer`: a variable and what is read on it. */
const READ_CHAIN = /^\$(\w+)((?:\s*\??->\s*\w+)*)$/;

/**
 * Each step of `$accountDeletion->customer` is a relation the framework already declared,
 * so the chain resolves without asking a language server anything.
 */
const followRelations = (
    text: string,
    chain: RegExpMatchArray,
    offset: number,
): string | null => {
    let type = declaredTypeOf(text, chain[1], offset);

    if (type === null) {
        return null;
    }

    for (const [, step] of chain[2].matchAll(/\??->\s*(\w+)/g)) {
        const related = relatedModel(type, step);

        if (related === null) {
            return null;
        }

        type = related;
    }

    return type;
};

/** The position the editor can be asked about, or nothing to ask about. */
const anchorPosition = async (
    expression: string,
    uri: vscode.Uri,
    offset: number,
): Promise<vscode.Position | null> => {
    const anchor = anchorIn(expression);

    if (anchor === null) {
        return null;
    }

    try {
        return (await vscode.workspace.openTextDocument(uri)).positionAt(
            offset + anchor,
        );
    } catch (error) {
        return null;
    }
};

/**
 * Where the language server says the type of the expression is declared. Only it can
 * follow a chain into a package the project index does not cover.
 */
export const typeDeclarationOf = async (
    expression: string,
    uri: vscode.Uri,
    offset: number,
): Promise<vscode.Uri | null> => {
    const position = await anchorPosition(expression, uri, offset);

    if (position === null) {
        return null;
    }

    const types = await vscode.commands.executeCommand<
        (vscode.Location | vscode.LocationLink)[]
    >("vscode.executeTypeDefinitionProvider", uri, position);

    const first = (types ?? [])[0];

    if (!first) {
        return null;
    }

    return "targetUri" in first ? first.targetUri : first.uri;
};

/**
 * Where the language server says the last member of the expression is declared: the
 * function whose body says what the expression is really worth.
 */
export const declarationOfExpression = async (
    expression: string,
    uri: vscode.Uri,
    offset: number,
): Promise<{ uri: vscode.Uri; range: vscode.Range } | null> => {
    const position = await anchorPosition(expression, uri, offset);

    if (position === null) {
        return null;
    }

    const found = await vscode.commands.executeCommand<
        (vscode.Location | vscode.LocationLink)[]
    >("vscode.executeDefinitionProvider", uri, position);

    const first = (found ?? [])[0];

    if (!first) {
        return null;
    }

    return "targetUri" in first
        ? { uri: first.targetUri, range: first.targetRange }
        : { uri: first.uri, range: first.range };
};

/** The name the expression ends on, which is the function to look into. */
export const lastMemberOf = (expression: string): string | null => {
    const members = [...expression.matchAll(LAST_MEMBER)];

    return members.length > 0 ? members[members.length - 1][1] : null;
};

/**
 * What the project says on its own: a literal, a type written in the calling file, or a
 * relation the framework declared. No language server, so it costs a read of one file and
 * can be asked for every variable of a completion list.
 */
export const localTypeOf = async (
    expression: string,
    uri: vscode.Uri,
    offset: number,
): Promise<string | null> => {
    const literal = literalType(expression);

    if (literal !== null) {
        return literal;
    }

    const chain = expression.match(READ_CHAIN);

    if (!chain) {
        return null;
    }

    const text = await indexedText(uri);

    return text ? followRelations(text, chain, offset) : null;
};

/**
 * The type of a PHP expression, read from the language server already running on the
 * file. Nothing else in this extension knows how to resolve `$a->b()->c()`.
 */
export const typeOfExpression = async (
    expression: string,
    uri: vscode.Uri,
    offset: number,
): Promise<string | null> => {
    const local = await localTypeOf(expression, uri, offset);

    if (local !== null) {
        return local;
    }

    const position = await anchorPosition(expression, uri, offset);

    if (position === null) {
        return null;
    }

    const types = await vscode.commands.executeCommand<
        (vscode.Location | vscode.LocationLink)[]
    >("vscode.executeTypeDefinitionProvider", uri, position);

    for (const type of types ?? []) {
        const qualified = await fullyQualified(type);

        if (qualified) {
            return qualified;
        }
    }

    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        "vscode.executeHoverProvider",
        uri,
        position,
    );

    return fromHover(hovers ?? []);
};
