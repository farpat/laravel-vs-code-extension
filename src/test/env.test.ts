import * as vscode from "vscode";
import {
    assertCompletions,
    assertDiagnostics,
    assertHovers,
    assertLinks,
} from "./assertions";
import * as assert from "assert";
import {
    activateExtension,
    getDiagnostics,
    openDocument,
    uri,
} from "./helper";

suite("Env Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
    });

    test("provides env completions", async () => {
        await assertCompletions({
            doc: await vscode.workspace.openTextDocument(
                uri("app/env-helper.php"),
            ),
            lines: [
                "env('APP_NAME');",
                "env('APP_ENV');",
                "Env::get('APP_ENV');",
            ],
            expects: ["APP_NAME", "APP_ENV"],
        });
    });

    test("provides env links", async () => {
        await assertLinks({
            doc: await vscode.workspace.openTextDocument(
                uri("app/env-helper.php"),
            ),
            lines: [
                { line: "env('APP_NAME');", target: "/.env" },
                { line: "Env::get('APP_ENV');", target: "/.env" },
            ],
        });
    });

    test("provides env hovers", async () => {
        await assertHovers({
            doc: await vscode.workspace.openTextDocument(
                uri("app/env-helper.php"),
            ),
            lines: [
                {
                    line: "env('APP_NAME');",
                    contains: ["Laravel"],
                },
            ],
        });
    });

    test("provides env diagnostics", async () => {
        await assertDiagnostics({
            doc: await vscode.workspace.openTextDocument(
                uri("app/env-helper.php"),
            ),
            lines: [
                {
                    line: "env('MISSING_ENV_KEY');",
                    code: "env",
                    contains: ["MISSING_ENV_KEY", "not found"],
                },
            ],
        });
    });

    test("leaves a variable declared only in the example file alone", async () => {
        const doc = await openDocument("app/env-helper.php");
        const diagnostics = await getDiagnostics(doc);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => text.includes("EXAMPLE_ONLY_KEY"));

        assert.deepStrictEqual(
            diagnostics
                .filter((one) => one.range.start.line === line)
                .map((one) => one.message),
            [],
            "A variable the project declares was reported as missing",
        );
    });

    test("reports an unknown variable once, not twice", async () => {
        const doc = await openDocument("app/env-helper.php");
        const diagnostics = await getDiagnostics(doc);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => text.includes("MISSING_ENV_KEY"));

        assert.strictEqual(
            diagnostics.filter((one) => one.range.start.line === line).length,
            1,
        );
    });
});
