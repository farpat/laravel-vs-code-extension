<?php

view('pricing', ['monthlyPrice' => 19, 'seats' => 2]);

view('pricing', compact('trialDays'))
    ->with('vatRate', 20)
    ->with(['currency' => 'EUR']);

view('other-view', ['notPassedToPricing' => true]);

view('members', [
    'amounts' => new \App\Pricing\Amounts(),
]);

view('keys', [
    'amounts' => (new \App\Pricing\Plan())->toAmounts(),
    'inline' => ['first' => 1, 'second' => 2],
]);
