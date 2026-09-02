import { hasUsages as commandHasUsages } from "@src/features/command";
import { hasUsages as configHasUsages } from "@src/features/config";
import { hasUsages as envHasUsages } from "@src/features/env";
import { hasUsages as jobHasUsages } from "@src/features/job";
import { hasUsages as middlewareHasUsages } from "@src/features/middleware";
import { hasUsages as routeNameHasUsages } from "@src/features/routeName";
import { hasUsages as translationHasUsages } from "@src/features/translationKey";
import { hasUsages as viewHasUsages } from "@src/features/viewName";
import { GeneratedConfigKey } from "@src/support/generated-config";
import * as vscode from "vscode";

export type UsageSource = {
    configKey: GeneratedConfigKey;
    title: string;
    hasUsages: (doc: vscode.TextDocument, pos: vscode.Position) => boolean;
};

/** Every declaration the extension can search usages for, and how to recognise one. */
export const usageSources: UsageSource[] = [
    {
        configKey: "command.references",
        title: "Find command usages",
        hasUsages: commandHasUsages,
    },
    {
        configKey: "config.references",
        title: "Find config usages",
        hasUsages: configHasUsages,
    },
    {
        configKey: "env.references",
        title: "Find env variable usages",
        hasUsages: envHasUsages,
    },
    {
        configKey: "job.references",
        title: "Find dispatch usages",
        hasUsages: jobHasUsages,
    },
    {
        configKey: "middleware.references",
        title: "Find middleware usages",
        hasUsages: middlewareHasUsages,
    },
    {
        configKey: "routeName.references",
        title: "Find route usages",
        hasUsages: routeNameHasUsages,
    },
    {
        configKey: "viewName.references",
        title: "Find view usages",
        hasUsages: viewHasUsages,
    },
    {
        configKey: "translationKey.references",
        title: "Find translation usages",
        hasUsages: translationHasUsages,
    },
];
