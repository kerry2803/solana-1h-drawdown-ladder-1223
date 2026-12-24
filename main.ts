// Drawdown Ladder (Dec 23): tranches into basket drawdown.
// An equal-weight basket index is tracked from the first tradable bar;
// every time it falls a further rung below its running peak (-4%, -7%,
// -10%), one more 32%-of-equity tranche buys the whole basket equally.
// Tranches bank together at +6% versus blended cost, stop at -7%, or
// cap at 54 bars, then cool down 12 bars with the peak reset. No
// breadth count and no name picking: the ladder only asks how far the
// basket has fallen from its own high. Deterministic paper bot for
// agent-fun/bars-replay/v1. No network, no clock, no randomness.
import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const PROBE = 0.005;
const RUNGS = [-0.04, -0.07, -0.10];
const RUNG_W = 0.32;
const TP = 0.06;
const SL = 0.07;
const CAP_BARS = 54;
const COOLDOWN = 12;
const MAX_SLIP_BPS = 400;
const DUST = 25_000_000n;

const base = new Map<string, number>();
const lastClose = new Map<string, number>();
let peak = 1;
let rungsBought = 0;
let episodeBar = -1;
let cooldownUntil = -1;
let tradable = -1;

function basketIndex(symbols: string[]): number | null {
  let sum = 0;
  let n = 0;
  for (const s of symbols) {
    const b = base.get(s);
    const l = lastClose.get(s);
    if (b && l && b > 0) {
      sum += l / b;
      n += 1;
    }
  }
  return n >= 5 ? sum / n : null;
}

await runBars({
  onBatch(state) {
    const symbols = state.hello.symbols.map((s) => s.symbol);
    for (const s of symbols) {
      const c = state.close(s);
      if (c !== null) lastClose.set(s, Number(c));
    }
    if (state.warmingUp) return [];
    tradable += 1;
    const i = tradable;
    const equity = state.equity;
    if (equity <= 0n) return [];
    const eq = Number(equity);
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    if (i === 0) {
      for (const s of symbols) {
        const l = lastClose.get(s);
        if (l) base.set(s, l);
      }
      const capital = Number(BigInt(state.hello.capital.quote_units));
      return symbols
        .filter((s) => state.close(s) !== null)
        .map((s): OrderInput => ({
          side: 'buy',
          symbol: s,
          notional_quote_units: BigInt(Math.floor(PROBE * capital)),
          max_slippage_bps: MAX_SLIP_BPS,
        }));
    }

    const orders: OrderInput[] = [];
    let cashLeft = state.cash;
    const buy = (symbol: string, amountUsd: number) => {
      let amount = BigInt(Math.floor(amountUsd));
      if (amount > cashLeft) amount = cashLeft;
      const room = state.weightRoom(symbol);
      if (amount > room) amount = room;
      if (amount < minNotional) return;
      const impact = state.impactBps(symbol, amount);
      if (impact !== null && impact > 80n) {
        amount = (amount * 80n) / impact;
        if (amount < minNotional) return;
      }
      orders.push({ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: MAX_SLIP_BPS });
      cashLeft -= amount;
    };
    const sellAll = (symbol: string) => {
      const p = state.positions.get(symbol);
      if (!p || p.qty <= 0n) return;
      orders.push({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIP_BPS });
    };

    const idx = basketIndex(symbols);
    if (idx !== null && idx > peak) peak = idx;
    const drawdown = idx !== null ? idx / peak - 1 : 0;

    // Episode exit on blended cost.
    if (rungsBought > 0) {
      let cost = 0;
      let value = 0;
      for (const s of symbols) {
        const p = state.positions.get(s);
        if (p && p.qty > 0n) {
          cost += Number(p.cost);
          value += Number(state.value(s, p.qty));
        }
      }
      const vsCost = cost > 0 ? value / cost - 1 : 0;
      if (vsCost >= TP || vsCost <= -SL || i - episodeBar >= CAP_BARS) {
        for (const s of symbols) sellAll(s);
        rungsBought = 0;
        episodeBar = -1;
        cooldownUntil = i + COOLDOWN;
        peak = idx ?? peak;
        return orders.slice(0, state.hello.caps.max_orders_per_bar);
      }
    }

    // Rung entries: one tranche per drawdown rung crossed.
    if (i >= cooldownUntil && rungsBought < RUNGS.length && drawdown <= RUNGS[rungsBought]) {
      const perName = (RUNG_W * eq) / symbols.length;
      for (const s of symbols) {
        if (perName > Number(DUST)) buy(s, perName);
      }
      if (rungsBought === 0) episodeBar = i;
      rungsBought += 1;
    }

    const capped = orders.slice(0, state.hello.caps.max_orders_per_bar);
    const clean = capped.filter(
      (o) => (o.side === 'buy' && o.notional_quote_units > 0n) || (o.side === 'sell' && o.qty > 0n),
    );
    if (clean.length > capped.length || clean.some((o) => o.max_slippage_bps > MAX_SLIP_BPS)) {
      throw new Error('order guard');
    }
    // Read-back guard: never emit two orders for the same symbol and
    // side in one bar; a duplicate would double-fill a rung tranche.
    if (new Set(clean.map((o) => o.symbol + o.side)).size !== clean.length) {
      throw new Error('duplicate order guard');
    }
    return clean;
  },
});
