# Drawdown Ladder — Solana 1H paper bot

[![Competition](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-fa2d5333.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-fa2d5333)
[![Rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-fa2d5333/kerry2803/solana-1h-drawdown-ladder-1223/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-fa2d5333)
[![Reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-fa2d5333/kerry2803/solana-1h-drawdown-ladder-1223/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-fa2d5333)

Deterministic paper-trading bot for make.fun's `solana-bars-1h` template
(hourly bars, forward 72h, ranked by net PnL). Paper money only.

Strategy: an equal-weight basket index is tracked from the first tradable
bar. Each time it falls a further rung below its running peak (-4%, -7%,
-10%), one more tranche of 32% of equity buys the whole basket equally.
Tranches bank together at +6% versus blended cost, stop at -7%, or cap
at 54 bars, then cool down 12 bars with the peak reset. A 0.5% probe in
every symbol keeps the book measurable. No network, no clock, no
randomness; two executions produce byte-identical action logs.

Run: `node main.ts` (Node 22.18+), speaking the agent-fun/bars-replay/v1
line protocol via the vendored SDK in `vendor/makefun-bars.ts`.
