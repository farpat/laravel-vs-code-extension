import * as assert from "assert";
import * as vscode from "vscode";
import { assertCompletions } from "./assertions";
import { activateExtension, getCompletions, uri } from "./helper";

const fixture = "app/request-input-helper.php";

suite("Request Input Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
    });

    test("provides input completions from an inline validation", async () => {
        await assertCompletions({
            doc: await vscode.workspace.openTextDocument(uri(fixture)),
            lines: [
                "$request->has('email');",
                "$request->integer('expires_in_seconds');",
            ],
            expects: ["email", "expires_in_seconds"],
        });
    });

    test("provides input completions from a Validator::make call", async () => {
        await assertCompletions({
            doc: await vscode.workspace.openTextDocument(uri(fixture)),
            lines: ["$request->string('display_name');"],
            expects: ["display_name"],
        });
    });

    test("provides input completions from a form request", async () => {
        await assertCompletions({
            doc: await vscode.workspace.openTextDocument(uri(fixture)),
            lines: ["$request->has('title');"],
            expects: ["title", "published_at"],
        });
    });

    test("does not offer the inputs of another method", async () => {
        const doc = await vscode.workspace.openTextDocument(uri(fixture));

        const line = "$request->has('email');";
        const offset = doc.getText().indexOf(line) + line.indexOf("email");
        const completions = await getCompletions(doc, doc.positionAt(offset));

        const labels = completions.items.map((item) =>
            typeof item.label === "string" ? item.label : item.label.label,
        );

        assert.ok(
            !labels.includes("display_name"),
            `Should not suggest an input of another method. Got: ${labels.join(", ")}`,
        );
    });
});
