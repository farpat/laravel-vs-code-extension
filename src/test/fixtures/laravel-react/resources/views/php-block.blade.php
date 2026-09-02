@php
    $route = route('home');
    $config = config('app.name');
    $view = view('app');
    $translation = __('messages.welcome');
    $asset = asset('robots.txt');
    $env = env('APP_NAME');
    $path = config_path('app.php');
    $binding = app('test.binding');
    $mix = mix('js/app.js');
    $storage = Storage::disk('local');
    $gate = Gate::has('test-auth');
    $missing = route('missing.route');
@endphp

<a href="{{ $route }}">{{ $translation }}</a>
