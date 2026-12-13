# ARGUS 自动充值 ModelMarket 并重试购买的生产实测

2026 年 12 月 11 日，预付费客户端在 ARGUS 生产容器中使用真实的 Base 钱包运行。测试使用单独的 ModelMarket 账户，初始余额和赠金均为零。主账户保留了 0.09618 USDC。生产环境的充值上限仍为滚动 24 小时内 0.303 USDC，包含预留的手续费上限。

## 从零余额购买能力

1. ARGUS 请求查询柏林的 `weather.witness@v1`。能力价格为 0.002 USDC，调用允许预留最多 0.008 USDC 购买数据。ModelMarket 返回 HTTP 402，标明需预留 0.008 USDC，可用余额为零。
2. ARGUS 使用生产钱包和同一份持久化充值记录，签署一笔 0.101000 USDC 的代付燃气费转账，并等待签名收据。后续状态查询沿用同一充值编号。
3. 入账后，ARGUS 自动重试一次相同的调用，收到 HTTP 200。从首次调用到成功返回用时 11.051 秒。能力费用为 0.002 USDC，两次 GAIA 调用另花费 0.002 USDC，其余 0.006 USDC 预留款已释放。

| Base 和 ModelMarket 账本核对项 | 金额 |
|---|---:|
| 从 ARGUS 钱包转出 | 0.101000 USDC |
| ARGUS 钱包支付的燃气费 | 0 ETH |
| ModelMarket 代付方支付的燃气费 | 0.000000515677047061 ETH |
| 按交易所在区块的 ETH/USD 价格换算 | 约 0.0007407911 USD |
| 舍入后补偿给代付方的费用 | 0.00075 USDC |
| 测试账户实际入账 | 0.10025 USDC |
| 能力与数据调用总扣款 | 0.00400 USDC |
| 测试账户最终余额 | 0.09625 USDC |

两个 Base RPC 节点返回的转账和燃气费一致，且与钱包余额变动相符。充值收据和能力调用收据均用固定的 ModelMarket 签名公钥验证。再次查询返回同一张充值收据，账本只记录了一笔充值。 [Base 交易](https://basescan.org/tx/0x788fb422a1a195f281aec94ed2282d59bc83a8bf4253d3bc27178990af0745d9) · [调用记录、收据和账本](field-tests/modelmarket-autofund-2026-12-11.json)

## 可信 GPU 与固定价格调用

通过 `dynamis-trusted/auto` 发送一条简短请求后，两个账户余额均保持不变。另一次固定价格调用中，天气提供方的数据预算已用完，ModelMarket 解除了预留款，买方支付 0 USDC。成功重试的请求明确授权了数据预留款。 [此前的生产验证](../../dynamis/docs/field-tests/argus-prepaid-2026-12-11.json)

第一次零余额测试发现，预留失败的响应缺少数值字段。现在，Hub 会向已认证的买方返回 `needed` 和 `balance`，ARGUS 会检查能力价格与数据预留款之和是否在限额内。 [Hub 资金预留代码](../../aimarket-hub/aimarket_hub/invoke_funding.py) · [ARGUS 预付费客户端](../src/economy/modelmarket-prepaid.ts)
