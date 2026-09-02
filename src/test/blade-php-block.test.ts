import * as vscode from "vscode";
import {
    assertCompletions,
    assertDiagnostics,
    assertLinks,
} from "./assertions";
import { activateExtension, getLinks, openDocument, sleep } from "./helper";

const FIXTURE = "resources/views/php-block.blade.php";

const links = [
    { line: "$route = route('home');", target: "routes/web.php" },
    { line: "$config = config('app.name');", target: "config/app.php" },
    { line: "$view = view('app');", target: "resources/views/app.blade.php" },
    {
        line: "$translation = __('messages.welcome');",
        target: "lang/en/messages.php",
    },
    { line: "$asset = asset('robots.txt');", target: "public/robots.txt" },
    { line: "$env = env('APP_NAME');", target: "/.env" },
    { line: "$path = config_path('app.php');", target: "config/app.php" },
    {
        line: "$binding = app('test.binding');",
        target: "app/Providers/AppBindingTestServiceProvider.php",
    },
    { line: "$mix = mix('js/app.js');", target: "public/build/assets" },
    {
        line: "$storage = Storage::disk('local');",
        target: "config/filesystems.php",
    },
    {
        line: "$gate = Gate::has('test-auth');",
        target: "app/Providers/AuthTestServiceProvider.php",
    },
];

/**
 * Each repository loads on first use, so the suite that asks first sees an empty list.
 * Waiting for the expected number of links keeps the assertions below about the Blade
 * block itself rather than about which suite happened to run before this one.
 */
const documentWithLinks = async (): Promise<vscode.TextDocument> => {
    const doc = await openDocument(FIXTURE);
    const start = Date.now();

    while (Date.now() - start < 60000) {
        if ((await getLinks(doc)).length >= links.length) {
            return doc;
        }

        await sleep(250);
    }

    return doc;
};

suite("Blade @php Block Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
        await documentWithLinks();
    });

    test("provides links inside a @php block", async () => {
        await assertLinks({ doc: await openDocument(FIXTURE), lines: links });
    });

    test("provides completions inside a @php block", async () => {
        await assertCompletions({
            doc: await openDocument(FIXTURE),
            lines: ["$route = route('home');"],
            expects: ["home", "dashboard"],
        });
    });

    test("provides diagnostics inside a @php block", async () => {
        await assertDiagnostics({
            doc: await openDocument(FIXTURE),
            lines: [
                {
                    line: "$missing = route('missing.route');",
                    code: "route",
                    contains: ["missing.route", "not found"],
                },
            ],
        });
    });
});
