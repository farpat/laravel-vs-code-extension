<?php

namespace App;

use App\Models\Post;
use App\Models\User;
use App\Pricing\Amounts;

final class MailData
{
    public function toMail(User $customer, Amounts $amounts): void
    {
        view('mail-view', [
            'customer' => $customer,
            'amounts' => $amounts,
        ]);
    }

    public function show(Post $post): void
    {
        view('relation-view', [
            'author' => $post->author,
        ]);
    }
}
