import { describe, expect, it } from 'vitest';
import { calculatePortfolioMetrics } from '@/lib/finance';
import { computeRiskAnalytics } from '@/lib/risk-analytics';
import type { OpenOrder, TradeTransaction } from '@/lib/trading-engine';

describe('Klero Behavioral Risk Analytics & FX-Adjusted VND Engine', () => {
  it('computes Win Rate, Profit Factor, Tag Performance, and FX-Adjusted VND PnL accurately', () => {
    const portfolio = calculatePortfolioMetrics(
      [
        {
          tokenId: 'bitcoin',
          symbol: 'BTC',
          name: 'Bitcoin',
          quantity: 0.05,
          avgBuyPriceUsd: 60000, // cost basis $3000
        },
        {
          tokenId: 'ethereum',
          symbol: 'ETH',
          name: 'Ethereum',
          quantity: 1,
          avgBuyPriceUsd: 2000, // cost basis $2000
        },
      ],
      3000,
      { bitcoin: 66000, ethereum: 2200 } // market value: 3300 + 2200 = 5500, unrealized PnL = +$500
    );

    const transactions: TradeTransaction[] = [
      {
        id: 't1',
        timestamp: '2026-05-01T10:00:00.000Z',
        side: 'buy',
        orderType: 'market',
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        quantity: 0.05,
        priceUsd: 60000,
        grossUsd: 3000,
        feeUsd: 3,
        strategyTag: 'DCA',
        fxRateAtExecution: 25000,
      },
      {
        id: 't2',
        timestamp: '2026-05-02T10:00:00.000Z',
        side: 'buy',
        orderType: 'limit',
        tokenId: 'ethereum',
        symbol: 'ETH',
        name: 'Ethereum',
        quantity: 1,
        priceUsd: 2000,
        grossUsd: 2000,
        feeUsd: 2,
        strategyTag: 'Dip Buy',
        fxRateAtExecution: 25000,
      },
      {
        id: 't3',
        timestamp: '2026-05-05T10:00:00.000Z',
        side: 'sell',
        orderType: 'limit',
        tokenId: 'solana',
        symbol: 'SOL',
        name: 'Solana',
        quantity: 5,
        priceUsd: 200,
        grossUsd: 1000,
        feeUsd: 1,
        realizedPnlUsd: 240,
        strategyTag: 'DCA',
        fxRateAtExecution: 25500,
      },
      {
        id: 't4',
        timestamp: '2026-05-06T10:00:00.000Z',
        side: 'sell',
        orderType: 'market',
        tokenId: 'sui',
        symbol: 'SUI',
        name: 'Sui',
        quantity: 200,
        priceUsd: 3,
        grossUsd: 600,
        feeUsd: 0.6,
        realizedPnlUsd: -80,
        strategyTag: 'FOMO',
        fxRateAtExecution: 25500,
      },
    ];

    const openOrders: OpenOrder[] = [
      {
        id: 'sl1',
        createdAt: '2026-05-07T10:00:00.000Z',
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        side: 'sell',
        type: 'stop_loss',
        triggerPriceUsd: 58000,
        amountUsd: 2900,
        quantity: 0.05,
        strategyTag: 'Rebalance',
        status: 'open',
      },
    ];

    // Current FX rose from 25,000 to 26,000 (+4%)
    const report = computeRiskAnalytics(portfolio, transactions, openOrders, 26000);

    expect(report.closedTradesCount).toBe(2);
    expect(report.winRatePercent).toBe(50);
    expect(report.profitFactor).toBe(3); // 240 / 80
    expect(report.totalRealizedPnlUsd).toBe(160);

    // BTC ($3300 out of $5500 invested) is 100% SL covered => 60% SL coverage
    expect(report.stopLossProtectedPercent).toBeCloseTo(60, 1);

    // FX-Adjusted VND PnL:
    // Asset PnL: +$500 * 26,000 = +13,000,000 VND
    // FX PnL: $5000 cost basis * (26,000 - 25,000) = +5,000,000 VND
    expect(report.fxBreakdown.assetPnlVnd).toBe(13_000_000);
    expect(report.fxBreakdown.fxPnlVnd).toBe(5_000_000);
    expect(report.fxBreakdown.totalVndPnl).toBe(18_000_000);
    expect(report.fxBreakdown.fxDriftPercent).toBe(4);

    // Behavioral tags detected FOMO
    const fomo = report.tagPerformance.find((t) => t.tag === 'FOMO')!;
    expect(fomo.totalTrades).toBe(1);
    expect(fomo.totalRealizedPnlUsd).toBe(-80);
    expect(report.audit.risks.some((r) => r.includes('FOMO'))).toBe(true);
  });

  it('flags high single-asset concentration and low cash reserves cleanly', () => {
    const concentrated = calculatePortfolioMetrics(
      [
        {
          tokenId: 'solana',
          symbol: 'SOL',
          name: 'Solana',
          quantity: 50,
          avgBuyPriceUsd: 190,
        },
      ],
      500,
      { solana: 190 }
    );

    const report = computeRiskAnalytics(concentrated, [], [], 25450);
    expect(report.topAssetWeightPercent).toBeGreaterThan(90);
    expect(report.hhiIndex).toBe(10000);
    expect(report.audit.risks.some((r) => r.includes('concentration'))).toBe(true);
    expect(report.audit.score).toBeLessThan(65);
  });

  it('awards high discipline score to a diversified, SL-protected portfolio with healthy cash buffer', () => {
    const diversified = calculatePortfolioMetrics(
      [
        { tokenId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', quantity: 0.04, avgBuyPriceUsd: 60000 },
        { tokenId: 'ethereum', symbol: 'ETH', name: 'Ethereum', quantity: 0.9, avgBuyPriceUsd: 2400 },
        { tokenId: 'solana', symbol: 'SOL', name: 'Solana', quantity: 10, avgBuyPriceUsd: 160 },
      ],
      3800,
      { bitcoin: 65000, ethereum: 2600, solana: 175 }
    );

    const stopOrders: OpenOrder[] = [
      {
        id: 'sl-btc',
        createdAt: '2026-05-07T00:00:00.000Z',
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        side: 'sell',
        type: 'stop_loss',
        triggerPriceUsd: 57000,
        amountUsd: 2280,
        quantity: 0.04,
        strategyTag: 'Rebalance',
        status: 'open',
      },
      {
        id: 'sl-eth',
        createdAt: '2026-05-07T00:00:00.000Z',
        tokenId: 'ethereum',
        symbol: 'ETH',
        name: 'Ethereum',
        side: 'sell',
        type: 'stop_loss',
        triggerPriceUsd: 2200,
        amountUsd: 1980,
        quantity: 0.9,
        strategyTag: 'Rebalance',
        status: 'open',
      },
    ];

    const report = computeRiskAnalytics(diversified, [], stopOrders, 25800);
    expect(report.hhiIndex).toBeLessThan(4000);
    expect(report.stopLossProtectedPercent).toBeGreaterThan(60);
    expect(report.audit.score).toBeGreaterThanOrEqual(80);
    expect(['A', 'B']).toContain(report.audit.grade);
  });

  it('captures negative VND FX drag when USD/VND weakens below entry FX rate', () => {
    const portfolio = calculatePortfolioMetrics(
      [{ tokenId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', quantity: 0.1, avgBuyPriceUsd: 50000 }],
      5000,
      { bitcoin: 50000 } // flat in USD
    );
    const buys: TradeTransaction[] = [
      {
        id: 'b1',
        timestamp: '2026-05-01T00:00:00.000Z',
        side: 'buy',
        orderType: 'market',
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        quantity: 0.1,
        priceUsd: 50000,
        grossUsd: 5000,
        feeUsd: 5,
        strategyTag: 'DCA',
        fxRateAtExecution: 26000,
      },
    ];

    // FX drops from 26,000 -> 25,000 (-1,000 VND/USD on $5,000 cost basis = -5,000,000 VND)
    const report = computeRiskAnalytics(portfolio, buys, [], 25000);
    expect(report.fxBreakdown.assetPnlVnd).toBe(0);
    expect(report.fxBreakdown.fxPnlVnd).toBe(-5_000_000);
    expect(report.fxBreakdown.totalVndPnl).toBe(-5_000_000);
    expect(report.fxBreakdown.fxDriftPercent).toBeLessThan(0);
  });

  it('handles 100%-cash empty holdings cleanly with zero NaN and non-empty Risk Coach columns', () => {
    const emptyHoldings = calculatePortfolioMetrics([], 10000, {});
    const report = computeRiskAnalytics(emptyHoldings, [], [], 25800);

    expect(report.topAssetSymbol).toBeNull();
    expect(report.hhiIndex).toBe(0);
    expect(report.cashWeightPercent).toBe(100);
    expect(report.stopLossProtectedPercent).toBe(0);
    expect(Number.isNaN(report.estimatedMaxDrawdownPercent)).toBe(false);
    expect(report.audit.strengths.length).toBeGreaterThanOrEqual(1);
    expect(report.audit.risks.length).toBeGreaterThanOrEqual(1);
    expect(report.audit.actionPlan.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps Risk Coach actionPlan non-empty and uses singular grammar for 1 winning exit on an A-grade portfolio', () => {
    const portfolio = calculatePortfolioMetrics(
      [
        { tokenId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', quantity: 0.04, avgBuyPriceUsd: 60000 },
        { tokenId: 'ethereum', symbol: 'ETH', name: 'Ethereum', quantity: 0.9, avgBuyPriceUsd: 2400 },
        { tokenId: 'solana', symbol: 'SOL', name: 'Solana', quantity: 10, avgBuyPriceUsd: 160 },
      ],
      3800,
      { bitcoin: 65000, ethereum: 2600, solana: 175 }
    );
    const stopOrders: OpenOrder[] = [
      {
        id: 'sl-btc',
        createdAt: '2026-05-07T00:00:00.000Z',
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        side: 'sell',
        type: 'stop_loss',
        triggerPriceUsd: 57000,
        amountUsd: 2280,
        quantity: 0.04,
        strategyTag: 'Rebalance',
        status: 'open',
      },
      {
        id: 'sl-eth',
        createdAt: '2026-05-07T00:00:00.000Z',
        tokenId: 'ethereum',
        symbol: 'ETH',
        name: 'Ethereum',
        side: 'sell',
        type: 'stop_loss',
        triggerPriceUsd: 2200,
        amountUsd: 1980,
        quantity: 0.9,
        strategyTag: 'Rebalance',
        status: 'open',
      },
    ];
    const singleWin: TradeTransaction[] = [
      {
        id: 's1',
        timestamp: '2026-05-08T00:00:00.000Z',
        side: 'sell',
        orderType: 'limit',
        tokenId: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        quantity: 0.01,
        priceUsd: 66000,
        grossUsd: 660,
        feeUsd: 0.66,
        realizedPnlUsd: 59.34,
        strategyTag: 'Rebalance',
        fxRateAtExecution: 25800,
      },
    ];

    const report = computeRiskAnalytics(portfolio, singleWin, stopOrders, 25800);
    expect(report.audit.grade).toBe('A');
    expect(report.audit.actionPlan.length).toBeGreaterThanOrEqual(1);
    expect(report.audit.strengths.some((s) => s.includes('1 exit.'))).toBe(true);
  });
});
