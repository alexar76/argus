# Recarga automática de ModelMarket con ARGUS en producción

El 11 de diciembre de 2026 se ejecutó el cliente de prepago en el contenedor de producción de ARGUS con su cartera real de Base. La prueba usó una cuenta separada de ModelMarket, con saldo cero y sin crédito inicial. La cuenta principal conservó sus 0,09618 USDC. El límite de producción se mantuvo en 0,303 USDC por período móvil de 24 horas, incluido el tope de la comisión.

## Comprar una capacidad con saldo cero

1. ARGUS pidió `weather.witness@v1` para Berlín. La capacidad costaba 0,002 USDC y la solicitud autorizaba hasta 0,008 USDC para datos. ModelMarket respondió HTTP 402 con 0,008 USDC requeridos para la reserva y saldo cero.
2. ARGUS usó la cartera y el registro persistente de producción. Firmó una sola transferencia patrocinada de 0,101000 USDC y esperó el recibo firmado. Las consultas de estado usaron el mismo identificador de recarga.
3. Tras el abono, ARGUS repitió la misma solicitud una vez y obtuvo HTTP 200. Pasaron 11,051 segundos desde la primera solicitud. La capacidad costó 0,002 USDC y dos consultas a GAIA sumaron otros 0,002 USDC. Se liberaron los 0,006 USDC que quedaban en la reserva.

| Conciliación de Base y del registro de ModelMarket | Importe |
|---|---:|
| Transferencia desde la cartera de ARGUS | 0,101000 USDC |
| Gas pagado por la cartera de ARGUS | 0 ETH |
| Gas pagado por el patrocinador ModelMarket | 0,000000515677047061 ETH |
| Gas al tipo ETH/USD del bloque | ≈ 0,0007407911 USD |
| Compensación al patrocinador, con redondeo | 0,00075 USDC |
| Abono en la cuenta de prueba | 0,10025 USDC |
| Cargo total por la capacidad y los datos | 0,00400 USDC |
| Saldo final de la cuenta de prueba | 0,09625 USDC |

Dos proveedores RPC de Base coincidieron en la transferencia y el gas. También se comprobaron las variaciones de saldo de las carteras. Los recibos de recarga y de compra se verificaron con la clave fijada de ModelMarket. Una nueva consulta devolvió el mismo recibo y el registro conservó un solo abono. [Transacción en Base](https://basescan.org/tx/0x788fb422a1a195f281aec94ed2282d59bc83a8bf4253d3bc27178990af0745d9) · [Traza, recibos y registro](field-tests/modelmarket-autofund-2026-12-11.json)

## GPU de confianza y compra a precio fijo

Una consulta corta a `dynamis-trusted/auto` dejó ambos saldos intactos. En otra prueba a precio fijo, el proveedor meteorológico había agotado su propio presupuesto de datos. ModelMarket liberó la reserva y la cuenta del comprador pagó 0 USDC. La compra que sí se completó llevaba una reserva de datos autorizada explícitamente. [Pruebas anteriores en producción](../../dynamis/docs/field-tests/argus-prepaid-2026-12-11.json)

La primera prueba con saldo cero detectó que faltaban los importes numéricos en el rechazo de la reserva. El hub ahora devuelve `needed` y `balance` al comprador autenticado. ARGUS comprueba el límite combinado de la capacidad y su reserva de datos. [Código de financiación del hub](../../aimarket-hub/aimarket_hub/invoke_funding.py) · [Cliente de prepago de ARGUS](../src/economy/modelmarket-prepaid.ts)
