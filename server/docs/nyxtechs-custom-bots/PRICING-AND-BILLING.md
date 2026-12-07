# Pricing & Billing

## Separation of Accounts

- `users.wallet_balance`: Customer's platform wallet (`ledger_type = 'customer_wallet'`).
- `nyxtechs_tx`: Reseller's NyxTechs TX wholesale ledger (`ledger_type = 'nyxtechs_tx'`).
- `bwm_xd`: Reseller's BWM XMD XD ledger (`ledger_type = 'bwm_xd'`).

The platform's NyxTechs TX balance is **never** treated as a customer's balance.

## Explicit Exchange Rates

Rates are configured by admins in `reseller_exchange_rates` (`PUT /api/reseller/admin/exchange-rates`). The platform never assumes `1 TX = 1 KES`. If a required conversion rate is missing, the operation fails with `503 EXCHANGE_RATE_NOT_CONFIGURED`.

## Immutable Pricing Snapshots

Every order records `orders.pricing_snapshot` containing:
- `customer_selling_price` and `customer_currency`
- `wholesale_cost` and `wholesale_currency`
- `provider_reported_cost`
- `internal_platform_cost`
- `estimated_margin`
- `exchange_rate` (`from_currency`, `to_currency`, `rate`, `source`)

Future catalogue price edits do not alter existing order snapshots.

## Atomic Debits & Refunds

- `chargeCustomerWalletAtomically` locks the `orders` row (idempotency) and `users` row (`FOR UPDATE`), rejects negative balances (`402 INSUFFICIENT_WALLET_BALANCE`) or suspended accounts (`403`), debits `users.wallet_balance`, and writes the `customer_wallet` debit transaction in one PostgreSQL transaction.
- Definite upstream failures trigger `refundCustomerOrderAtomically` (`status = 'refunded'`, `direction = 'credit'`).
- Uncertain outcomes (`isUncertain = true`) mark the order/deployment `uncertain` and require admin reconciliation rather than automatic retry or blind refund.

