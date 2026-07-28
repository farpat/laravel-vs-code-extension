import { runInLaravel } from "@src/support/php";
import { projectPath } from "@src/support/project";
import { repository } from ".";

interface PathItem {
    key: string;
    path: string;
}

export const getPaths = repository<PathItem[]>({
    load: () => {
        return runInLaravel<{ key: string; path: string }[]>(
            `
            echo json_encode([
                [
                    'key' => 'base_path',
                    'path' => base_path(),
                ],
                [
                    'key' => 'resource_path',
                    'path' => resource_path(),
                ],
                [
                    'key' => 'config_path',
                    'path' => config_path(),
                ],
                [
                    'key' => 'app_path',
                    'path' => app_path(),
                ],
                [
                    'key' => 'database_path',
                    'path' => database_path(),
                ],
                [
                    'key' => 'lang_path',
                    'path' => lang_path(),
                ],
                [
                    'key' => 'public_path',
                    'path' => public_path(),
                ],
                [
                    'key' => 'storage_path',
                    'path' => storage_path(),
                ],
        ]);
        `,
            "Paths",
        );
    },
    pattern: "config/{,*,**/*}.php",
    itemsDefault: [],
    reloadOnComposerChanges: false,
});

/**
 * PHP may run in a container (Sail, DDEV, plain Docker), where absolute paths
 * like `/var/www` do not exist on the host. Rebase them on the workspace.
 */
export const resolveToHostPath = (absolutePath: string): string => {
    const projectRoot = getPaths().items.find(
        (item) => item.key === "base_path",
    )?.path;

    if (!projectRoot || !absolutePath.startsWith(projectRoot)) {
        return absolutePath;
    }

    const pathInProject = absolutePath
        .slice(projectRoot.length)
        .replace(/^[\\/]+/, "");

    return projectPath(pathInProject);
};
