<?php

namespace App;

use App\Http\Requests\RequestInputRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class RequestInputHelper
{
    public function store(Request $request)
    {
        $request->validate([
            'email' => ['required', 'email'],
            'expires_in_seconds' => ['sometimes', 'integer'],
        ]);

        $request->has('email');
        $request->integer('expires_in_seconds');
    }

    public function update(Request $request)
    {
        Validator::make($request->all(), [
            'display_name' => 'required|string',
        ])->validate();

        $request->string('display_name');
    }

    public function publish(RequestInputRequest $request)
    {
        $request->has('title');
        $request->date('published_at');
        $request->validated('missing_input');
    }
}
