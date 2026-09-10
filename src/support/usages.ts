import { createFileWatcher } from "@src/support/fileWatcher";
import * as vscode from "vscode";

const EXCLUDED = "{**/vendor/**,**/node_modules/**,**/storage/**,**/public/**}";
const READ_BATCH_SIZE = 50;
const PROGRESS_DELAY = 400;

/**
 * Contents of every project PHP file, kept between searches. Reading them again on each
 * search is what makes "find usages" feel slow on a large project.
 */
let index: Map<string, string> | null = null;
let indexing: Promise<Map<string, string>> | null = null;
let watching = false;

const readFile = async (uri: vscode.Uri): Promise<[string, string] | null> => {
    try {
        const content = await vscode.workspace.fs.readFile(uri);

        return [uri.toString(), Buffer.from(content).toString("utf8")];
    } catch (error) {
        return null;
    }
};

const watchFiles = () => {
    if (watching) {
        return;
    }

    watching = true;

    createFileWatcher("**/*.php", (uri) => {
        index?.delete(uri.toString());
    });
};

/**
 * Only shown once the scan is slow enough to be noticed, so small projects do not get a
 * status bar flicker on every window reload.
 */
const progress = (total: number) => {
    const item = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Left,
    );

    const timer = setTimeout(() => item.show(), PROGRESS_DELAY);

    return {
        update: (done: number) => {
            item.text = `$(sync~spin) Laravel: indexing ${done}/${total} files`;
        },
        done: () => {
            clearTimeout(timer);
            item.dispose();
        },
    };
};

const buildIndex = async (): Promise<Map<string, string>> => {
    const files = await vscode.workspace.findFiles("**/*.php", EXCLUDED);
    const built = new Map<string, string>();
    const status = progress(files.length);

    try {
        for (let i = 0; i < files.length; i += READ_BATCH_SIZE) {
            status.update(i);

            const batch = await Promise.all(
                files.slice(i, i + READ_BATCH_SIZE).map(readFile),
            );

            batch.forEach((entry) => {
                if (entry) {
                    built.set(entry[0], entry[1]);
                }
            });
        }
    } finally {
        status.done();
    }

    watchFiles();

    return built;
};

const getIndex = async (): Promise<Map<string, string>> => {
    if (index) {
        return index;
    }

    indexing ??= buildIndex().then((built) => {
        index = built;
        indexing = null;

        return built;
    });

    return indexing;
};

/**
 * Line of an indexed file, without opening a document: opening one wakes up every
 * language server on that file, which is a lot of work just to preview a line.
 */
export const indexedLine = async (
    uri: vscode.Uri,
    line: number,
): Promise<string | null> => {
    const text = (await getIndex()).get(uri.toString());

    return text ? (text.split("\n")[line] ?? null) : null;
};

/**
 * Read every PHP file once, in the background, so the first search does not pay for it.
 */
export const warmUsagesIndex = () => {
    getIndex();
};

/**
 * Files are pre-filtered with a plain text search before the parser runs on them:
 * scanning the index is cheap, parsing every file is not.
 */
const candidateFiles = async (
    needles: string[],
    literals: string[],
): Promise<vscode.Uri[]> => {
    const files = await getIndex();
    const candidates: vscode.Uri[] = [];

    // Quoted, so `app.name` does not drag in every file merely mentioning those words.
    const wanted = needles
        .flatMap((needle) => [`'${needle}`, `"${needle}`])
        .concat(literals);

    for (const [uri, text] of files) {
        if (wanted.some((needle) => text.includes(needle))) {
            candidates.push(vscode.Uri.parse(uri));
        }
    }

    return candidates;
};

export interface Usage {
    location: vscode.Location;
    /** What the code does with the match, when the caller knows. */
    category?: string;
}

const DECLARATION =
    /^\s*(?:final\s+|abstract\s+|readonly\s+)*(?:class|interface|trait|enum)\s+\w+/;

/**
 * True when the cursor sits on the line declaring the class. Offering the search
 * anywhere in the file puts it in the way while writing unrelated code.
 */
export const onClassDeclaration = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
): boolean => {
    return DECLARATION.test(doc.lineAt(pos.line).text);
};

/**
 * Span of the first capture of `pattern` on the cursor line, when the cursor sits in it.
 * A declaration line holds more than its own name, and only the name should react to a
 * click: the rest already has a definition of its own.
 */
