import { viewName } from "@src/features/viewName";
import { findUsages, indexedText } from "@src/support/usages";
import * as vscode from "vscode";

/** Every call able to render a view with data, hence to name its variables. */
const RENDER_METHODS = [
    "view",
    "make",
    "markdown",
    "include",
    "includeIf",
    "includeWhen",
    "includeUnless",
    "component",
];

const ARRAY_KEY = /['"]([A-Za-z_]\w*)['"]\s*=>/g;
const COMPACT_CALL = /\bcompact\s*\(([^)]*)\)/g;
const QUOTED_NAME = /['"]([A-Za-z_]\w*)['"]/g;
const CHAINED_WITH = /\s*(?:->|\?->)\s*with\s*\(/y;
const WITH_FIRST_ARGUMENT = /^\s*['"]([A-Za-z_]\w*)['"]\s*,/;

const OPENING = "([{";
const CLOSING = ")]}";

/** A variable, where the call site names it, and the expression it is given. */
export interface PassedVariable {
    name: string;
    offset: number;
    /** Empty when the call site does not spell the value out, as `compact()` does not. */
    value: string;
    valueOffset: number;
}

export interface CallSiteVariable {
    variable: PassedVariable;
    uri: vscode.Uri;
}

export const offsetOf = (
    text: string,
    position: vscode.Position,
): number => {
    const lines = text.split("\n");
    let offset = 0;

    for (let line = 0; line < position.line; line++) {
        offset += lines[line].length + 1;
    }

    return offset + position.character;
};

export const positionOf = (text: string, offset: number): vscode.Position => {
    const before = text.slice(0, offset);
    const line = before.split("\n").length - 1;

    return new vscode.Position(line, offset - (before.lastIndexOf("\n") + 1));
};

/**
 * Everything left of the call, from `start` to the parenthesis closing it. Quotes are
 * tracked so a `)` inside a string does not end the call early.
 */
const untilCallEnd = (
    text: string,
    start: number,
): { body: string; end: number } | null => {
    let depth = 1;
    let quote: string | null = null;

    for (let index = start; index < text.length; index++) {
        const char = text[index];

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

            continue;
        }

        if (char === "(") {
            depth++;
        } else if (char === ")") {
            depth--;

            if (depth === 0) {
                return { body: text.slice(start, index), end: index };
            }
        }
    }

    return null;
};

/**
 * The expression starting at `from`, up to the comma closing it. Nesting and quotes are
 * tracked, so `['a' => ['b', 'c'], …]` keeps its whole array as one value.
 */
const valueAt = (
    body: string,
    from: number,
): { value: string; offset: number } => {
    let start = from;

    while (start < body.length && /\s/.test(body[start])) {
        start++;
    }

    let depth = 0;
    let quote: string | null = null;
    let end = start;

    for (let index = start; index < body.length; index++) {
        const char = body[index];

        if (quote !== null) {
            if (char === "\\") {
                index++;
            } else if (char === quote) {
                quote = null;
            }

            end = index + 1;

            continue;
        }

        if (char === "'" || char === '"') {
            quote = char;
        } else if (OPENING.includes(char)) {
            depth++;
        } else if (CLOSING.includes(char)) {
            if (depth === 0) {
                break;
            }

            depth--;
        } else if (char === "," && depth === 0) {
            break;
        }

        end = index + 1;
    }

    return { value: body.slice(start, end).trim(), offset: start };
};

/** Every capture of `regex`, each keeping where it starts in the whole file. */
const capture = (
    body: string,
    offset: number,
    regex: RegExp,
): { value: string; offset: number }[] => {
    // `matchAll` refuses a regex without the global flag, and several of these are
    // anchored patterns meant to match once.
    const all = new RegExp(regex.source, regex.flags.replace("g", "") + "g");

    return [...body.matchAll(all)].map((match) => ({
        value: match[1],
        offset: offset + match.index + match[0].indexOf(match[1]),
    }));
};

/** Variable names an argument list makes available: `['a' => …]` and `compact('b')`. */
const namesIn = (body: string, offset: number): PassedVariable[] => {
    const variables: PassedVariable[] = [];

    for (const match of body.matchAll(ARRAY_KEY)) {
        const value = valueAt(body, match.index + match[0].length);

        variables.push({
            name: match[1],
            offset: offset + match.index + match[0].indexOf(match[1]),
            value: value.value,
            valueOffset: offset + value.offset,
        });
    }

    // `compact('a')` names a variable of the calling scope: the call site says which
    // one, never what it holds.
    for (const call of capture(body, offset, COMPACT_CALL)) {
        variables.push(
            ...capture(call.value, call.offset, QUOTED_NAME).map(
                ({ value, offset: at }) => ({
                    name: value,
                    offset: at,
                    value: "",
                    valueOffset: at,
                }),
            ),
        );
    }

    return variables;
};

/**
 * `view('home', $data)` and every `->with(…)` chained onto it: both feed the template,
 * and reading only the first would miss half of a common style.
 */
const namesPassedAt = (text: string, keyEnd: number): PassedVariable[] => {
    const call = untilCallEnd(text, keyEnd);

    if (call === null) {
        return [];
    }

    const names = namesIn(call.body, keyEnd);

    CHAINED_WITH.lastIndex = call.end + 1;

    while (CHAINED_WITH.exec(text) !== null) {
        const start = CHAINED_WITH.lastIndex;
        const withCall = untilCallEnd(text, start);

        if (withCall === null) {
            break;
        }

        names.push(...namesIn(withCall.body, start));

        // `->with('key', $value)` names its variable as a plain first argument.
        const single = withCall.body.match(WITH_FIRST_ARGUMENT);

        if (single) {
            const value = valueAt(withCall.body, single[0].length);

            names.push({
                name: single[1],
                offset: start + single[0].indexOf(single[1]),
                value: value.value,
                valueOffset: start + value.offset,
            });
        }

        CHAINED_WITH.lastIndex = withCall.end + 1;
    }

    return names;
};

/** Every variable a render call site hands to this template, and where it names it. */
export const passedVariables = async (
    doc: vscode.TextDocument,
    token: vscode.CancellationToken,
): Promise<CallSiteVariable[]> => {
    const name = viewName(doc);

    if (name === null) {
        return [];
    }

    const usages = await findUsages({
        needles: [name],
        methods: RENDER_METHODS,
        token,
    });

    const passed: CallSiteVariable[] = [];

    for (const { location } of usages) {
        const text = await indexedText(location.uri);

        if (text === null) {
            continue;
        }

        // The usage points inside the quotes, so the closing one is the next character.
        const found = namesPassedAt(
            text,
            offsetOf(text, location.range.end) + 1,
        );

        passed.push(
            ...found.map((variable) => ({ variable, uri: location.uri })),
        );
    }

    return passed;
};
