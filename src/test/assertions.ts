import * as assert from "assert";
import * as vscode from "vscode";
import {
    diagnosticCode,
    getCompletions,
    getDiagnostics,
    getHovers,
    getLinks,
    hoverToText,
    includesNormalized,
    sleep,
} from "./helper";

/**
 * Every repository loads on first use, so whichever suite runs first would fail on a
 * result the extension has simply not fetched yet. Retrying until the deadline is what
 * getDiagnostics already does, and a real failure still ends on its own message.
 */
async function untilItPasses(
    check: () => Promise<void>,
    timeoutMs = 15000,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastError: unknown;

    while (Date.now() < deadline) {
        try {
            return await check();
        } catch (error) {
            lastError = error;

            await sleep(200);
        }
    }

    throw lastError;
}

type AssertCompletionsOptions = {
    doc: vscode.TextDocument;
    lines: string[];
    expects: string[];
};

export async function assertCompletions({
    doc,
    lines,
    expects,
}: AssertCompletionsOptions): Promise<void> {
    await untilItPasses(async () => {
        const text = doc.getText();

        for (const line of lines) {
            const lineIndex = text.indexOf(line);

            assert.ok(
                lineIndex !== -1,
                `Could not find test case '${line}' in fixture`,
            );

            const match = line.match(/'([^']+)'/);

            assert.ok(match, `Could not extract quoted value from '${line}'`);

            const value = match[1];
            const valueOffset = lineIndex + line.indexOf(value);
            const completions = await getCompletions(
                doc,
                doc.positionAt(valueOffset),
            );

            const labels = completions.items.map((entry) =>
                typeof entry.label === "string"
                    ? entry.label
                    : entry.label.label,
            );

            for (const expected of expects) {
                assert.ok(
                    labels.some((label) => label.includes(expected)),
                    `Case '${line}': Should suggest '${expected}'. Got: ${labels.join(", ")}`,
                );
            }
        }
    });
}

export async function assertLinks({
    doc,
    lines,
}: {
    doc: vscode.TextDocument;
    lines: {
        line: string;
        target: string;
        argument?: string;
        fragment?: string;
    }[];
}): Promise<void> {
    await untilItPasses(async () => {
        if (lines.length === 0) {
            return;
        }

        const text = doc.getText();
        const links = await getLinks(doc);

        assert.ok(links.length > 0, "Expected links to be provided");

        for (const item of lines) {
            const lineIndex = text.indexOf(item.line);

            assert.ok(
                lineIndex !== -1,
                `Could not find link case '${item.line}' in fixture`,
            );

            const selector = item.argument ?? item.line.match(/'([^']+)'/)?.[1];

            if (!selector) {
                assert.fail(
                    `Could not extract selector from '${item.line}'. Provide 'argument' explicitly for this case.`,
                );
            }

            const selectorOffset = lineIndex + item.line.indexOf(selector);

            const matchedLink = links.find((link) => {
                return (
                    selectorOffset >= doc.offsetAt(link.range.start) &&
                    selectorOffset < doc.offsetAt(link.range.end)
                );
            });

            assert.ok(
                matchedLink?.target,
                `Case '${item.line}': Expected link target`,
            );

            assert.ok(
                includesNormalized(
                    matchedLink?.target?.fsPath ?? "",
                    item.target,
                ),
                `Case '${item.line}': Expected link target to include '${item.target}'. Got: ${matchedLink?.target?.toString()}`,
            );

            if (item.fragment) {
                assert.strictEqual(
                    matchedLink?.target?.fragment,
                    item.fragment,
                    `Case '${item.line}': Expected link to point at '${item.fragment}'. Got: '${matchedLink?.target?.fragment}'`,
                );
            }
        }
    });
}

export async function assertHovers({
    doc,
    lines,
}: {
    doc: vscode.TextDocument;
    lines: {
        line: string;
        contains: string[];
        argument?: string;
    }[];
}): Promise<void> {
    await untilItPasses(async () => {
        const text = doc.getText();

        for (const item of lines) {
            const lineIndex = text.indexOf(item.line);

            assert.ok(
                lineIndex !== -1,
                `Could not find hover case '${item.line}' in fixture`,
            );

            const selector = item.argument ?? item.line.match(/'([^']+)'/)?.[1];

            if (!selector) {
                assert.fail(
                    `Could not extract selector from '${item.line}'. Provide 'argument' explicitly for this case.`,
                );
            }

            const selectorOffset = lineIndex + item.line.indexOf(selector);
            const hovers = await getHovers(
                doc,
                doc.positionAt(selectorOffset + 1),
            );

            assert.ok(
                hovers.length > 0,
                `Case '${item.line}': Expected hover information`,
            );

            const hoverText = hoverToText(hovers[0]);

            for (const expected of item.contains) {
                const containsExpected =
                    expected.includes("/") || expected.includes("\\")
                        ? includesNormalized(hoverText, expected)
                        : hoverText.includes(expected);

                assert.ok(
                    containsExpected,
                    `Case '${item.line}': Expected hover to include '${expected}'. Got: ${hoverText}`,
                );
            }
        }
    });
}

export async function assertDiagnostics({
    doc,
    lines,
}: {
    doc: vscode.TextDocument;
    lines: {
        line: string;
        code?: string;
        contains?: string[];
        argument?: string;
    }[];
}): Promise<void> {
    const text = doc.getText();
    const diagnostics = await getDiagnostics(doc);

    assert.ok(
        diagnostics.length > 0,
        "Expected diagnostics to be provided for document",
    );

    for (const item of lines) {
        const lineIndex = text.indexOf(item.line);

        assert.ok(
            lineIndex !== -1,
            `Could not find diagnostic case '${item.line}' in fixture`,
        );

        const selector = item.argument ?? item.line.match(/'([^']+)'/)?.[1];

        if (!selector) {
            assert.fail(
                `Could not extract selector from '${item.line}'. Provide 'argument' explicitly for this case.`,
            );
        }

        const selectorOffset = lineIndex + item.line.indexOf(selector);

        const matchedDiagnostic = diagnostics.find((diagnostic) => {
            return (
                selectorOffset >= doc.offsetAt(diagnostic.range.start) &&
                selectorOffset < doc.offsetAt(diagnostic.range.end)
            );
        });

        assert.ok(
            matchedDiagnostic,
            `Case '${item.line}': Expected a diagnostic at '${selector}'`,
        );

        if (item.code) {
            assert.strictEqual(
                diagnosticCode(matchedDiagnostic!),
                item.code,
                `Case '${item.line}': Expected diagnostic code '${item.code}'. Got: '${diagnosticCode(matchedDiagnostic!)}'`,
            );
        }

        for (const expected of item.contains ?? []) {
            assert.ok(
                matchedDiagnostic!.message.includes(expected),
                `Case '${item.line}': Expected diagnostic message to include '${expected}'. Got: '${matchedDiagnostic!.message}'`,
            );
        }
    }
}
