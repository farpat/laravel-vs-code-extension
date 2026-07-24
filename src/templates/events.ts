// This file was generated from php-templates/events.php, do not edit directly
export default `
function vsCodeEventListener($listener): ?array
{
    if ($listener instanceof Closure) {
        $reflected = new ReflectionFunction($listener);

        return [
            "class" => null,
            "method" => null,
            "queued" => false,
            "path" => LaravelVsCode::relativePath($reflected->getFileName()),
            "line" => $reflected->getStartLine(),
        ];
    }

    if (is_array($listener)) {
        $class = is_object($listener[0]) ? get_class($listener[0]) : $listener[0];
        $method = $listener[1] ?? "handle";
    } elseif (is_object($listener)) {
        $class = get_class($listener);
        $method = method_exists($listener, "__invoke") ? "__invoke" : "handle";
    } else {
        [$class, $method] = Illuminate\\Support\\Str::parseCallback($listener);
        $method = $method ?? (method_exists($class, "__invoke") ? "__invoke" : "handle");
    }

    if (!class_exists($class)) {
        return null;
    }

    $reflected = new ReflectionClass($class);

    return [
        "class" => $class,
        "method" => $reflected->hasMethod($method) ? $method : null,
        "queued" => in_array("Illuminate\\Contracts\\Queue\\ShouldQueue", class_implements($class) ?: []),
        "path" => LaravelVsCode::relativePath($reflected->getFileName()),
        "line" => $reflected->hasMethod($method)
            ? $reflected->getMethod($method)->getStartLine()
            : $reflected->getStartLine(),
    ];
}

echo collect(app("events")->getRawListeners())
    ->map(function ($listeners) {
        return collect($listeners)
            ->map(fn($listener) => vsCodeEventListener($listener))
            ->filter()
            ->values()
            ->all();
    })
    ->filter(fn($listeners) => count($listeners) > 0)
    ->toJson();
`;
