import {
    assertCompletions,
    assertDiagnostics,
    assertLinks,
} from "./assertions";
import { activateExtension, openDocument } from "./helper";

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

suite("Blade @php Block Test Suite", () => {
    suiteSetup(async () => {
        await activateExtension();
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
