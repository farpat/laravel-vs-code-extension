import * as vscode from "vscode";
import { assertCompletions, assertHovers, assertLinks } from "./assertions";
import { activateExtension, uri } from "./helper";

suite("Auth Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
    });

    test("provides auth completions", async () => {
        await assertCompletions({
            doc: await vscode.workspace.openTextDocument(
                uri("app/auth-helper.php"),
            ),
            lines: [
                "Gate::has('test-auth');",
                "Gate::has('test-auth-alt');",
                "Gate::has('test-auth');",
                "#[Authorize('test-auth')]",
                "#[Authorize('test-auth-alt')]",
            ],
            expects: ["test-auth"],
        });
    });

    test("provides auth links", async () => {
        await assertLinks({
            doc: await vscode.workspace.openTextDocument(
                uri("app/auth-helper.php"),
            ),
            lines: [
                {
                    line: "Gate::has('test-auth');",
                    target: "app/Providers/AuthTestServiceProvider.php",
                },
                {
                    line: "Gate::has('test-auth-alt');",
                    target: "app/Providers/AuthTestServiceProvider.php",
                },
                {
                    line: "#[Authorize('test-auth')]",
                    target: "app/Providers/AuthTestServiceProvider.php",
                },
                {
                    line: "#[Authorize('test-auth-alt')]",
                    target: "app/Providers/AuthTestServiceProvider.php",
                },
            ],
        });
    });

    test("links policy abilities to the policy method", async () => {
        await assertLinks({
            doc: await vscode.workspace.openTextDocument(
                uri("app/auth-helper.php"),
            ),
            lines: [
                {
                    line: "Gate::authorize('create', User::class);",
                    target: "app/Policies/UserPolicy.php",
                    fragment: "L14",
                },
                {
                    line: "Gate::authorize('view', $model);",
                    target: "app/Policies/UserPolicy.php",
                    fragment: "L9",
                },
                {
                    line: "Gate::authorize(ability: 'delete', arguments: $model);",
                    target: "app/Policies/UserPolicy.php",
                    fragment: "L19",
                },
                {
                    line: "Gate::authorize('delete', $this->currentUser);",
                    target: "app/Policies/UserPolicy.php",
                    fragment: "L19",
                },
            ],
        });
    });

    test("provides auth hovers", async () => {
        await assertHovers({
            doc: await vscode.workspace.openTextDocument(
                uri("app/auth-helper.php"),
            ),
            lines: [
                {
                    line: "Gate::has('test-auth');",
                    contains: ["AuthTestServiceProvider"],
                },
                {
                    line: "#[Authorize('test-auth')]",
                    contains: ["AuthTestServiceProvider"],
                },
            ],
        });
    });

    test("provides policy hovers for a model variable", async () => {
        await assertHovers({
            doc: await vscode.workspace.openTextDocument(
                uri("app/auth-helper.php"),
            ),
            lines: [
                {
                    line: "Gate::authorize(ability: 'delete', arguments: $model);",
                    contains: ["UserPolicy", "app/Policies/UserPolicy.php"],
                },
            ],
        });
    });
});