export const spanAt = (
    doc: vscode.TextDocument,
    pos: vscode.Position,
    pattern: RegExp,
): vscode.Range | null => {
    const line = doc.lineAt(pos.line).text;
    const match = line.match(pattern);

    if (!match || match.index === undefined) {
        return null;
    }

    const start = match.index + match[0].indexOf(match[1]);
    const range = new vscode.Range(
        pos.line,
        start,
        pos.line,
        start + match[1].length,
    );

    return range.contains(pos) ? range : null;
};

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const positionOf = (text: string, offset: number): vscode.Position => {
    const before = text.slice(0, offset);
    const line = before.split("\n").length - 1;
    const lineStart = before.lastIndexOf("\n") + 1;

    return new vscode.Position(line, offset - lineStart);
};

/**
 * Matches `config('app.name')`, `Config::get('app.name')` and `middleware(['auth:api'])`
 * alike: one of the known methods, then the quoted key somewhere in its arguments.
 *
 * The PHP parser would be more exact, but it costs one process per file, which is far
 * too slow to run over a whole project while the user waits.
 */
const keyPattern = (needles: string[], withChildren: boolean) => {
    const key = needles.map(escape).join("|");

    // `config('app.providers')` also covers `config('app.providers.0')`.
    return `['"](?:${key})${withChildren ? "(?:\\.[^'\"]*)?" : ""}['"]`;
};

/**
 * Find every call site referring to one of `needles` through one of `methods`.
 */
export const findUsages = async ({
    needles = [],
    methods = [],
    literals = [],
    patterns: extraPatterns = [],
    prefilter = [],
    withChildren = false,
    token,
}: {
    needles?: string[];
    methods?: string[];
    /** Matched as-is, wherever they appear: `ForceJson::class`, for instance. */
    literals?: string[];
    /** Raw expressions, each with one capture group, labelled by what they mean. */
    patterns?: { category: string; pattern: string }[];
    /** Plain strings a file must contain to be worth scanning. */
    prefilter?: string[];
    withChildren?: boolean;
    token: vscode.CancellationToken;
}): Promise<Usage[]> => {
    const files = await getIndex();
    const candidates = await candidateFiles(
        needles,
        literals.concat(prefilter),
    );
    const usages: Usage[] = [];

    const patterns: { category?: string; pattern: string }[] = [];

    if (needles.length > 0 && methods.length > 0) {
        // One of the known methods, then the quoted key within its arguments. Nested
        // calls are allowed in between: `middleware(['guest:'.config('x'), 'alias'])`.
        //
        // `(` covers calls, `:` covers named arguments, as used by route attributes:
        // `#[Route(..., middleware: 'dashboard.enabled')]`.
        const call = `\\b(?:${methods.map(escape).join("|")})\\s*[(:]`;

        patterns.push({
            pattern: `${call}[\\s\\S]{0,200}?(${keyPattern(needles, withChildren)})`,
        });
    }

    if (literals.length > 0) {
        patterns.push({ pattern: `(${literals.map(escape).join("|")})` });
    }

    patterns.push(...extraPatterns);

    if (patterns.length === 0) {
        return usages;
    }

    for (const file of candidates) {
        if (token.isCancellationRequested) {
            return usages;
        }

        const text = files.get(file.toString());

        if (!text) {
            continue;
        }

        // One pass per category, so a match keeps the meaning of the pattern it came from.
        for (const { category, pattern } of patterns) {
            const regex = new RegExp(pattern, "gm");
            let match = regex.exec(text);

            while (match !== null) {
                // Point at the key or class name, not at the start of the call.
                const found = match
                    .slice(1)
                    .find((group) => group !== undefined);

                if (found) {
                    const quoted =
                        found.startsWith("'") || found.startsWith('"');

                    const start = positionOf(
                        text,
                        match.index +
                            match[0].lastIndexOf(found) +
                            (quoted ? 1 : 0),
                    );

                    usages.push({
                        category,
                        location: new vscode.Location(
                            file,
                            new vscode.Range(
                                start,
                                start.translate(
                                    0,
                                    quoted ? found.length - 2 : found.length,
                                ),
                            ),
                        ),
                    });
                }

                match = regex.exec(text);
            }
        }
    }

    return dedupe(usages);
};

/** A line matching two categories keeps the first, as callers order them by relevance. */
const dedupe = (usages: Usage[]): Usage[] => {
    const seen = new Set<string>();

    return usages.filter(({ location }) => {
        const key = `${location.uri.toString()}:${location.range.start.line}`;

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    });
};

/** Every indexed PHP file, for callers that must search rather than read one. */
export const indexedFiles = async (): Promise<Map<string, string>> => {
    return getIndex();
};

/** Whole indexed file, for callers needing more context than a single line. */
export const indexedText = async (uri: vscode.Uri): Promise<string | null> => {
    return (await getIndex()).get(uri.toString()) ?? null;
};
