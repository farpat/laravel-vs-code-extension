"use strict";

import * as vscode from "vscode";

import os from "os";
import { LanguageClient } from "vscode-languageclient/node";
import { bladeSpacer } from "./blade/bladeSpacer";
import { onRepositoryLoaded } from "./repositories";
import { initClient } from "./blade/client";
import { commandName, openFileCommand } from "./commands";
import {
    EventListenersCodeActionProvider,
    showListeners,
} from "./features/eventListeners";
import { generateNamespaceCommand } from "./commands/generateNamespace";
import { goToRouteCommand } from "./commands/goToRoute";
import { findUsagesCommand } from "./reference/findUsagesCommand";
import {
    pintCommands,
    PintEditProvider,
    runPint,
    runPintOnCurrentFile,
    runPintOnDirtyFiles,
    runPintOnSave,
} from "./commands/pint";
import {
    extractBladeComponent,
    extractBladeComponentCommand,
} from "./commands/extractBladeComponent";
import {
    htmlClassToBladeDirectiveCommands,
    refactorAllHtmlClassesToBladeDirectives,
    refactorSelectedHtmlClassToBladeDirective,
} from "./commands/refactorHtmlClassToBladeDirective";
import {
    helpers,
    openSubmenuCommand,
    unwrapSelectionCommand,
    wrapHelperCommandNameSubCommandName,
    wrapSelectionCommand,
    wrapWithHelperCommands,
} from "./commands/wrapWithHelper";
import { configAffected } from "./support/config";
import { collectDebugInfo } from "./support/debug";
import {
    disposeWatchers,
    watchForComposerChanges,
} from "./support/fileWatcher";
import { info } from "./support/logger";
import { clearParserCaches, setParserBinaryPath } from "./support/parser";
import {
    clearDefaultPhpCommand,
    clearPhpFileCache,
    initPhp,
    initVendorWatchers,
} from "./support/php";
import { hasWorkspace, projectPathExists } from "./support/project";
import { warmUsagesIndex } from "./support/usages";
import { cleanUpTemp } from "./support/util";
import {
    registerArtisanCommands,
    registerArtisanMakeCommands,
} from "./artisan/registry";
import { configureDockerEnvironment } from "./commands/configureDockerEnvironment";
import { registerPestHelper } from "./features/pest";
import { registerTestRunner } from "./test-runner";

let client: LanguageClient;

function shouldActivate(): boolean {
    if (!hasWorkspace()) {
        info("Not activating Laravel Extension because no workspace found");
        return false;
    }

    if (!projectPathExists("artisan")) {
        info("Not activating Laravel Extension because no artisan file found");
        return false;
    }

    return true;
}

