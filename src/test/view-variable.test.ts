import * as assert from "assert";
import * as vscode from "vscode";
import {
    activateExtension,
    getCodeLenses,
    getCompletions,
    getDefinitions,
    openDocument,
    sleep,
} from "./helper";

const VIEW = "resources/views/pricing.blade.php";
const ROUTES = "routes/web.php";
const CONFIG = "config/app.php";
const ENV = ".env";
const MEMBERS = "resources/views/members.blade.php";
const KEYS = "resources/views/keys.blade.php";
const MAIL = "resources/views/mail-view.blade.php";
const RELATION = "resources/views/relation-view.blade.php";

/** The index is built in the background, so an empty first answer means "not yet". */
const eventually = async <T>(
    attempt: () => Promise<T>,
    isReady: (value: T) => boolean,
): Promise<T> => {
    const deadline = Date.now() + 15000;
    let value = await attempt();

    while (!isReady(value) && Date.now() < deadline) {
        await sleep(250);
        value = await attempt();
    }

    return value;
};

suite("View Variable Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
    });

    test("completes the variables the call sites pass to the view", async () => {
        const doc = await openDocument(VIEW);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$monthlyPrice") + "$mont".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) =>
                list.items.some((item) => item.label === "$monthlyPrice"),
        );

        const labels = completions.items.map((item) => item.label);

        assert.deepStrictEqual(
            ["$monthlyPrice", "$seats", "$trialDays", "$vatRate", "$currency"]
                .filter((name) => !labels.includes(name)),
            [],
            `Missing variables, got: ${labels.join(", ")}`,
        );

        assert.ok(
            !labels.includes("$notPassedToPricing"),
            "Variables of another view leaked in",
        );
    });

    test("hangs no usages lens on a template", async () => {
        const doc = await openDocument(VIEW);

        assert.deepStrictEqual(
            await getCodeLenses(doc),
            [],
            "A template has no line the count belongs on",
        );
    });

    test("goes from a variable to the call sites naming it", async () => {
        const doc = await openDocument(VIEW);
        const line = doc.lineAt(0).text;
        const onVariable = new vscode.Position(
            0,
            line.indexOf("$monthlyPrice") + 3,
        );

        const definitions = (await eventually(
            () => getDefinitions(doc, onVariable),
            (found) => found.length > 0,
        )) as vscode.LocationLink[];

        assert.strictEqual(
            definitions.length,
            1,
            "Expected the one call site passing monthlyPrice",
        );

        assert.ok(
            definitions[0].targetUri.fsPath.endsWith("app/view-data.php"),
            `Landed on ${definitions[0].targetUri.fsPath}`,
        );
    });

    test("goes from a route name declaration to its usages", async () => {
        const doc = await openDocument(ROUTES);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => text.includes("->name('home')"));

        assert.ok(line !== -1, "Could not find the route declaration");

        const declaration = doc.lineAt(line).text;
        const onName = new vscode.Position(
            line,
            declaration.indexOf("home", declaration.indexOf("->name(")) + 1,
        );

        const definitions = await eventually(
            () => getDefinitions(doc, onName),
            (found) => found.length > 0,
        );

        assert.ok(
            definitions.length > 0,
            "Expected the usages as definitions of the route name",
        );
    });

    test("leaves the rest of the route declaration alone", async () => {
        const doc = await openDocument(ROUTES);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => text.includes("->name('home')"));

        const onRouteCall = new vscode.Position(
            line,
            doc.lineAt(line).text.indexOf("Route::get") + 2,
        );

        assert.deepStrictEqual(
            await getDefinitions(doc, onRouteCall),
            [],
            "Ctrl+click on the rest of the line should not list usages",
        );
    });

    test("goes from a config key to its usages", async () => {
        const doc = await openDocument(CONFIG);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => /^\s*['"]name['"]\s*=>/.test(text));

        assert.ok(line !== -1, "Could not find a config key");

        const declaration = doc.lineAt(line).text;
        const onKey = new vscode.Position(
            line,
            declaration.indexOf("name") + 1,
        );

        const definitions = await eventually(
            () => getDefinitions(doc, onKey),
            (found) => found.length > 0,
        );

        assert.ok(definitions.length > 0, "Expected the config key usages");
    });

    test("goes from an env variable to its usages", async () => {
        const doc = await openDocument(ENV);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => text.startsWith("APP_NAME="));

        assert.ok(line !== -1, "Could not find APP_NAME");

        const definitions = await eventually(
            () => getDefinitions(doc, new vscode.Position(line, 2)),
            (found) => found.length > 0,
        );

        assert.ok(definitions.length > 0, "Expected the env variable usages");
    });

    test("completes the public members of what the variable holds", async () => {
        const doc = await openDocument(MEMBERS);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$amounts->") + "$amounts->".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "label"),
        );

        const labels = completions.items.map((item) => item.label);

        assert.deepStrictEqual(
            ["getMonthlyPrice", "label", "seats", "CURRENCY"].filter(
                (name) => !labels.includes(name),
            ),
            [],
            `Missing members, got: ${labels.join(", ")}`,
        );

        assert.deepStrictEqual(
            ["getRawCents", "reset", "rawCents"].filter((name) =>
                labels.includes(name),
            ),
            [],
            "A member the template cannot reach was offered",
        );
    });

    test("completes the keys of an array built by the called function", async () => {
        const doc = await openDocument(KEYS);
        const line = doc.lineAt(0).text;
        const position = new vscode.Position(
            0,
            line.indexOf("$amounts['") + "$amounts['".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "setup_fee"),
        );

        const labels = completions.items.map((item) => item.label);

        assert.deepStrictEqual(
            ["setup_fee", "monthly_price", "nested"].filter(
                (key) => !labels.includes(key),
            ),
            [],
            `Missing keys, got: ${labels.join(", ")}`,
        );

        assert.ok(
            !labels.includes("not_a_key"),
            "A key of a nested array was offered",
        );
    });

    test("completes the keys of an array spelled out at the call site", async () => {
        const doc = await openDocument(KEYS);
        const line = doc.lineAt(0).text;
        const position = new vscode.Position(
            0,
            line.indexOf("$inline['") + "$inline['".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "first"),
        );

        const labels = completions.items.map((item) => item.label);

        assert.deepStrictEqual(
            ["first", "second"].filter((key) => !labels.includes(key)),
            [],
            `Missing keys, got: ${labels.join(", ")}`,
        );
    });

    test("offers no Blade directive when no @ was typed", async () => {
        const doc = await openDocument(MEMBERS);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$amounts->") + "$amounts->".length,
        );

        const completions = await getCompletions(doc, position);

        assert.deepStrictEqual(
            completions.items
                .map((item) => String(item.label))
                .filter((label) => label.startsWith("@")),
            [],
            "The directive list showed up where no directive can be written",
        );
    });

    test("completes the columns of an Eloquent model", async () => {
        const doc = await openDocument(MAIL);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$customer->") + "$customer->".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "email"),
        );

        const labels = completions.items.map((item) => item.label);

        assert.deepStrictEqual(
            ["name", "email", "password"].filter(
                (column) => !labels.includes(column),
            ),
            [],
            `Missing columns, got: ${labels.join(", ")}`,
        );
    });

    test("reads the type a typed parameter declares, with no language server", async () => {
        const doc = await openDocument(MAIL);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$amounts->") + "$amounts->".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "label"),
        );

        assert.ok(
            completions.items.some((item) => item.label === "getMonthlyPrice"),
            "The type written in the signature was not followed",
        );
    });

    test("follows a relation the call site reads on a model", async () => {
        const doc = await openDocument(RELATION);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$author->") + "$author->".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "email"),
        );

        const labels = completions.items.map((item) => item.label);

        assert.deepStrictEqual(
            ["name", "email"].filter((column) => !labels.includes(column)),
            [],
            `Missing columns of the related model, got: ${labels.join(", ")}`,
        );
    });

    test("shows the type of each variable rather than a fixed label", async () => {
        const doc = await openDocument(MAIL);
        const position = new vscode.Position(
            0,
            doc.lineAt(0).text.indexOf("$customer") + "$cust".length,
        );

        const completions = await eventually(
            () => getCompletions(doc, position),
            (list) => list.items.some((item) => item.label === "$customer"),
        );

        const details = new Map(
            completions.items.map((item) => [
                String(item.label),
                item.detail ?? "",
            ]),
        );

        assert.strictEqual(details.get("$customer"), "User");
        assert.strictEqual(details.get("$amounts"), "Amounts");

        assert.deepStrictEqual(
            completions.items
                .filter((item) => item.documentation !== undefined)
                .map((item) => item.label),
            [],
            "Documentation on an item hides its type once focused",
        );
    });
});
