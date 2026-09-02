import * as assert from "assert";
import {
    activateExtension,
    getCodeLenses,
    openDocument,
    sleep,
} from "./helper";

const FIXTURE = "routes/web.php";

suite("Usages Code Lens Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
    });

    test("counts the usages of a route name declaration", async () => {
        const doc = await openDocument(FIXTURE);
        const line = doc
            .getText()
            .split("\n")
            .findIndex((text) => text.includes("->name('home')"));

        assert.ok(line !== -1, "Could not find the route declaration");

        const deadline = Date.now() + 15000;
        let lens = undefined;

        while (Date.now() < deadline) {
            lens = (await getCodeLenses(doc)).find(
                (candidate) => candidate.range.start.line === line,
            );

            if (lens?.command && lens.command.title !== "No usages") {
                break;
            }

            await sleep(200);
        }

        assert.ok(lens, "Expected a code lens on the route declaration");
        assert.match(lens.command?.title ?? "", /\d+ usages?$/);
        assert.strictEqual(lens.command?.command, "laravel.findUsages");
    });
});