export async function activate(context: vscode.ExtensionContext) {
    info("Activating Laravel Extension...");

    initPhp();

    const PHP_LANGUAGE = { scheme: "file", language: "php" };

    context.subscriptions.push(
        vscode.commands.registerCommand(
            commandName("laravel.open"),
            openFileCommand,
        ),
        vscode.commands.registerCommand(pintCommands.all, runPint),
        vscode.commands.registerCommand(
            pintCommands.currentFile,
            runPintOnCurrentFile,
        ),
        vscode.commands.registerCommand(
            pintCommands.dirtyFiles,
            runPintOnDirtyFiles,
        ),
        vscode.languages.registerDocumentFormattingEditProvider(
            PHP_LANGUAGE,
            new PintEditProvider(),
        ),
        vscode.commands.registerCommand(
            commandName("laravel.namespace.generate"),
            generateNamespaceCommand,
        ),
        vscode.commands.registerCommand(
            commandName("laravel.goToRoute"),
            goToRouteCommand,
        ),
        vscode.commands.registerCommand(
            commandName("laravel.findUsages"),
            findUsagesCommand,
        ),
    );

    if (!shouldActivate()) {
        info(
            'Not activating Laravel Extension because "shouldActivate" returned false',
        );
        return;
    }

    info("Started");

    const [
        { Registry },
        { completionProviders },
        { Eloquent: EloquentCompletion },
        { Validation: ValidationCompletion },
        { Blade: BladeCompletion },
        { completionProvider: bladeComponentCompletion },
        { completionProvider: livewireComponentCompletion },
        {
            completionProvider: viewVariableCompletion,
            definitionProvider: viewVariableDefinition,
        },
        { completionProvider: viewVariableMemberCompletion },
        { completionProvider: viewVariableKeyCompletion },
        { CodeActionProvider },
        { refreshDiagnostics, updateDiagnostics },
        { viteEnvCodeActionProvider },
        { hoverProviders },
        { linkProviders },
        { referenceProviders },
        { UsagesCodeActionProvider },
        { UsagesCodeLensProvider },
        { UsagesDefinitionProvider },
    ] = await Promise.all([
        import("./completion/Registry.js"),
        import("./completion/CompletionProvider.js"),
        import("./completion/Eloquent.js"),
        import("./completion/Validation.js"),
        import("./completion/Blade.js"),
        import("./features/bladeComponent.js"),
        import("./features/livewireComponent.js"),
        import("./features/viewVariable.js"),
        import("./features/viewVariableMember.js"),
        import("./features/viewVariableKey.js"),
        import("./codeAction/codeActionProvider.js"),
        import("./diagnostic/diagnostic.js"),
        import("./features/env.js"),
        import("./hover/HoverProvider.js"),
        import("./link/LinkProvider.js"),
        import("./reference/ReferenceProvider.js"),
        import("./reference/UsagesCodeActionProvider.js"),
        import("./reference/UsagesCodeLensProvider.js"),
        import("./reference/UsagesDefinitionProvider.js"),
    ]);

    console.log("Laravel VS Code Started...");

    const BLADE_LANGUAGES = [
        { scheme: "file", language: "blade" },
        { scheme: "file", language: "laravel-blade" },
    ];

    const LANGUAGES = [PHP_LANGUAGE, ...BLADE_LANGUAGES];

    // Matched by file name: the language of a `.env` file depends on whichever
    // extension claims it, so targeting language ids is unreliable.
    const ENV_LANGUAGES = [{ scheme: "file", pattern: "**/.env*" }];

    initVendorWatchers();
    watchForComposerChanges();
    warmUsagesIndex();
    setParserBinaryPath(context);

    // `.` matters for nested relation paths: `whereHas('products.…')`.
    const TRIGGER_CHARACTERS = ["'", '"', "."];

    updateDiagnostics(vscode.window.activeTextEditor);

    const delegatedRegistry = new Registry(
        ...completionProviders,
        new EloquentCompletion(),
    );

    const validationRegistry = new Registry(new ValidationCompletion());

    client = initClient(context);

    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor((editor) => {
            updateDiagnostics(editor);
        }),
        vscode.workspace.onDidSaveTextDocument((event) => {
            updateDiagnostics(vscode.window.activeTextEditor);
            runPintOnSave(event);
        }),
        vscode.workspace.onDidChangeTextDocument((event) => {
            bladeSpacer(event, vscode.window.activeTextEditor);
        }),
        onRepositoryLoaded(() => refreshDiagnostics()),
        vscode.languages.registerCompletionItemProvider(
            LANGUAGES,
            delegatedRegistry,
            ...TRIGGER_CHARACTERS,
        ),
        vscode.languages.registerCompletionItemProvider(
            LANGUAGES,
            validationRegistry,
            ...TRIGGER_CHARACTERS.concat(["|"]),
        ),
        vscode.languages.registerCompletionItemProvider(
            BLADE_LANGUAGES,
            bladeComponentCompletion,
            "x",
            "-",
        ),
        vscode.languages.registerCompletionItemProvider(
            BLADE_LANGUAGES,
            livewireComponentCompletion,
            ":",
        ),
        vscode.languages.registerCompletionItemProvider(
            BLADE_LANGUAGES,
            new BladeCompletion(),
            "@",
        ),
        vscode.languages.registerCompletionItemProvider(
            BLADE_LANGUAGES,
            viewVariableCompletion,
            "$",
        ),
        vscode.languages.registerCompletionItemProvider(
            BLADE_LANGUAGES,
            viewVariableMemberCompletion,
            ">",
        ),
        vscode.languages.registerCompletionItemProvider(
            BLADE_LANGUAGES,
            viewVariableKeyCompletion,
            "'",
            '"',
            "[",
        ),
        vscode.languages.registerDefinitionProvider(
            BLADE_LANGUAGES,
            viewVariableDefinition,
        ),
        ...linkProviders.map((provider) =>
            vscode.languages.registerDocumentLinkProvider(LANGUAGES, provider),
        ),
        ...hoverProviders.map((provider) =>
            vscode.languages.registerHoverProvider(LANGUAGES, provider),
        ),
        ...referenceProviders.map((provider) =>
            vscode.languages.registerReferenceProvider(
                [...LANGUAGES, ...ENV_LANGUAGES],
                provider,
            ),
        ),
        vscode.languages.registerCodeActionsProvider(
            [...LANGUAGES, ...ENV_LANGUAGES],
            new UsagesCodeActionProvider(),
            {
                providedCodeActionKinds:
                    UsagesCodeActionProvider.providedCodeActionKinds,
            },
        ),
        vscode.languages.registerCodeLensProvider(
            [...LANGUAGES, ...ENV_LANGUAGES],
            new UsagesCodeLensProvider(),
        ),
        vscode.languages.registerDefinitionProvider(
            [...LANGUAGES, ...ENV_LANGUAGES],
            new UsagesDefinitionProvider(),
        ),
        // ...testRunnerCommands,
        // testController,
        vscode.languages.registerCodeActionsProvider(
            LANGUAGES,
            new CodeActionProvider(),
            {
                providedCodeActionKinds:
                    CodeActionProvider.providedCodeActionKinds,
            },
        ),
        vscode.languages.registerCodeActionsProvider(
            [{ scheme: "file", language: "php" }],
            new EventListenersCodeActionProvider(),
            {
                providedCodeActionKinds:
                    EventListenersCodeActionProvider.providedCodeActionKinds,
            },
        ),
        vscode.commands.registerCommand(
            commandName("laravel.showEventListeners"),
            showListeners,
        ),
        vscode.languages.registerCodeActionsProvider(
            [
                { scheme: "file", language: "plaintext" },
                { scheme: "file", language: "ini" },
            ],
            viteEnvCodeActionProvider,
            {
                providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
            },
        ),
        vscode.commands.registerCommand(
            wrapWithHelperCommands.wrap,
            openSubmenuCommand,
        ),
        vscode.commands.registerCommand(
            wrapWithHelperCommands.unwrap,
            unwrapSelectionCommand,
        ),
        ...helpers.map((helper) => {
            return vscode.commands.registerCommand(
                wrapHelperCommandNameSubCommandName(helper),
                () => wrapSelectionCommand(helper),
            );
        }),
        vscode.commands.registerCommand(
            extractBladeComponentCommand,
            extractBladeComponent,
        ),
        vscode.commands.registerCommand(
            htmlClassToBladeDirectiveCommands.selected,
            refactorSelectedHtmlClassToBladeDirective,
        ),
        vscode.commands.registerCommand(
            htmlClassToBladeDirectiveCommands.all,
            refactorAllHtmlClassesToBladeDirectives,
        ),
        ...registerArtisanMakeCommands(),
        ...registerArtisanCommands(),
        vscode.commands.registerCommand(
            commandName("laravel.docker.configure"),
            configureDockerEnvironment,
        ),
    );

    collectDebugInfo();

    vscode.workspace.onDidChangeConfiguration((event) => {
        if (configAffected(event, "phpCommand", "phpEnvironment")) {
            clearDefaultPhpCommand();
        }
    });

    registerPestHelper();
    registerTestRunner();
}

export function deactivate() {
    info("Stopped");

    if (os.platform() === "win32") {
        cleanUpTemp();
    }

    disposeWatchers();
    clearParserCaches();
    clearPhpFileCache();

    if (client) {
        client.stop();
    }
}
