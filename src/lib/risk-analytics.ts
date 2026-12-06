import { USD_TO_VND_RATE, type PortfolioSummary } from '@/lib/finance';
import {
  STRATEGY_TAGS,
  type OpenOrder,
  type TradeStrategyTag,
  type TradeTransaction,
} from '@/lib/trading-engine';

export interface TagPerformanceMetric {
  tag: TradeStrategyTag;
  totalTrades: number;
  closedTrades: number;
  totalVolumeUsd: number;
  winRatePercent: number | null;
  totalRealizedPnlUsd: number;
  avgRealizedPnlUsd: number;
}

export interface FxAdjustedVndBreakdown {
  currentFxRate: number;
  weightedEntryFxRate: number;
  fxDriftPercent: number;
  assetPnlVnd: number;
  fxPnlVnd: number;
  totalVndPnl: number;
}

export interface QuantitativeRiskAudit {
  grade: 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D';
  score: number;
  headline: string;
  strengths: string[];
  risks: string[];
  actionPlan: string[];
}

export interface RiskAnalyticsReport {
  closedTradesCount: number;
  winningTrades: number;
  losingTrades: number;
  winRatePercent: number | null;
  totalRealizedPnlUsd: number;
  profitFactor: number | null;
  avgWinUsd: number;
  avgLossUsd: number;
  topAssetSymbol: string | null;
  topAssetWeightPercent: number;
  cashWeightPercent: number;
  hhiIndex: number;
  stopLossProtectedPercent: number;
  estimatedMaxDrawdownPercent: number;
  tagPerformance: TagPerformanceMetric[];
  fxBreakdown: FxAdjustedVndBreakdown;
  audit: QuantitativeRiskAudit;
}

