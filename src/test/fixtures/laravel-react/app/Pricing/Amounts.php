<?php

namespace App\Pricing;

final class Amounts
{
    public const CURRENCY = 'EUR';

    public string $label = 'Mensuel';

    private int $rawCents = 0;

    public function __construct(public readonly int $seats = 1) {}

    public function getMonthlyPrice(): int
    {
        return $this->rawCents;
    }

    protected function getRawCents(): int
    {
        return $this->rawCents;
    }

    private function reset(): void
    {
        $this->rawCents = 0;
    }
}
