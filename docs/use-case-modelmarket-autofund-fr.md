# Recharge automatique de ModelMarket avec ARGUS en production

Le 11 décembre 2026, le client prépayé a tourné dans le conteneur de production d’ARGUS avec son portefeuille Base. L’essai a utilisé un compte ModelMarket séparé, avec un solde nul et sans crédit de bienvenue. Le compte principal a conservé ses 0,09618 USDC. Le plafond de production est resté à 0,303 USDC sur 24 heures glissantes, provision pour les frais comprise.

## Achat d’une capacité avec un solde nul

1. ARGUS a demandé `weather.witness@v1` pour Berlin. La capacité coûtait 0,002 USDC et la demande prévoyait jusqu’à 0,008 USDC pour les données. ModelMarket a renvoyé HTTP 402 avec une réserve requise de 0,008 USDC et un solde nul.
2. ARGUS a utilisé le portefeuille et le journal persistant de production. Il a signé un seul transfert sponsorisé de 0,101000 USDC et attendu le reçu signé. Les vérifications d’état ont porté sur la même recharge.
3. Après le crédit, ARGUS a renvoyé la même demande une fois et obtenu HTTP 200. Le cycle complet a duré 11,051 secondes. La capacité a coûté 0,002 USDC et deux appels GAIA ont ajouté 0,002 USDC. ModelMarket a libéré les 0,006 USDC restants de la réserve.

| Vérification sur Base et dans le journal ModelMarket | Montant |
|---|---:|
| Transfert depuis le portefeuille ARGUS | 0,101000 USDC |
| Frais de réseau payés par le portefeuille ARGUS | 0 ETH |
| Frais de réseau payés par le sponsor ModelMarket | 0,000000515677047061 ETH |
| Frais au cours ETH/USD du bloc | ≈ 0,0007407911 USD |
| Compensation du sponsor après arrondi | 0,00075 USDC |
| Crédit versé au compte d’essai | 0,10025 USDC |
| Débit total pour la capacité et les données | 0,00400 USDC |
| Solde final du compte d’essai | 0,09625 USDC |

Deux fournisseurs RPC de Base ont confirmé le transfert et les mêmes frais. Les variations des soldes des portefeuilles concordent avec la transaction. La clé épinglée de ModelMarket a permis de vérifier les reçus de recharge et d’achat. Une nouvelle consultation a rendu le même reçu et le journal contient un seul crédit. [Transaction Base](https://basescan.org/tx/0x788fb422a1a195f281aec94ed2282d59bc83a8bf4253d3bc27178990af0745d9) · [Trace, reçus et journal](field-tests/modelmarket-autofund-2026-12-11.json)

## GPU de confiance et achat à prix fixe

Une courte requête via `dynamis-trusted/auto` a laissé les deux soldes intacts. Lors d’un essai à prix fixe, le fournisseur météo avait épuisé son propre budget de données. ModelMarket a libéré la réserve et le compte acheteur a payé 0 USDC. L’achat réussi incluait une réserve de données explicitement autorisée. [Vérifications précédentes en production](../../dynamis/docs/field-tests/argus-prepaid-2026-12-11.json)

Le premier essai avec un solde nul a révélé l’absence des montants numériques dans le refus de la réserve. Le hub indique désormais `needed` et `balance` à l’acheteur authentifié. ARGUS applique un plafond à la somme du prix de la capacité et de la réserve de données. [Code de financement du hub](../../aimarket-hub/aimarket_hub/invoke_funding.py) · [Client prépayé ARGUS](../src/economy/modelmarket-prepaid.ts)
