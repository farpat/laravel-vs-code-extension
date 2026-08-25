<?php

use App\Models\User;
use Illuminate\Routing\Attributes\Controllers\Authorize;
use Illuminate\Support\Facades\Gate;

Gate::has('test-auth');
Gate::has('test-auth-alt');
Gate::has('test-auth');

#[Authorize('test-auth')]
class AuthorizeAttributeHelper {}

#[Authorize('test-auth-alt')]
class AuthorizeAttributeAltHelper {}

class PolicyHelper
{
    private User $currentUser;

    public function store(): void
    {
        Gate::authorize('create', User::class);
    }

    public function show(User $model): void
    {
        Gate::authorize('view', $model);
    }

    public function destroy(User $model): void
    {
        Gate::authorize(ability: 'delete', arguments: $model);
    }

    public function purge(): void
    {
        Gate::authorize('delete', $this->currentUser);
    }
}
