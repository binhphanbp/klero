'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  ImageDown,
  RotateCcw,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import { calculateTradeSummary, generatePortfolioCsv } from '@/lib/finance';
import {
  STRATEGY_TAGS,
  type OrderType,
  type TradeStrategyTag,
} from '@/lib/trading-engine';
import { useMarketPortfolio } from '@/components/providers/market-portfolio-provider';
import { TokenAvatar } from '@/components/tokens/tokens-table';
import { AssetPicker } from '@/components/portfolio/asset-picker';
import { RiskCoachPanel } from '@/components/portfolio/risk-coach-panel';
import { cn } from '@/lib/utils';

const CASH_COLOR = '#33417a';

type WorkspaceTab = 'overview' | 'orders' | 'journal';

export function PortfolioDashboard() {
  const {
    tokens,
    wsConnected,
    currency,
    usdToVndRate,
    formatPrice,
    portfolio,
    riskAnalytics,
    openOrders,
    reservedCashUsd,
    getReservedAssetQty,
    transactions,
    watchlist,
    alerts,
    removePriceAlert,
    executeTrade,
    cancelOrder,
    resetDemoPortfolio,
    getTokenById,
  } = useMarketPortfolio();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [selectedTokenId, setSelectedTokenId] = useState<string>('bitcoin');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [amountInput, setAmountInput] = useState<string>('500');
  const [triggerPriceInput, setTriggerPriceInput] = useState<string>('');
  const [strategyTag, setStrategyTag] = useState<TradeStrategyTag>('DCA');
  const [noteInput, setNoteInput] = useState<string>('');
  const [journalFilter, setJournalFilter] = useState<'All' | TradeStrategyTag>(
    'All'
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [headerFeedback, setHeaderFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const quickOrderRef = useRef<HTMLDivElement>(null);

  const selectedToken = getTokenById(selectedTokenId) ?? tokens[0];
  const selectedHolding = portfolio.valuations.find(
    (h) => h.tokenId === selectedToken.id
  );
  const reservedSelectedQty = getReservedAssetQty(selectedToken.id);
  const unreservedCashUsd = Math.max(0, portfolio.cashUsd - reservedCashUsd);
  const unreservedSelectedQty = Math.max(
    0,
    (selectedHolding?.quantity ?? 0) - reservedSelectedQty
  );

  const defaultTriggerFor = (
    tokPrice: number,
    nextSide: 'buy' | 'sell',
    nextType: OrderType
  ) => {
    const mult =
      nextType === 'stop_loss'
        ? 0.94
        : nextSide === 'buy'
          ? 0.97
          : 1.05;
    return (tokPrice * mult).toFixed(tokPrice < 1 ? 4 : 2);
  };

  const handleSelectOrderType = (nextType: OrderType) => {
    const nextSide =
      nextType === 'stop_loss' || nextType === 'take_profit' ? 'sell' : side;
    setOrderType(nextType);
    setSide(nextSide);
    if (nextType !== 'market') {
      setTriggerPriceInput(
        defaultTriggerFor(selectedToken.price, nextSide, nextType)
      );
    }
    setFeedback(null);
  };

  const handleSelectSide = (nextSide: 'buy' | 'sell') => {
    setSide(nextSide);
    if (nextSide === 'buy' && (orderType === 'stop_loss' || orderType === 'take_profit')) {
      setOrderType('limit');
      setTriggerPriceInput(defaultTriggerFor(selectedToken.price, 'buy', 'limit'));
    } else if (orderType !== 'market') {
      setTriggerPriceInput(
        defaultTriggerFor(selectedToken.price, nextSide, orderType)
      );
    }
    setFeedback(null);
  };

  const allocationData = useMemo(() => {
    const slices = portfolio.valuations.map((val) => {
      const token = getTokenById(val.tokenId);
      const color = token?.accentColor ?? '#0328ee';
      return {
        name: val.symbol,
        fullName: val.name,
        valueUsd: Number(val.marketValueUsd.toFixed(2)),
        percent: val.allocationPercent,
        color,
        fill: color,
      };
    });

    if (portfolio.cashUsd > 0.01) {
      slices.push({
        name: 'USDT',
        fullName: 'Paper Cash (USD)',
        valueUsd: Number(portfolio.cashUsd.toFixed(2)),
        percent:
          portfolio.totalEquityUsd > 0
            ? (portfolio.cashUsd / portfolio.totalEquityUsd) * 100
            : 100,
        color: CASH_COLOR,
        fill: CASH_COLOR,
      });
    }

    return slices;
  }, [portfolio, getTokenById]);

  const watchlistedTokens = useMemo(
    () =>
      watchlist
        .map((id) => getTokenById(id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [watchlist, getTokenById]
  );

  const filteredJournal = useMemo(() => {
    if (journalFilter === 'All') return transactions;
    return transactions.filter((tx) => tx.strategyTag === journalFilter);
  }, [transactions, journalFilter]);

  const amountUsd = Math.max(0, Number(amountInput) || 0);
  const effectivePriceUsd =
    orderType === 'market'
      ? selectedToken.price
      : Math.max(0.0001, Number(triggerPriceInput) || selectedToken.price);

  const tradeSummary = useMemo(() => {
    if (side === 'sell' && orderType !== 'market') {
      const lockedQty =
        selectedToken.price > 0 ? amountUsd / selectedToken.price : 0;
      const triggerGross = lockedQty * effectivePriceUsd;
      const feeUsd = Number((triggerGross * 0.001).toFixed(2));
      return {
        grossUsd: Number(triggerGross.toFixed(2)),
        feeUsd,
        netUsd: Math.max(0, Number((triggerGross - feeUsd).toFixed(2))),
        quantity: lockedQty,
      };
    }
    return calculateTradeSummary({
      side,
      amountUsd,
      tokenPriceUsd: effectivePriceUsd,
    });
  }, [side, orderType, amountUsd, selectedToken.price, effectivePriceUsd]);

  const maxOrderUsd =
    side === 'buy'
      ? unreservedCashUsd
      : unreservedSelectedQty * selectedToken.price;

  const handleOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const result = executeTrade({
      tokenId: selectedToken.id,
      side,
      amountUsd,
      orderType,
      triggerPriceUsd:
        orderType === 'market' ? undefined : Number(triggerPriceInput) || 0,
      strategyTag,
      note: noteInput,
    });
    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error ?? 'Order failed.' });
      return;
    }

    setNoteInput('');
    if (result.openOrder) {
      setFeedback({
        type: 'success',
        message: `${result.openOrder.type.replace('_', ' ').toUpperCase()} ${result.openOrder.side.toUpperCase()} ${selectedToken.symbol} queued at ${formatPrice(
          result.openOrder.triggerPriceUsd
        )} (${strategyTag}).`,
      });
      return;
    }

    setFeedback({
      type: 'success',
      message: `${side === 'buy' ? 'Purchased' : 'Sold'} ${result.transaction!.quantity.toFixed(
        selectedToken.price > 100 ? 5 : 3
      )} ${selectedToken.symbol} at ${formatPrice(selectedToken.price)} (${strategyTag}).`,
    });
  };

  const handleExportCsv = () => {
    const csv = generatePortfolioCsv(portfolio, transactions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `klero-portfolio-${dateStamp}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setHeaderFeedback({
      type: 'success',
      message: `Exported portfolio holdings & ${transactions.length} ledger rows to CSV.`,
    });
  };

  const handleDownloadCard = async () => {
    const params = new URLSearchParams({
      equity: portfolio.totalEquityUsd.toFixed(2),
      pnl: portfolio.unrealizedPnlUsd.toFixed(2),
      pnlPct: portfolio.unrealizedPnlPercent.toFixed(2),
      winRate:
        riskAnalytics.winRatePercent !== null
          ? `${riskAnalytics.winRatePercent}%`
          : 'N/A',
      topAsset: riskAnalytics.topAssetSymbol ?? 'USD',
      grade: riskAnalytics.audit.grade,
      currency,
      fx: String(usdToVndRate),
    });

    try {
      const res = await fetch(`/api/portfolio/card?${params.toString()}`);
      if (!res.ok) {
        setHeaderFeedback({
          type: 'error',
          message: 'Could not generate performance card right now.',
        });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `klero-performance-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setHeaderFeedback({
        type: 'success',
        message: 'Downloaded verified Klero Performance Card (PNG).',
      });
    } catch {
      setHeaderFeedback({
        type: 'error',
        message: 'Could not generate performance card right now.',
      });
    }
  };

  const pnlPositive = portfolio.unrealizedPnlUsd >= 0;

  return (
    <div className="pt-[108px] pb-20 md:pt-[144px] md:pb-32">
      <div className="ff-container">
        {/* Page Header */}
        <div className="flex flex-col items-start justify-between gap-5 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <h1 className="ff-h1 text-white">Portfolio</h1>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-muted sm:text-[16px]">
              Practice Market, Limit, and Stop-Loss execution on a $10,000
              sandbox, track behavioral risk metrics, and inspect FX-adjusted
              VND performance.
            </p>
          </div>

          <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2.5 lg:w-auto lg:justify-end">
            <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-xs font-bold uppercase tracking-[0.1em] text-ink-subtle">
              <span
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  wsConnected ? 'bg-emerald-400' : 'bg-blue-400'
                )}
              />
              {wsConnected ? 'Live stream' : 'Synced feed'}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadCard}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-surface px-3.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:border-brand hover:bg-brand sm:h-11 sm:px-4 cursor-pointer"
              >
                <ImageDown className="h-3.5 w-3.5 shrink-0" />
                Share Card
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-surface px-3.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:border-brand hover:bg-brand sm:h-11 sm:px-4 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Export CSV
              </button>

              <button
                type="button"
                onClick={() => {
                  resetDemoPortfolio();
                  setHeaderFeedback({
                    type: 'success',
                    message:
                      'Demo portfolio reset to starter $10,000 allocation.',
                  });
                }}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-surface px-3.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:border-brand hover:bg-brand sm:h-11 sm:px-4 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                Reset $10K
              </button>
            </div>
          </div>
        </div>

        {/* Global Action Status Banner (visible across all tabs) */}
        {headerFeedback ? (
          <div
            role="status"
            className={cn(
              'mt-5 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm',
              headerFeedback.type === 'success'
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-100'
                : 'border-rose-400/35 bg-rose-500/15 text-rose-100'
            )}
          >
            <div className="flex items-center gap-2.5">
              {headerFeedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
              )}
              <span>{headerFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setHeaderFeedback(null)}
              aria-label="Dismiss status message"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {/* 4 Summary KPI Cards */}
        <div className="mt-8 grid grid-cols-2 gap-3 sm:mt-10 sm:gap-5 lg:grid-cols-4">
          <div className="ff-card p-4 sm:p-6">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
              Total Equity
            </span>
            <p className="tabular-nums mt-2 truncate text-xl font-bold tracking-tight text-white sm:mt-2.5 sm:text-2xl xl:text-3xl">
              {formatPrice(portfolio.totalEquityUsd, {
                compact: currency === 'VND',
              })}
            </p>
            <p className="mt-1 text-[11px] text-ink-subtle sm:mt-1.5 sm:text-xs">
              Risk Grade{' '}
              <strong className="text-emerald-300">
                {riskAnalytics.audit.grade}
              </strong>{' '}
              ({riskAnalytics.audit.score}/100)
            </p>
          </div>

          <div className="ff-card p-4 sm:p-6">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
              Unrealized PnL
            </span>
            <div className="mt-2 flex items-baseline gap-2 sm:mt-2.5">
              <p
                className={cn(
                  'tabular-nums truncate text-xl font-bold tracking-tight sm:text-2xl xl:text-3xl',
                  pnlPositive ? 'text-emerald-400' : 'text-rose-400'
                )}
              >
                {pnlPositive ? '+' : ''}
                {formatPrice(portfolio.unrealizedPnlUsd, {
                  compact: currency === 'VND',
                })}
              </p>
            </div>
            <p
              className={cn(
                'tabular-nums mt-1 inline-flex items-center gap-1 text-[11px] font-bold sm:mt-1.5 sm:text-xs',
                pnlPositive ? 'text-emerald-300' : 'text-rose-300'
              )}
            >
              {pnlPositive ? (
                <TrendingUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {pnlPositive ? '+' : ''}
                {portfolio.unrealizedPnlPercent.toFixed(2)}%
                <span className="hidden sm:inline"> vs cost basis</span>
              </span>
            </p>
          </div>

          <div className="ff-card p-4 sm:p-6">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
              Available Cash
            </span>
            <p className="tabular-nums mt-2 truncate text-xl font-bold tracking-tight text-white sm:mt-2.5 sm:text-2xl xl:text-3xl">
              {formatPrice(unreservedCashUsd, {
                compact: currency === 'VND',
              })}
            </p>
            <p className="tabular-nums mt-1 truncate text-[11px] text-ink-subtle sm:mt-1.5 sm:text-xs">
              {reservedCashUsd > 0
                ? `${formatPrice(reservedCashUsd, { compact: true })} reserved`
                : 'Ready buying power'}
            </p>
          </div>

          <div className="ff-card p-4 sm:p-6">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
              Invested Assets
            </span>
            <p className="tabular-nums mt-2 truncate text-xl font-bold tracking-tight text-white sm:mt-2.5 sm:text-2xl xl:text-3xl">
              {formatPrice(portfolio.holdingsValueUsd, {
                compact: currency === 'VND',
              })}
            </p>
            <p className="tabular-nums mt-1 text-[11px] text-ink-subtle sm:mt-1.5 sm:text-xs">
              {portfolio.valuations.length} open •{' '}
              {riskAnalytics.stopLossProtectedPercent}% SL protected
            </p>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Portfolio workspace sections"
          className="mt-8 inline-flex w-full overflow-x-auto rounded-full border border-white/10 bg-surface p-1.5 no-scrollbar sm:w-auto"
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              {
                id: 'orders',
                label: `Open Orders${openOrders.length > 0 ? ` (${openOrders.length})` : ''}`,
              },
              { id: 'journal', label: 'Journal & Risk' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex-1 whitespace-nowrap rounded-full px-2.5 py-2 text-[11px] font-bold uppercase tracking-[0.06em] transition-colors sm:flex-none sm:px-5 sm:py-2.5 sm:text-xs sm:tracking-wider cursor-pointer',
                activeTab === tab.id
                  ? 'bg-brand text-white'
                  : 'text-ink-muted hover:text-white'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' ? (
          <>
            <div className="mt-7 grid grid-cols-1 gap-8 lg:grid-cols-12">
              {/* Left 7 Cols: Allocation Donut + Holdings */}
              <div className="space-y-8 lg:col-span-7">
                <div className="ff-card p-6 md:p-8">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold text-white">
                      Asset Allocation
                    </h2>
                    <span className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                      Live Weighting
                    </span>
                  </div>

                  <div className="mt-6 grid grid-cols-1 items-center gap-6 sm:grid-cols-12">
                    <div className="h-[210px] w-full min-w-0 sm:col-span-5">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={allocationData}
                            dataKey="valueUsd"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={58}
                            outerRadius={88}
                            paddingAngle={3}
                            stroke="none"
                            isAnimationActive={false}
                          >
                            {allocationData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const item = payload[0].payload as {
                                fullName: string;
                                valueUsd: number;
                                percent: number;
                              };
                              return (
                                <div className="rounded-2xl border border-white/15 bg-canvas px-4 py-2.5 text-xs shadow-xl">
                                  <p className="font-bold text-white">
                                    {item.fullName}
                                  </p>
                                  <p className="tabular-nums mt-0.5 text-blue-300">
                                    {formatPrice(item.valueUsd)} (
                                    {item.percent.toFixed(1)}%)
                                  </p>
                                </div>
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="space-y-3 sm:col-span-7">
                      {allocationData.map((slice) => (
                        <div
                          key={slice.name}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full"
                              style={{ backgroundColor: slice.color }}
                            />
                            <span className="font-bold text-white">
                              {slice.name}
                            </span>
                            <span className="hidden text-xs text-ink-subtle sm:inline">
                              {slice.fullName}
                            </span>
                          </div>
                          <div className="tabular-nums shrink-0 text-right">
                            <span className="font-bold text-white">
                              {slice.percent.toFixed(1)}%
                            </span>
                            <span className="ml-2 text-xs text-ink-subtle">
                              ({formatPrice(slice.valueUsd, { compact: true })})
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Open Positions Table */}
                <div className="ff-card p-6 md:p-8">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-xl font-bold text-white">
                      Your Holdings
                    </h2>
                    <Link
                      href="/tokens"
                      className="shrink-0 whitespace-nowrap text-xs font-bold uppercase tracking-widest text-blue-300 hover:text-white"
                    >
                      Browse Markets →
                    </Link>
                  </div>

                  {portfolio.valuations.length === 0 ? (
                    <div className="mt-6 rounded-3xl bg-canvas/60 p-8 text-center text-sm text-ink-muted">
                      You currently hold 100% paper cash. Place a Market or
                      Limit Buy order in the Quick Order ticket!
                    </div>
                  ) : (
                    <div className="mt-6 divide-y divide-white/10">
                      {portfolio.valuations.map((pos) => {
                        const token = getTokenById(pos.tokenId);
                        const up = pos.unrealizedPnlUsd >= 0;
                        const lockedQty = getReservedAssetQty(pos.tokenId);

                        return (
                          <div
                            key={pos.tokenId}
                            className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center"
                          >
                            <Link
                              href={`/tokens/${pos.tokenId}`}
                              className="group flex items-center gap-3.5"
                            >
                              {token ? <TokenAvatar token={token} /> : null}
                              <div>
                                <p className="text-base font-bold text-white group-hover:text-blue-300">
                                  {pos.name}{' '}
                                  <span className="text-xs font-normal text-ink-subtle">
                                    {pos.symbol}
                                  </span>
                                </p>
                                <p className="tabular-nums mt-0.5 text-xs text-ink-subtle">
                                  {pos.quantity.toFixed(
                                    pos.currentPriceUsd > 100 ? 5 : 3
                                  )}{' '}
                                  {pos.symbol} • Avg{' '}
                                  {formatPrice(pos.avgBuyPriceUsd)}
                                  {lockedQty > 0
                                    ? ` • ${lockedQty.toFixed(pos.currentPriceUsd > 100 ? 4 : 2)} locked`
                                    : ''}
                                </p>
                              </div>
                            </Link>

                            <div className="flex items-center justify-between gap-4 sm:justify-end">
                              <div className="tabular-nums text-left sm:text-right">
                                <p className="text-base font-bold text-white">
                                  {formatPrice(pos.marketValueUsd)}
                                </p>
                                <p
                                  className={cn(
                                    'mt-0.5 text-xs font-bold',
                                    up ? 'text-emerald-400' : 'text-rose-400'
                                  )}
                                >
                                  {up ? '+' : ''}
                                  {formatPrice(pos.unrealizedPnlUsd)} (
                                  {up ? '+' : ''}
                                  {pos.unrealizedPnlPercent.toFixed(2)}%)
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTokenId(pos.tokenId);
                                  if (orderType !== 'market' && token) {
                                    setTriggerPriceInput(
                                      defaultTriggerFor(
                                        token.price,
                                        side,
                                        orderType
                                      )
                                    );
                                  }
                                  setFeedback(null);
                                  if (window.innerWidth < 1024) {
                                    quickOrderRef.current?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'center',
                                    });
                                  }
                                }}
                                className="shrink-0 rounded-full border border-white/15 bg-canvas px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:border-brand hover:bg-brand cursor-pointer"
                              >
                                Trade
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Right 5 Cols: Quick Order Ticket (Market / Limit / Stop-Loss + Strategy Tag) + Recent Activity */}
              <div className="space-y-8 lg:col-span-5">
                <div
                  ref={quickOrderRef}
                  className="ff-card scroll-mt-24 p-6 md:p-8"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-xl font-bold text-white">Quick Order</h2>
                    <Link
                      href={`/tokens/${selectedToken.id}`}
                      className="shrink-0 whitespace-nowrap text-xs font-bold text-blue-300 hover:text-white"
                    >
                      Open Chart →
                    </Link>
                  </div>

                  {/* Order Type selector */}
                  <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-canvas p-1">
                    {(
                      [
                        { id: 'market', label: 'Market' },
                        { id: 'limit', label: 'Limit' },
                        { id: 'stop_loss', label: 'Stop-Loss' },
                      ] as const
                    ).map((ot) => (
                      <button
                        key={ot.id}
                        type="button"
                        onClick={() => handleSelectOrderType(ot.id)}
                        className={cn(
                          'rounded-xl py-2 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer',
                          orderType === ot.id
                            ? 'bg-brand text-white'
                            : 'text-ink-muted hover:text-white'
                        )}
                      >
                        {ot.label}
                      </button>
                    ))}
                  </div>

                  {/* Buy / Sell Tabs */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-full bg-canvas p-1.5">
                    <button
                      type="button"
                      disabled={orderType === 'stop_loss'}
                      onClick={() => handleSelectSide('buy')}
                      className={cn(
                        'rounded-full py-2.5 text-xs font-bold uppercase tracking-widest transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed',
                        side === 'buy'
                          ? 'bg-emerald-500 text-canvas shadow'
                          : 'text-ink-muted hover:text-white'
                      )}
                    >
                      Buy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectSide('sell')}
                      className={cn(
                        'rounded-full py-2.5 text-xs font-bold uppercase tracking-widest transition-all cursor-pointer',
                        side === 'sell'
                          ? 'bg-rose-500 text-white shadow'
                          : 'text-ink-muted hover:text-white'
                      )}
                    >
                      Sell
                    </button>
                  </div>

                  <form onSubmit={handleOrder} className="mt-5 space-y-4">
                    <div>
                      <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-ink-subtle">
                        Select Asset
                      </span>
                      <AssetPicker
                        tokens={tokens}
                        selected={selectedToken}
                        onSelect={(id) => {
                          setSelectedTokenId(id);
                          const tok = getTokenById(id);
                          if (tok && orderType !== 'market') {
                            setTriggerPriceInput(
                              defaultTriggerFor(tok.price, side, orderType)
                            );
                          }
                          setFeedback(null);
                        }}
                        formatPrice={formatPrice}
                      />
                    </div>

                    {orderType !== 'market' ? (
                      <div>
                        <div className="mb-2 flex items-center justify-between text-xs">
                          <label
                            htmlFor="portfolio-trigger-price"
                            className="font-bold uppercase tracking-wider text-ink-subtle"
                          >
                            {orderType === 'stop_loss'
                              ? 'Stop Trigger (USD)'
                              : 'Limit Price (USD)'}
                          </label>
                          <span className="tabular-nums text-ink-subtle">
                            Spot: ${selectedToken.price.toFixed(selectedToken.price < 1 ? 4 : 2)}
                          </span>
                        </div>
                        <div className="relative">
                          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-base font-bold text-ink-subtle">
                            $
                          </span>
                          <input
                            id="portfolio-trigger-price"
                            type="number"
                            min={0}
                            step="any"
                            value={triggerPriceInput}
                            onChange={(e) => {
                              setTriggerPriceInput(e.target.value);
                              setFeedback(null);
                            }}
                            className="tabular-nums h-[48px] w-full rounded-2xl border border-white/12 bg-canvas pr-14 pl-9 text-sm font-bold text-white outline-none focus:border-brand"
                          />
                          <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-xs font-bold text-ink-subtle">
                            USD
                          </span>
                        </div>
                      </div>
                    ) : null}

                    <div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                        <label
                          htmlFor="portfolio-amount"
                          className="font-bold uppercase tracking-wider text-ink-subtle"
                        >
                          Amount (USD)
                        </label>
                        <span className="tabular-nums text-ink-muted">
                          Avail:{' '}
                          <strong className="text-white">
                            ${maxOrderUsd.toFixed(2)}
                          </strong>
                          {currency === 'VND' ? (
                            <span className="ml-1 text-[11px] text-ink-subtle">
                              (≈ {formatPrice(maxOrderUsd, { compact: true })})
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="relative">
                        <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-base font-bold text-ink-subtle">
                          $
                        </span>
                        <input
                          id="portfolio-amount"
                          type="number"
                          min={0}
                          step="any"
                          value={amountInput}
                          onChange={(e) => {
                            setAmountInput(e.target.value);
                            setFeedback(null);
                          }}
                          className="tabular-nums h-[50px] w-full rounded-2xl border border-white/12 bg-canvas pr-16 pl-9 text-base font-bold text-white outline-none focus:border-brand"
                        />
                        <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-xs font-bold text-ink-subtle">
                          USD
                        </span>
                      </div>
                      {currency === 'VND' && amountUsd > 0 ? (
                        <p className="tabular-nums mt-1.5 text-right text-[11px] text-ink-subtle">
                          ≈ {formatPrice(amountUsd)}
                        </p>
                      ) : null}
                      <div className="mt-2.5 grid grid-cols-4 gap-2">
                        {[0.25, 0.5, 0.75, 1].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              const v =
                                Math.floor(maxOrderUsd * pct * 100) / 100;
                              setAmountInput(v > 0 ? v.toFixed(2) : '0');
                              setFeedback(null);
                            }}
                            className="rounded-full bg-canvas/80 py-1.5 text-xs font-bold text-ink-muted transition-colors hover:bg-brand hover:text-white cursor-pointer"
                          >
                            {pct === 1 ? 'MAX' : `${pct * 100}%`}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Behavioral Strategy Tag + Optional Thesis Note */}
                    <div>
                      <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                        Journal Tag
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {STRATEGY_TAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setStrategyTag(tag)}
                            className={cn(
                              'rounded-full px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                              strategyTag === tag
                                ? tag === 'FOMO'
                                  ? 'bg-amber-500 text-canvas'
                                  : 'bg-brand text-white'
                                : 'bg-canvas/75 text-ink-subtle hover:text-white'
                            )}
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        maxLength={120}
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="Optional trade thesis note..."
                        aria-label="Optional trade thesis note"
                        className="mt-2.5 h-10 w-full rounded-xl border border-white/10 bg-canvas px-3.5 text-xs text-white placeholder:text-ink-subtle outline-none focus:border-brand"
                      />
                    </div>

                    <div className="space-y-2 rounded-2xl bg-canvas/70 p-4 text-xs">
                      <div className="flex justify-between">
                        <span className="text-ink-subtle">Est. Quantity</span>
                        <span className="tabular-nums font-bold text-white">
                          {tradeSummary.quantity.toFixed(
                            effectivePriceUsd > 100 ? 6 : 4
                          )}{' '}
                          {selectedToken.symbol}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-ink-subtle">Fee (0.1%)</span>
                        <span className="tabular-nums text-ink-muted">
                          {formatPrice(tradeSummary.feeUsd)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className={cn(
                        'flex h-[52px] w-full items-center justify-center rounded-full text-sm font-bold uppercase tracking-widest transition-all cursor-pointer active:scale-[0.98]',
                        side === 'buy'
                          ? 'bg-emerald-500 text-canvas hover:bg-emerald-400'
                          : 'bg-rose-500 text-white hover:bg-rose-400'
                      )}
                    >
                      {orderType === 'market'
                        ? `Simulate ${side === 'buy' ? 'Buy' : 'Sell'} ${selectedToken.symbol}`
                        : `Place ${orderType === 'stop_loss' ? 'Stop-Loss' : `Limit ${side === 'buy' ? 'Buy' : 'Sell'}`} ${selectedToken.symbol}`}
                    </button>
                  </form>

                  {feedback ? (
                    <div
                      role="status"
                      className={cn(
                        'mt-4 flex items-start gap-2 rounded-2xl border p-3.5 text-xs',
                        feedback.type === 'success'
                          ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                          : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                      )}
                    >
                      {feedback.type === 'success' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      ) : null}
                      <span>{feedback.message}</span>
                    </div>
                  ) : null}
                </div>

                {/* Recent Activity */}
                <div className="ff-card p-6 md:p-8">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-bold text-white">
                      Recent Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('journal')}
                      className="text-xs font-bold uppercase tracking-wider text-blue-300 hover:text-white cursor-pointer"
                    >
                      Full Journal →
                    </button>
                  </div>
                  <div className="mt-5 max-h-[300px] space-y-3 overflow-y-auto pr-1">
                    {transactions.slice(0, 8).map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between rounded-2xl bg-canvas/65 px-4 py-3 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                              tx.side === 'buy'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            )}
                          >
                            {tx.side === 'buy' ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-white">
                                {tx.side === 'buy' ? 'Bought' : 'Sold'}{' '}
                                {tx.symbol}
                              </p>
                              <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-bold text-blue-200">
                                {tx.strategyTag}
                              </span>
                            </div>
                            <p className="tabular-nums truncate text-[11px] text-ink-subtle">
                              {tx.quantity.toFixed(tx.priceUsd > 100 ? 5 : 3)} @{' '}
                              {formatPrice(tx.priceUsd)}
                            </p>
                          </div>
                        </div>
                        <div className="tabular-nums shrink-0 text-right">
                          <p className="font-bold text-white">
                            {formatPrice(tx.grossUsd)}
                          </p>
                          <p className="text-[10px] text-ink-subtle">
                            {new Date(tx.timestamp).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              timeZone: 'UTC',
                            })}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Watchlist Strip */}
            {watchlistedTokens.length > 0 ? (
              <div className="mt-10 ff-card p-6 md:p-8">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                    <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
                    Watchlist
                  </h2>
                  <Link
                    href="/tokens"
                    className="shrink-0 whitespace-nowrap text-xs font-bold uppercase tracking-widest text-blue-300 hover:text-white"
                  >
                    Manage Watchlist →
                  </Link>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {watchlistedTokens.map((token) => {
                    const up = token.change24h >= 0;
                    return (
                      <Link
                        key={token.id}
                        href={`/tokens/${token.id}`}
                        className="group rounded-3xl border border-white/8 bg-canvas/65 p-5 transition-all hover:border-brand"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <TokenAvatar token={token} />
                            <div>
                              <p className="text-sm font-bold text-white group-hover:text-blue-300">
                                {token.name}
                              </p>
                              <p className="text-xs text-ink-subtle">
                                {token.symbol}
                              </p>
                            </div>
                          </div>
                          <span
                            className={cn(
                              'tabular-nums rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                              up
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            )}
                          >
                            {up ? '+' : ''}
                            {token.change24h.toFixed(2)}%
                          </span>
                        </div>
                        <p className="tabular-nums mt-4 text-xl font-bold text-white">
                          {formatPrice(token.price)}
                        </p>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Active Price Alerts */}
            {alerts.length > 0 ? (
              <div className="mt-8 ff-card p-6 md:p-8">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                    <Bell className="h-5 w-5 text-blue-300" />
                    Price Alerts
                  </h2>
                  <span className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                    {alerts.length} Active
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {alerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/8 bg-canvas/65 px-4 py-3.5 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/tokens/${alert.tokenId}`}
                          className="font-bold text-white hover:text-blue-300"
                        >
                          {alert.symbol}{' '}
                          <span className="font-normal text-ink-muted">
                            {alert.condition}
                          </span>{' '}
                          <span className="tabular-nums">
                            {formatPrice(alert.targetPriceUsd)}
                          </span>
                        </Link>
                        <p
                          className={cn(
                            'mt-1 text-[11px] font-semibold uppercase tracking-wider',
                            alert.triggeredAt
                              ? 'text-emerald-400'
                              : 'text-blue-300'
                          )}
                        >
                          {alert.triggeredAt
                            ? 'Triggered'
                            : 'Monitoring live feed'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePriceAlert(alert.id)}
                        aria-label={`Remove ${alert.symbol} price alert`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-white/10 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {/* TAB 2: OPEN ORDERS */}
        {activeTab === 'orders' ? (
          <div className="mt-7 ff-card p-6 md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-white">
                  Pending Limit &amp; Stop-Loss Orders
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Orders automatically fill against live WebSocket price ticks.
                  Cancelling an order releases reserved margin or locked units
                  immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className="rounded-full bg-brand px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-white hover:text-brand cursor-pointer"
              >
                + New Order
              </button>
            </div>

            {openOrders.length === 0 ? (
              <div className="mt-6 rounded-3xl border border-white/8 bg-canvas/55 p-10 text-center">
                <Clock className="mx-auto h-8 w-8 text-blue-300" />
                <p className="mt-3 text-base font-bold text-white">
                  No open conditional orders
                </p>
                <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
                  Switch Quick Order to <strong>Limit</strong> or{' '}
                  <strong>Stop-Loss</strong> to automate disciplined dip buys or
                  downside risk protection.
                </p>
              </div>
            ) : (
              <div className="mt-6 divide-y divide-white/10">
                {openOrders.map((ord) => {
                  const liveTok = getTokenById(ord.tokenId);
                  const spot = liveTok?.price ?? ord.triggerPriceUsd;
                  const diffPct =
                    spot > 0 ? ((ord.triggerPriceUsd - spot) / spot) * 100 : 0;

                  return (
                    <div
                      key={ord.id}
                      className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                              ord.side === 'buy'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            )}
                          >
                            {ord.type.replace('_', ' ')} {ord.side}
                          </span>
                          <span className="text-base font-bold text-white">
                            {ord.name} ({ord.symbol})
                          </span>
                          <span className="rounded-full bg-canvas px-2.5 py-0.5 text-[10px] font-bold text-blue-200">
                            {ord.strategyTag}
                          </span>
                        </div>
                        <p className="tabular-nums mt-1.5 text-xs text-ink-muted">
                          Trigger:{' '}
                          <strong className="text-white">
                            {formatPrice(ord.triggerPriceUsd)}
                          </strong>{' '}
                          ({diffPct >= 0 ? '+' : ''}
                          {diffPct.toFixed(2)}% from spot) • Size:{' '}
                          <strong className="text-white">
                            {ord.quantity.toFixed(spot > 100 ? 5 : 3)}{' '}
                            {ord.symbol}
                          </strong>{' '}
                          ({formatPrice(ord.amountUsd)})
                        </p>
                        {ord.note ? (
                          <p className="mt-1 text-xs italic text-ink-subtle">
                            “{ord.note}”
                          </p>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          cancelOrder(ord.id);
                          setHeaderFeedback({
                            type: 'success',
                            message: `Cancelled ${ord.type.replace('_', ' ')} order for ${ord.symbol}.`,
                          });
                        }}
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-4 text-xs font-bold uppercase tracking-wider text-rose-200 transition-colors hover:bg-rose-500 hover:text-white cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 3: JOURNAL & BEHAVIORAL RISK ANALYTICS */}
        {activeTab === 'journal' ? (
          <div className="mt-7 space-y-8">
            {/* Risk Metrics Grid */}
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
              <div className="ff-card p-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  Win Rate
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-white">
                  {riskAnalytics.winRatePercent !== null
                    ? `${riskAnalytics.winRatePercent}%`
                    : '—'}
                </p>
                <p className="tabular-nums mt-1 text-xs text-ink-subtle">
                  {riskAnalytics.closedTradesCount > 0
                    ? `${riskAnalytics.winningTrades}W / ${riskAnalytics.losingTrades}L closed`
                    : 'Close a position to score'}
                </p>
              </div>

              <div className="ff-card p-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  Profit Factor
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-white">
                  {riskAnalytics.profitFactor !== null
                    ? riskAnalytics.profitFactor >= 99
                      ? '∞'
                      : riskAnalytics.profitFactor.toFixed(2)
                    : '—'}
                </p>
                <p className="tabular-nums mt-1 truncate text-xs text-ink-subtle">
                  Realized:{' '}
                  <strong
                    className={
                      riskAnalytics.totalRealizedPnlUsd >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }
                  >
                    {riskAnalytics.totalRealizedPnlUsd >= 0 ? '+' : ''}
                    {formatPrice(riskAnalytics.totalRealizedPnlUsd, {
                      compact: currency === 'VND',
                    })}
                  </strong>
                </p>
              </div>

              <div className="ff-card p-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  Concentration (HHI)
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-white">
                  {riskAnalytics.hhiIndex}
                </p>
                <p className="tabular-nums mt-1 truncate text-xs text-ink-subtle">
                  {riskAnalytics.topAssetSymbol
                    ? `Top: ${riskAnalytics.topAssetSymbol} (${riskAnalytics.topAssetWeightPercent}%)`
                    : '100% Paper Cash'}
                </p>
              </div>

              <div className="ff-card p-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  Est. Max Drawdown
                </p>
                <p className="tabular-nums mt-2 text-2xl font-bold text-amber-300">
                  -{riskAnalytics.estimatedMaxDrawdownPercent.toFixed(2)}%
                </p>
                <p className="tabular-nums mt-1 text-xs text-ink-subtle">
                  SL Coverage: {riskAnalytics.stopLossProtectedPercent}%
                </p>
              </div>
            </div>

            {/* FX-Adjusted VND PnL Decomposition */}
            <div className="ff-card p-6 md:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold text-white">
                    FX-Adjusted VND PnL Decomposition
                  </h3>
                  <p className="mt-1 text-xs text-ink-muted">
                    Separates pure crypto asset returns from USD/VND exchange
                    rate drift since your entries (live FX:{' '}
                    <strong className="tabular-nums text-white">
                      {riskAnalytics.fxBreakdown.currentFxRate.toLocaleString(
                        'vi-VN'
                      )}{' '}
                      ₫/$
                    </strong>
                    ).
                  </p>
                </div>
                <span className="tabular-nums rounded-full bg-canvas px-3 py-1 text-xs font-bold text-blue-300">
                  FX Drift:{' '}
                  {riskAnalytics.fxBreakdown.fxDriftPercent >= 0 ? '+' : ''}
                  {riskAnalytics.fxBreakdown.fxDriftPercent.toFixed(2)}%
                </span>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-2xl bg-canvas/65 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                    Asset Price Impact
                  </p>
                  <p
                    className={cn(
                      'tabular-nums mt-1.5 text-xl font-bold',
                      riskAnalytics.fxBreakdown.assetPnlVnd >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    )}
                  >
                    {riskAnalytics.fxBreakdown.assetPnlVnd >= 0 ? '+' : ''}
                    {riskAnalytics.fxBreakdown.assetPnlVnd.toLocaleString(
                      'vi-VN'
                    )}{' '}
                    ₫
                  </p>
                </div>

                <div className="rounded-2xl bg-canvas/65 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                    USD/VND Exchange Impact
                  </p>
                  <p
                    className={cn(
                      'tabular-nums mt-1.5 text-xl font-bold',
                      riskAnalytics.fxBreakdown.fxPnlVnd >= 0
                        ? 'text-blue-300'
                        : 'text-amber-300'
                    )}
                  >
                    {riskAnalytics.fxBreakdown.fxPnlVnd >= 0 ? '+' : ''}
                    {riskAnalytics.fxBreakdown.fxPnlVnd.toLocaleString('vi-VN')}{' '}
                    ₫
                  </p>
                </div>

                <div className="rounded-2xl border border-white/10 bg-canvas/80 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                    Net VND Unrealized PnL
                  </p>
                  <p
                    className={cn(
                      'tabular-nums mt-1.5 text-xl font-bold',
                      riskAnalytics.fxBreakdown.totalVndPnl >= 0
                        ? 'text-emerald-300'
                        : 'text-rose-300'
                    )}
                  >
                    {riskAnalytics.fxBreakdown.totalVndPnl >= 0 ? '+' : ''}
                    {riskAnalytics.fxBreakdown.totalVndPnl.toLocaleString(
                      'vi-VN'
                    )}{' '}
                    ₫
                  </p>
                </div>
              </div>
            </div>

            {/* Klero Quantitative / AI Risk Coach */}
            <RiskCoachPanel portfolio={portfolio} analytics={riskAnalytics} />

            {/* Behavioral Strategy Tag Breakdown + Full Journal */}
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="ff-card p-6 md:p-8 lg:col-span-5">
                <h3 className="text-lg font-bold text-white">
                  Behavioral Tag Breakdown
                </h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Compare execution discipline across entry tags to spot FOMO
                  leaks early.
                </p>

                <div className="mt-5 space-y-3">
                  {riskAnalytics.tagPerformance.map((item) => (
                    <div
                      key={item.tag}
                      className="flex items-center justify-between rounded-2xl bg-canvas/65 px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-white">{item.tag}</p>
                        <p className="tabular-nums mt-0.5 text-[11px] text-ink-subtle">
                          {item.totalTrades}{' '}
                          {item.totalTrades === 1 ? 'trade' : 'trades'} • Vol{' '}
                          {formatPrice(item.totalVolumeUsd, { compact: true })}
                        </p>
                      </div>
                      <div className="tabular-nums text-right">
                        <p className="font-bold text-white">
                          {item.winRatePercent !== null
                            ? `${item.winRatePercent}% WR`
                            : 'Open'}
                        </p>
                        {item.closedTrades > 0 ? (
                          <p
                            className={cn(
                              'text-[11px] font-semibold',
                              item.totalRealizedPnlUsd >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            )}
                          >
                            {item.totalRealizedPnlUsd >= 0 ? '+' : ''}
                            {formatPrice(item.totalRealizedPnlUsd)}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="ff-card p-6 md:p-8 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-lg font-bold text-white">Trade Journal</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(['All', ...STRATEGY_TAGS] as const).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setJournalFilter(tag)}
                        className={cn(
                          'rounded-full px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                          journalFilter === tag
                            ? 'bg-brand text-white'
                            : 'bg-canvas/75 text-ink-subtle hover:text-white'
                        )}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-5 max-h-[380px] space-y-3 overflow-y-auto pr-1">
                  {filteredJournal.length === 0 ? (
                    <p className="py-10 text-center text-xs text-ink-subtle">
                      No trades logged under “{journalFilter}”.
                    </p>
                  ) : (
                    filteredJournal.map((tx) => (
                      <div
                        key={tx.id}
                        className="rounded-2xl border border-white/6 bg-canvas/65 p-4 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase',
                                tx.side === 'buy'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-300'
                              )}
                            >
                              {tx.orderType.replace('_', ' ')} {tx.side}
                            </span>
                            <span className="font-bold text-white">
                              {tx.symbol}
                            </span>
                            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-bold text-blue-200">
                              {tx.strategyTag}
                            </span>
                          </div>
                          <span className="tabular-nums text-[11px] text-ink-subtle">
                            {new Date(tx.timestamp).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                              timeZone: 'UTC',
                            })}
                          </span>
                        </div>

                        <div className="tabular-nums mt-2 flex flex-wrap items-center justify-between gap-2 text-ink-muted">
                          <span>
                            {tx.quantity.toFixed(tx.priceUsd > 100 ? 5 : 3)}{' '}
                            {tx.symbol} @ {formatPrice(tx.priceUsd)} (Gross{' '}
                            {formatPrice(tx.grossUsd)})
                          </span>
                          {typeof tx.realizedPnlUsd === 'number' ? (
                            <span
                              className={cn(
                                'font-bold',
                                tx.realizedPnlUsd >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              )}
                            >
                              Realized: {tx.realizedPnlUsd >= 0 ? '+' : ''}
                              {formatPrice(tx.realizedPnlUsd)}
                            </span>
                          ) : null}
                        </div>

                        {tx.note ? (
                          <p className="mt-2 border-t border-white/8 pt-2 text-[11px] italic text-ink-subtle">
                            “{tx.note}”
                          </p>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
