import {
    declarationRange as commandRange,
    hasUsages as commandHasUsages,
} from "@src/features/command";
import {
    declarationRange as configRange,
    hasUsages as configHasUsages,
} from "@src/features/config";
import {
    declarationRange as envRange,
    hasUsages as envHasUsages,
} from "@src/features/env";
import {
    declarationRange as jobRange,
    hasUsages as jobHasUsages,
} from "@src/features/job";
import {
    declarationRange as middlewareRange,
    hasUsages as middlewareHasUsages,
} from "@src/features/middleware";
import {
    declarationRange as routeNameRange,
    hasUsages as routeNameHasUsages,
} from "@src/features/routeName";
import {
    declarationRange as translationRange,
    hasUsages as translationHasUsages,
} from "@src/features/translationKey";
import { hasUsages as viewHasUsages } from "@src/features/viewName";
import { GeneratedConfigKey } from "@src/support/generated-config";
import * as vscode from "vscode";

export type UsageSource = {
    configKey: GeneratedConfigKey;
    title: string;
    hasUsages: (doc: vscode.TextDocument, pos: vscode.Position) => boolean;
    /** Off when the declaration has no line of its own to hang a count on. */
    codeLens?: boolean;
    /** Span the usages hang off, when clicking it should open them. */
    declarationRange?: (
        doc: vscode.TextDocument,
        pos: vscode.Position,
    ) => vscode.Range | null;
};

/** Every declaration the extension can search usages for, and how to recognise one. */
export const usageSources: UsageSource[] = [
    {
        configKey: "command.references",
        title: "Find command usages",
        hasUsages: commandHasUsages,
        declarationRange: commandRange,
    },
    {
        configKey: "config.references",
        title: "Find config usages",
        hasUsages: configHasUsages,
        declarationRange: configRange,
    },
    {
        configKey: "env.references",
        title: "Find env variable usages",
        hasUsages: envHasUsages,
        declarationRange: envRange,
    },
    {
        configKey: "job.references",
        title: "Find dispatch usages",
        hasUsages: jobHasUsages,
        declarationRange: jobRange,
    },
    {
        configKey: "middleware.references",
        title: "Find middleware usages",
        hasUsages: middlewareHasUsages,
        declarationRange: middlewareRange,
    },
    {
        configKey: "routeName.references",
        title: "Find route usages",
        hasUsages: routeNameHasUsages,
        declarationRange: routeNameRange,
    },
    {
        configKey: "viewName.references",
        title: "Find view usages",
        hasUsages: viewHasUsages,
        // A template is a declaration from its first line to its last: the count would
        // either repeat down the file or sit on a line that means nothing.
        codeLens: false,
    },
    {
        configKey: "translationKey.references",
        title: "Find translation usages",
        hasUsages: translationHasUsages,
        declarationRange: translationRange,
    },
];