export function computeRiskAnalytics(
  portfolio: PortfolioSummary,
  transactions: TradeTransaction[],
  openOrders: OpenOrder[],
  currentFxRate: number = USD_TO_VND_RATE
): RiskAnalyticsReport {
  // 1. Closed trade win rate & profit factor
  const closedSells = transactions.filter(
    (tx) => tx.side === 'sell' && typeof tx.realizedPnlUsd === 'number'
  );
  const winning = closedSells.filter((tx) => (tx.realizedPnlUsd ?? 0) > 0);
  const losing = closedSells.filter((tx) => (tx.realizedPnlUsd ?? 0) < 0);

  const grossWins = winning.reduce((s, tx) => s + (tx.realizedPnlUsd ?? 0), 0);
  const grossLossesAbs = Math.abs(
    losing.reduce((s, tx) => s + (tx.realizedPnlUsd ?? 0), 0)
  );
  const totalRealizedPnlUsd = Number((grossWins - grossLossesAbs).toFixed(2));

  const winRatePercent =
    closedSells.length > 0
      ? Number(((winning.length / closedSells.length) * 100).toFixed(1))
      : null;

  const profitFactor =
    closedSells.length > 0 && grossLossesAbs > 0
      ? Number((grossWins / grossLossesAbs).toFixed(2))
      : grossWins > 0
        ? 99
        : null;

  const avgWinUsd = winning.length > 0 ? grossWins / winning.length : 0;
  const avgLossUsd = losing.length > 0 ? grossLossesAbs / losing.length : 0;

  // 2. Concentration (HHI on invested holdings + cash weight)
  const topHolding = portfolio.valuations[0];
  const topAssetSymbol = topHolding?.symbol ?? null;
  const topAssetWeightPercent = Number(
    (topHolding?.allocationPercent ?? 0).toFixed(1)
  );
  const cashWeightPercent =
    portfolio.totalEquityUsd > 0
      ? Number(((portfolio.cashUsd / portfolio.totalEquityUsd) * 100).toFixed(1))
      : 100;

  let hhiIndex = 0;
  if (portfolio.holdingsValueUsd > 0) {
    for (const h of portfolio.valuations) {
      const share = (h.marketValueUsd / portfolio.holdingsValueUsd) * 100;
      hhiIndex += share * share;
    }
  }
  hhiIndex = Math.round(hhiIndex);

  // 3. Stop-Loss Protection Ratio across invested holdings
  let protectedValueUsd = 0;
  for (const h of portfolio.valuations) {
    const slQty = openOrders
      .filter(
        (o) =>
          o.status === 'open' &&
          o.type === 'stop_loss' &&
          o.tokenId === h.tokenId
      )
      .reduce((sum, o) => sum + o.quantity, 0);
    const coveredFraction = h.quantity > 0 ? Math.min(1, slQty / h.quantity) : 0;
    protectedValueUsd += h.marketValueUsd * coveredFraction;
  }
  const stopLossProtectedPercent =
    portfolio.holdingsValueUsd > 0
      ? Number(((protectedValueUsd / portfolio.holdingsValueUsd) * 100).toFixed(1))
      : 0;

  // 4. Estimated Max Drawdown from starter $10,000 + realized equity checkpoints + current equity
  const chronologicalSells = [...closedSells].reverse();
  let runningEquity = 10000;
  let peakEquity = runningEquity;
  let maxDd = 0;

  for (const sell of chronologicalSells) {
    runningEquity += sell.realizedPnlUsd ?? 0;
    if (runningEquity > peakEquity) peakEquity = runningEquity;
    const dd = peakEquity > 0 ? ((peakEquity - runningEquity) / peakEquity) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  if (portfolio.totalEquityUsd > peakEquity) {
    peakEquity = portfolio.totalEquityUsd;
  }
  const currentDd =
    peakEquity > 0
      ? ((peakEquity - portfolio.totalEquityUsd) / peakEquity) * 100
      : 0;
  const estimatedMaxDrawdownPercent = Number(Math.max(maxDd, currentDd).toFixed(2));

  // 5. Behavioral Strategy Tag Matrix
  const tagMap = new Map<TradeStrategyTag, TradeTransaction[]>();
  for (const tag of STRATEGY_TAGS) {
    tagMap.set(tag, []);
  }
  for (const tx of transactions) {
    const tag = tx.strategyTag ?? 'DCA';
    const bucket = tagMap.get(tag) ?? [];
    bucket.push(tx);
    tagMap.set(tag, bucket);
  }

  const tagPerformance: TagPerformanceMetric[] = STRATEGY_TAGS.map((tag) => {
    const txs = tagMap.get(tag) ?? [];
    const closed = txs.filter(
      (t) => t.side === 'sell' && typeof t.realizedPnlUsd === 'number'
    );
    const wins = closed.filter((t) => (t.realizedPnlUsd ?? 0) > 0).length;
    const totalRealized = closed.reduce(
      (s, t) => s + (t.realizedPnlUsd ?? 0),
      0
    );
    return {
      tag,
      totalTrades: txs.length,
      closedTrades: closed.length,
      totalVolumeUsd: Number(
        txs.reduce((s, t) => s + t.grossUsd, 0).toFixed(2)
      ),
      winRatePercent:
        closed.length > 0 ? Number(((wins / closed.length) * 100).toFixed(1)) : null,
      totalRealizedPnlUsd: Number(totalRealized.toFixed(2)),
      avgRealizedPnlUsd:
        closed.length > 0 ? Number((totalRealized / closed.length).toFixed(2)) : 0,
    };
  })
    .filter((m) => m.totalTrades > 0)
    .toSorted((a, b) => b.totalTrades - a.totalTrades);

  // 6. FX-Adjusted VND PnL Decomposition
  const buys = transactions.filter((tx) => tx.side === 'buy');
  const totalBuyGross = buys.reduce((s, tx) => s + tx.grossUsd, 0);
  const weightedEntryFxRate =
    totalBuyGross > 0
      ? Math.round(
          buys.reduce(
            (s, tx) => s + tx.grossUsd * (tx.fxRateAtExecution || USD_TO_VND_RATE),
            0
          ) / totalBuyGross
        )
      : USD_TO_VND_RATE;

  const fxDriftPercent =
    weightedEntryFxRate > 0
      ? Number(
          (((currentFxRate - weightedEntryFxRate) / weightedEntryFxRate) * 100).toFixed(2)
        )
      : 0;

  // True VND PnL = (Current USD Holdings * currentFx) - (Cost Basis USD * entryFx)
  // Decomposed into: Asset PnL at currentFx + FX Drift on Cost Basis
  const assetPnlVnd = Math.round(portfolio.unrealizedPnlUsd * currentFxRate);
  const fxPnlVnd = Math.round(
    portfolio.totalCostBasisUsd * (currentFxRate - weightedEntryFxRate)
  );
  const totalVndPnl = assetPnlVnd + fxPnlVnd;

  // 7. Quantitative Risk Grade & Actionable Coaching
  let score = 78;
  const strengths: string[] = [];
  const risks: string[] = [];
  const actionPlan: string[] = [];

  if (cashWeightPercent >= 15 && cashWeightPercent <= 55) {
    score += 8;
    strengths.push(
      `Healthy dry-powder buffer (${cashWeightPercent}% paper cash) ready for volatile pullbacks.`
    );
  } else if (cashWeightPercent < 10) {
    score -= 10;
    risks.push(
      `Low cash reserve (${cashWeightPercent}%): over-deployed with minimal liquidity for dips.`
    );
    actionPlan.push(
      'Keep at least 15–25% cash reserve or set Limit Buy orders at key support levels.'
    );
  }

  if (topAssetWeightPercent > 45 && topAssetSymbol) {
    score -= 12;
    risks.push(
      `High single-asset concentration: ${topAssetSymbol} represents ${topAssetWeightPercent}% of total equity.`
    );
    actionPlan.push(
      `Cap single-asset exposure below 35–40% or rebalance partial ${topAssetSymbol} gains into diversified Layer 1 / stable reserves.`
    );
  } else if (portfolio.valuations.length >= 3) {
    score += 7;
    strengths.push(
      `Balanced diversification across ${portfolio.valuations.length} open assets (top weight ${topAssetWeightPercent}%).`
    );
  }

  if (stopLossProtectedPercent >= 40) {
    score += 10;
    strengths.push(
      `Disciplined downside protection: ${stopLossProtectedPercent}% of invested holdings have active Stop-Loss orders.`
    );
  } else if (portfolio.holdingsValueUsd > 0) {
    score -= 8;
    risks.push(
      `Only ${stopLossProtectedPercent}% of open holdings are protected by automated Stop-Loss orders.`
    );
    actionPlan.push(
      'Attach Stop-Loss sell orders (e.g., 6–10% below spot) on high-beta positions to cap tail drawdowns.'
    );
  }

  const fomoMetric = tagPerformance.find((t) => t.tag === 'FOMO');
  if (fomoMetric && fomoMetric.totalTrades >= 1) {
    score -= 8;
    risks.push(
      `Detected ${fomoMetric.totalTrades} FOMO-tagged ${fomoMetric.totalTrades === 1 ? 'trade' : 'trades'}—chasing momentum historically erodes risk-adjusted returns.`
    );
    actionPlan.push(
      'Replace impulse Market buys with planned Limit Buy orders or scheduled weekly DCA entries.'
    );
  } else {
    strengths.push('Zero FOMO-tagged executions logged in your recent trade journal.');
  }

  if (winRatePercent !== null) {
    if (winRatePercent >= 55) {
      score += 6;
      strengths.unshift(
        `Positive closed-trade discipline with ${winRatePercent}% Win Rate across ${closedSells.length} ${closedSells.length === 1 ? 'exit' : 'exits'}.`
      );
    } else if (closedSells.length >= 2) {
      score -= 6;
      risks.push(
        `Closed-trade Win Rate is ${winRatePercent}% (${winning.length}W / ${losing.length}L).`
      );
      actionPlan.push(
        'Review losing exits in your Trade Journal and enforce a minimum 2:1 Reward-to-Risk ratio before entering.'
      );
    }
  } else {
    actionPlan.push(
      'Close a few simulated positions with Limit Take-Profit or Stop-Loss orders to build a verified Win Rate & Profit Factor record.'
    );
  }

  const clampedScore = Math.max(25, Math.min(98, Math.round(score)));
  const grade: QuantitativeRiskAudit['grade'] =
    clampedScore >= 90
      ? 'A'
      : clampedScore >= 82
        ? 'B+'
        : clampedScore >= 74
          ? 'B'
          : clampedScore >= 65
            ? 'C+'
            : clampedScore >= 55
              ? 'C'
              : 'D';

  const headline =
    clampedScore >= 82
      ? 'Disciplined portfolio structure with balanced risk exposure.'
      : clampedScore >= 68
        ? 'Solid foundation—tighten downside protection and position sizing to level up.'
        : 'Elevated portfolio risk detected—prioritize stop-losses and concentration limits.';

  return {
    closedTradesCount: closedSells.length,
    winningTrades: winning.length,
    losingTrades: losing.length,
    winRatePercent,
    totalRealizedPnlUsd,
    profitFactor,
    avgWinUsd: Number(avgWinUsd.toFixed(2)),
    avgLossUsd: Number(avgLossUsd.toFixed(2)),
    topAssetSymbol,
    topAssetWeightPercent,
    cashWeightPercent,
    hhiIndex,
    stopLossProtectedPercent,
    estimatedMaxDrawdownPercent,
    tagPerformance,
    fxBreakdown: {
      currentFxRate,
      weightedEntryFxRate,
      fxDriftPercent,
      assetPnlVnd,
      fxPnlVnd,
      totalVndPnl,
    },
    audit: {
      grade,
      score: clampedScore,
      headline,
      strengths:
        strengths.length > 0
          ? strengths.slice(0, 3)
          : [
              'Paper-trading sandbox active—test entries and exits without risking real capital.',
            ],
      risks:
        risks.length > 0
          ? risks.slice(0, 3)
          : ['No critical risk flags detected at current exposure levels.'],
      actionPlan:
        actionPlan.length > 0
          ? actionPlan.slice(0, 3)
          : [
              'Maintain periodic allocation rebalancing and trail Stop-Loss triggers as winning positions appreciate.',
            ],
    },
  };
}
