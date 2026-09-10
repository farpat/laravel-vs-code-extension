<?php

namespace App\Pricing;

final class Plan
{
    public function toAmounts(): array
    {
        return [
            'setup_fee' => 49,
            'monthly_price' => 19,
            'nested' => ['not_a_key' => true],
        ];
    }
}
