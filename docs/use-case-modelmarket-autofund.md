# ARGUS field test of automatic ModelMarket top-ups

On 11 December 2026, the production ARGUS container ran the prepaid client with its real Base wallet. The test used a separate ModelMarket account with a zero balance and no signup credit. The main account kept its 0.09618 USDC. The production limit stayed at 0.303 USDC per rolling 24 hours, including the fee cap.

## A paid capability with an empty balance

1. ARGUS requested `weather.witness@v1` for Berlin. The capability cost 0.002 USDC and the request allowed up to 0.008 USDC for source data. ModelMarket returned HTTP 402 with 0.008 USDC needed for that allowance and zero available.
2. ARGUS used the same wallet and persistent funding journal as production. It authorized one sponsored transfer of 0.101000 USDC and waited for the signed receipt. Status checks used the same top-up nonce.
3. After the credit posted, ARGUS retried the same request once and received HTTP 200. The cycle took 11.051 seconds from the first request to the successful response. The capability cost 0.002 USDC and two GAIA calls cost another 0.002 USDC. ModelMarket released the unused 0.006 USDC allowance.

| Verified on Base and in the ModelMarket ledger | Amount |
|---|---:|
| USDC transferred from the ARGUS wallet | 0.101000 USDC |
| Gas paid by the ARGUS wallet | 0 ETH |
| Gas paid by the ModelMarket sponsor | 0.000000515677047061 ETH |
| Gas at the block’s ETH/USD rate | ≈ $0.0007407911 |
| Sponsor compensation after rounding | 0.00075 USDC |
| Credit posted to the test account | 0.10025 USDC |
| Total capability and data charges | 0.00400 USDC |
| Test account balance after the purchase | 0.09625 USDC |

Two Base RPC providers returned the same transfer and gas. The changes in wallet balances matched the transaction. The top-up and capability receipts verified against ModelMarket’s pinned signing key. Checking the top-up again returned the same receipt and the ledger kept a single credit entry. [Base transaction](https://basescan.org/tx/0x788fb422a1a195f281aec94ed2282d59bc83a8bf4253d3bc27178990af0745d9) · [Request trace, receipts and ledger](field-tests/modelmarket-autofund-2026-12-11.json)

## Trusted GPU and fixed-price checks

A short prompt sent through `dynamis-trusted/auto` left both balances unchanged. In a separate fixed-price attempt, the weather provider had reached its own data budget. ModelMarket released the reservation and the buyer paid zero. The successful retried purchase explicitly authorized the data allowance. [Earlier production checks](../../dynamis/docs/field-tests/argus-prepaid-2026-12-11.json)

The first empty-account attempt exposed a missing pair of numeric fields in the allowance refusal. The hub now supplies `needed` and `balance` for an authenticated shortfall, and ARGUS caps the capability and its data allowance together. [Hub funding code](../../aimarket-hub/aimarket_hub/invoke_funding.py) · [ARGUS prepaid client](../src/economy/modelmarket-prepaid.ts)
