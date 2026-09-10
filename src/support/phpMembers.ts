import { indexedFiles } from "@src/support/usages";
import * as vscode from "vscode";

export interface Member {
    name: string;
    kind: vscode.CompletionItemKind;
    /** What to show beside the name: the signature, or the declared type. */
    detail: string;
}

const MODIFIERS = "(?:final|abstract|public|private|protected|static|readonly)";
const HIDDEN = /\b(?:private|protected)\b/;

const METHOD = new RegExp(
    `\\n[ \\t]*((?:${MODIFIERS}\\s+)*)function\\s+(\\w+)\\s*\\(([^)]*)\\)(?:\\s*:\\s*([\\w\\\\|?\\[\\]]+))?`,
    "g",
);

const PROPERTY = new RegExp(
    `\\n[ \\t]*((?:${MODIFIERS}\\s+)+)([\\w\\\\|?]+\\s+)?\\$(\\w+)`,
    "g",
);

const CONSTANT = /\n[ \t]*((?:final|public|private|protected)\s+)*const\s+(?:[\w\\|?]+\s+)?(\w+)/g;

const PROMOTED = new RegExp(
    `((?:${MODIFIERS}\\s+)+)([\\w\\\\|?]+\\s+)?\\$(\\w+)`,
    "g",
);

/** Magic methods are called by the engine, never written out in a template. */
const MAGIC = /^__/;

const DECLARED = /\b(?:class|interface|trait|enum)\s+(\w+)\b/;

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `__construct(public readonly int $seats)` declares a property, not a parameter. */
const promotedIn = (parameters: string): Member[] => {
    return [...parameters.matchAll(PROMOTED)]
        .filter(([, modifiers]) => /\bpublic\b/.test(modifiers))
        .map(([, , type, name]) => ({
            name,
            kind: vscode.CompletionItemKind.Property,
            detail: type?.trim() ?? "",
        }));
};

/**
 * The members a template may reach through the variable. Anything private or protected
 * is left out: offering it would only lead to a fatal error at render time.
 */
export const publicMembersOf = (source: string): Member[] => {
    const members: Member[] = [];

    for (const [, modifiers, name, parameters, returns] of source.matchAll(
        METHOD,
    )) {
        if (HIDDEN.test(modifiers)) {
            continue;
        }

        // A constructor is never called on the variable, but it declares properties.
        if (MAGIC.test(name)) {
            members.push(...promotedIn(parameters));

            continue;
        }

        members.push({
            name,
            kind: vscode.CompletionItemKind.Method,
            detail: `(${parameters.trim()})${returns ? `: ${returns}` : ""}`,
        });
    }

    for (const [, modifiers, type, name] of source.matchAll(PROPERTY)) {
        if (HIDDEN.test(modifiers) || !/\bpublic\b/.test(modifiers)) {
            continue;
        }

        members.push({
            name,
            kind: vscode.CompletionItemKind.Property,
            detail: type?.trim() ?? "",
        });
    }

    for (const [, modifiers, name] of source.matchAll(CONSTANT)) {
        if (HIDDEN.test(modifiers ?? "")) {
            continue;
        }

        members.push({
            name,
            kind: vscode.CompletionItemKind.Constant,
            detail: "const",
        });
    }

    return members;
};

/**
 * The project file declaring a type, found by name. The language server answers this
 * for the classes it knows, but not before it has finished indexing, and never for a
 * type it failed to resolve.
 */
export const findDeclaration = async (
    type: string,
): Promise<{ uri: vscode.Uri; source: string } | null> => {
    const parts = type.replace(/^\\/, "").split("\\");
    const shortName = parts.pop();

    if (!shortName) {
        return null;
    }

    const namespace = parts.join("\\");
    const declares = new RegExp(
        `\\b(?:class|interface|trait|enum)\\s+${escape(shortName)}\\b`,
    );
    const inNamespace = new RegExp(
        `namespace\\s+${escape(namespace)}\\s*;`,
    );

    for (const [uri, source] of await indexedFiles()) {
        if (!declares.test(source)) {
            continue;
        }

        if (namespace !== "" && !inNamespace.test(source)) {
            continue;
        }

        return { uri: vscode.Uri.parse(uri), source };
    }

    return null;
};

/** The balanced literal opened at `from`, `from` being its opening bracket. */
const untilClosed = (source: string, from: number): string | null => {
    const open = source[from];
    const close = open === "[" ? "]" : ")";
    let depth = 0;
    let quote: string | null = null;

    for (let index = from; index < source.length; index++) {
        const char = source[index];

        if (quote !== null) {
            if (char === "\\") {
                index++;
            } else if (char === quote) {
                quote = null;
            }

            continue;
        }

        if (char === "'" || char === '"') {
            quote = char;
        } else if (char === open) {
            depth++;
        } else if (char === close) {
            depth--;

            if (depth === 0) {
                return source.slice(from + 1, index);
            }
        }
    }

    return null;
};

/**
 * The keys of an array literal, nested ones left out: `$pricing['…']` reads the array
 * it was handed, not the arrays inside it.
 */
export const arrayKeysIn = (literal: string): string[] => {
    const keys: string[] = [];
    let depth = 0;
    let quote: string | null = null;
    let pending: string | null = null;

    for (let index = 0; index < literal.length; index++) {
        const char = literal[index];

        if (quote !== null) {
            if (char === "\\") {
                index++;
            } else if (char === quote) {
                const text = literal.slice(literal.lastIndexOf(quote, index - 1) + 1, index);

                pending = depth === 0 ? text : null;
                quote = null;
            }

            continue;
        }

        if (char === "'" || char === '"') {
            quote = char;
        } else if ("([{".includes(char)) {
            depth++;
        } else if (")]}".includes(char)) {
            depth--;
        } else if (char === "=" && literal[index + 1] === ">") {
            if (depth === 0 && pending !== null) {
                keys.push(pending);
            }

            pending = null;
        } else if (char === "," && depth === 0) {
            pending = null;
        }
    }

    return keys;
};

/** The array a function hands back, when it hands back a literal. */
export const returnedArrayIn = (
    source: string,
    declaredAt: number,
): string | null => {
    const body = source.indexOf("{", declaredAt);

    if (body === -1) {
        return null;
    }

    const returned = source.indexOf("return", body);

    if (returned === -1) {
        return null;
    }

    const opened = source.indexOf("[", returned);

    return opened === -1 ? null : untilClosed(source, opened);
};

/**
 * The project file declaring a function by that name. A weaker answer than the language
 * server's, since two classes may share a method name, but one that needs nothing but
 * the index the extension already holds.
 */
export const findFunction = async (
    name: string,
): Promise<{ source: string; offset: number } | null> => {
    const declares = new RegExp(`\\bfunction\\s+${escape(name)}\\s*\\(`);

    for (const [, source] of await indexedFiles()) {
        const found = source.match(declares);

        if (found?.index !== undefined) {
            return { source, offset: found.index };
        }
    }

    return null;
};

export const declaredNameIn = (source: string): string | null => {
    return source.match(DECLARED)?.[1] ?? null;
};
