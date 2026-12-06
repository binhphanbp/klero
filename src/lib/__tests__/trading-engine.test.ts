import { describe, expect, it } from 'vitest';
import {
  cancelOpenOrder,
  createConditionalOrder,
  executeFill,
  getReservedCashUsd,
  getReservedQuantity,
  matchOpenOrders,
  shouldTriggerOrder,
  type TradingAccountState,
} from '@/lib/trading-engine';

function makeBaseState(): TradingAccountState {
  return {
    cashUsd: 5000,
    holdings: [
      {
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        quantity: 0.1,
        avgBuyPriceUsd: 60000,
      },
    ],
    openOrders: [],
    transactions: [],
  };
}

describe('Klero Trading & Order Matching Engine', () => {
  it('executes market buy with weighted average cost basis and deducts cash', () => {
    const res = executeFill(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'buy',
      orderType: 'market',
      amountUsd: 1000,
      executionPriceUsd: 70000,
      strategyTag: 'DCA',
      fxRateAtExecution: 25800,
    });

    expect(res.ok).toBe(true);
    expect(res.nextState!.cashUsd).toBeCloseTo(4000, 2);
    const btc = res.nextState!.holdings.find((h) => h.tokenId === 'bitcoin')!;
    expect(btc.quantity).toBeGreaterThan(0.114);
    expect(btc.avgBuyPriceUsd).toBeGreaterThan(60000);
    expect(btc.avgBuyPriceUsd).toBeLessThan(70000);
    expect(res.transaction!.strategyTag).toBe('DCA');
  });

  it('executes market sell and calculates realized PnL net of fee', () => {
    const res = executeFill(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      orderType: 'market',
      amountUsd: 3500,
      executionPriceUsd: 70000,
      strategyTag: 'Rebalance',
      fxRateAtExecution: 25800,
    });

    expect(res.ok).toBe(true);
    // Sold 0.05 BTC bought @ 60000, sold @ 70000 => +$500 gross - $3.50 fee = +$496.50
    expect(res.transaction!.realizedPnlUsd).toBeCloseTo(496.5, 1);
    expect(res.nextState!.cashUsd).toBeCloseTo(5000 + 3500 - 3.5, 2);
  });

  it('validates conditional limit buy direction and prevents double-spending reserved cash', () => {
    const invalid = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'buy',
      type: 'limit',
      triggerPriceUsd: 72000,
      currentPriceUsd: 70000,
      amountUsd: 2000,
    });
    expect(invalid.ok).toBe(false);

    const first = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'buy',
      type: 'limit',
      triggerPriceUsd: 65000,
      currentPriceUsd: 70000,
      amountUsd: 3500,
      strategyTag: 'Dip Buy',
    });
    expect(first.ok).toBe(true);
    expect(getReservedCashUsd(first.nextState!.openOrders)).toBe(3500);

    // Only $1500 unreserved left -> $2000 order must fail
    const second = createConditionalOrder(first.nextState!, {
      tokenId: 'ethereum',
      symbol: 'ETH',
      name: 'Ethereum',
      side: 'buy',
      type: 'limit',
      triggerPriceUsd: 2200,
      currentPriceUsd: 2500,
      amountUsd: 2000,
    });
    expect(second.ok).toBe(false);
    expect(second.error).toContain('Insufficient unreserved cash');
  });

  it('locks holding units for Stop-Loss sell orders and prevents selling locked units', () => {
    const sl = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      type: 'stop_loss',
      triggerPriceUsd: 55000,
      currentPriceUsd: 60000,
      amountUsd: 4800, // 0.08 BTC locked out of 0.1 BTC
    });
    expect(sl.ok).toBe(true);
    expect(getReservedQuantity(sl.nextState!.openOrders, 'bitcoin')).toBeCloseTo(
      0.08,
      4
    );

    // Trying to market sell $3000 (0.05 BTC) when only 0.02 BTC ($1200) is unreserved fails
    const blockedSell = executeFill(sl.nextState!, {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      orderType: 'market',
      amountUsd: 3000,
      executionPriceUsd: 60000,
      fxRateAtExecution: 25800,
    });
    expect(blockedSell.ok).toBe(false);
  });

  it('automatically triggers and fills Limit Buy and Stop-Loss orders when price crosses', () => {
    const withLimit = createConditionalOrder(makeBaseState(), {
      tokenId: 'ethereum',
      symbol: 'ETH',
      name: 'Ethereum',
      side: 'buy',
      type: 'limit',
      triggerPriceUsd: 2400,
      currentPriceUsd: 2600,
      amountUsd: 1000,
      strategyTag: 'Dip Buy',
    }).nextState!;

    const withBoth = createConditionalOrder(withLimit, {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      type: 'stop_loss',
      triggerPriceUsd: 58000,
      currentPriceUsd: 62000,
      amountUsd: 3100, // 0.05 BTC
      strategyTag: 'Rebalance',
    }).nextState!;

    expect(shouldTriggerOrder(withBoth.openOrders[0], 59000)).toBe(false);
    expect(shouldTriggerOrder(withBoth.openOrders[0], 57500)).toBe(true);

    const matched = matchOpenOrders(
      withBoth,
      { ethereum: 2350, bitcoin: 57500 },
      25850
    );

    expect(matched.filledOrders).toHaveLength(2);
    expect(matched.nextState.openOrders).toHaveLength(0);
    expect(matched.nextState.holdings.some((h) => h.tokenId === 'ethereum')).toBe(
      true
    );
    expect(matched.nextState.transactions).toHaveLength(2);
  });

  it('cancels an open order and releases reserved funds immediately', () => {
    const withOrder = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'buy',
      type: 'limit',
      triggerPriceUsd: 60000,
      currentPriceUsd: 65000,
      amountUsd: 4000,
    });

    const cancelled = cancelOpenOrder(
      withOrder.nextState!,
      withOrder.order!.id
    );
    expect(cancelled.openOrders).toHaveLength(0);
    expect(getReservedCashUsd(cancelled.openOrders)).toBe(0);
  });

  it('validates Limit Sell / Take-Profit direction and fills when price climbs to target', () => {
    const invalidTp = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      type: 'take_profit',
      triggerPriceUsd: 55000, // below spot 60000 -> invalid
      currentPriceUsd: 60000,
      amountUsd: 3000,
    });
    expect(invalidTp.ok).toBe(false);

    const validTp = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      type: 'take_profit',
      triggerPriceUsd: 72000,
      currentPriceUsd: 60000,
      amountUsd: 3000, // 0.05 BTC locked at spot 60k
      strategyTag: 'Breakout',
    });
    expect(validTp.ok).toBe(true);
    expect(shouldTriggerOrder(validTp.order!, 71999)).toBe(false);
    expect(shouldTriggerOrder(validTp.order!, 72500)).toBe(true);

    const matched = matchOpenOrders(validTp.nextState!, { bitcoin: 72500 }, 25900);
    expect(matched.filledOrders).toHaveLength(1);
    expect(matched.nextState.transactions[0]?.realizedPnlUsd).toBeGreaterThan(500);
  });

  it('removes a holding completely on full-position sell without leaving dust', () => {
    const res = executeFill(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      orderType: 'market',
      amountUsd: 6500, // 0.1 BTC @ 65000 = $6500
      executionPriceUsd: 65000,
      fxRateAtExecution: 25800,
    });

    expect(res.ok).toBe(true);
    expect(res.nextState!.holdings).toHaveLength(0);
    expect(res.transaction!.realizedPnlUsd).toBeCloseTo(500 - 6.5, 1);
  });

  it('rejects non-positive trade amounts and sells on unheld assets', () => {
    const zeroBuy = executeFill(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'buy',
      orderType: 'market',
      amountUsd: 0,
      executionPriceUsd: 60000,
      fxRateAtExecution: 25800,
    });
    expect(zeroBuy.ok).toBe(false);

    const unheldSell = executeFill(makeBaseState(), {
      tokenId: 'solana',
      symbol: 'SOL',
      name: 'Solana',
      side: 'sell',
      orderType: 'market',
      amountUsd: 100,
      executionPriceUsd: 150,
      fxRateAtExecution: 25800,
    });
    expect(unheldSell.ok).toBe(false);
  });

  it('executes triggered Stop-Loss cleanly even if a sharp crash drops position value below $10', () => {
    const smallState: TradingAccountState = {
      cashUsd: 5000,
      holdings: [
        {
          tokenId: 'solana',
          symbol: 'SOL',
          name: 'Solana',
          quantity: 0.1, // worth $12 at $120 spot
          avgBuyPriceUsd: 120,
        },
      ],
      openOrders: [],
      transactions: [],
    };

    const sl = createConditionalOrder(smallState, {
      tokenId: 'solana',
      symbol: 'SOL',
      name: 'Solana',
      side: 'sell',
      type: 'stop_loss',
      triggerPriceUsd: 100,
      currentPriceUsd: 120,
      amountUsd: 12, // locks full 0.1 SOL
      strategyTag: 'Rebalance',
    });
    expect(sl.ok).toBe(true);

    // Flash crash to $60 -> 0.1 SOL is only $6 (< $10 retail min), Stop-Loss MUST STILL EXECUTE!
    const matched = matchOpenOrders(sl.nextState!, { solana: 60 }, 25800);
    expect(matched.filledOrders).toHaveLength(1);
    expect(matched.nextState.openOrders).toHaveLength(0);
    expect(matched.nextState.holdings).toHaveLength(0);
    expect(matched.nextState.transactions[0]?.grossUsd).toBeCloseTo(6, 2);
  });

  it('never allows a Market Sell to touch units locked in an open Stop-Loss order', () => {
    const sl = createConditionalOrder(makeBaseState(), {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      type: 'stop_loss',
      triggerPriceUsd: 55000,
      currentPriceUsd: 60000,
      amountUsd: 4800, // locks 0.08 BTC, leaving 0.02 BTC ($1200) unreserved
    });
    expect(sl.ok).toBe(true);

    // Market sell the exact unreserved $1200 -> 0.08 BTC must remain intact for the open SL
    const sellFree = executeFill(sl.nextState!, {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      orderType: 'market',
      amountUsd: 1200,
      executionPriceUsd: 60000,
      fxRateAtExecution: 25800,
    });
    expect(sellFree.ok).toBe(true);
    const remainingBtc = sellFree.nextState!.holdings.find((h) => h.tokenId === 'bitcoin')!;
    expect(remainingBtc.quantity).toBeCloseTo(0.08, 6);
  });

  it('sweeps sub-$1 residual dust cleanly when closing MAX during a slight upward price tick', () => {
    const state = makeBaseState(); // 0.1 BTC
    // User clicked MAX at $60,000 ($6,000.00), then spot ticked up to $60,004.90 (+$0.49 difference)
    const res = executeFill(state, {
      tokenId: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      side: 'sell',
      orderType: 'market',
      amountUsd: 6000,
      executionPriceUsd: 60004.9,
      fxRateAtExecution: 25800,
    });
    expect(res.ok).toBe(true);
    expect(res.nextState!.holdings).toHaveLength(0);
  });

  it('allows full liquidation of a sub-$10 dust holding without trapping the user', () => {
    const dustState: TradingAccountState = {
      cashUsd: 5000,
      holdings: [
        {
          tokenId: 'ethereum',
          symbol: 'ETH',
          name: 'Ethereum',
          quantity: 0.00025, // worth $0.50 at $2,000
          avgBuyPriceUsd: 2000,
        },
      ],
      openOrders: [],
      transactions: [],
    };
    const res = executeFill(dustState, {
      tokenId: 'ethereum',
      symbol: 'ETH',
      name: 'Ethereum',
      side: 'sell',
      orderType: 'market',
      amountUsd: 0.5,
      executionPriceUsd: 2000,
      fxRateAtExecution: 25800,
    });
    expect(res.ok).toBe(true);
    expect(res.nextState!.holdings).toHaveLength(0);
  });
});
