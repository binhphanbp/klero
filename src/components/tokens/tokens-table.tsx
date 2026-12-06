'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowUpDown,
  BarChart3,
  ExternalLink,
  Search,
  Star,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { TokenCategory, TokenItem } from '@/data/tokens';
import { useMarketPortfolio } from '@/components/providers/market-portfolio-provider';
import { cn } from '@/lib/utils';

type SortKey = 'marketCap' | 'volume24h' | 'price' | 'change24h';
type CategoryFilter = 'All' | 'Watchlist' | TokenCategory;

function Sparkline({ data, positive }: { data: number[]; positive: boolean }) {
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const width = 84;
  const height = 28;
  const points = data
    .map((val, idx) => {
      const x = (idx / Math.max(1, data.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="block h-7 w-[84px] max-w-full shrink-0"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={positive ? '#16d99a' : '#ff3b5c'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function TokenAvatar({ token }: { token: TokenItem }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (token.icon) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-elevated">
        <Image
          src={token.icon}
          alt={token.name}
          width={40}
          height={40}
          className="h-10 w-10"
        />
      </div>
    );
  }

  if (token.imageUrl && failedSrc !== token.imageUrl) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-elevated p-1.5 ring-1 ring-white/10">
        <Image
          src={token.imageUrl}
          alt={token.name}
          width={32}
          height={32}
          onError={() => setFailedSrc(token.imageUrl ?? null)}
          className="h-full w-full rounded-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-inner"
      style={{ backgroundColor: token.accentColor }}
    >
      {token.symbol.slice(0, 4)}
    </div>
  );
}

const CATEGORIES: CategoryFilter[] = [
  'All',
  'Watchlist',
  'Layer 1',
  'Layer 2',
  'DeFi',
  'Payments',
  'Stablecoin',
];

export function TokensTable() {
  const {
    tokens,
    wsConnected,
    source,
    priceFlash,
    formatPrice,
    watchlist,
    isWatchlisted,
    toggleWatchlist,
  } = useMarketPortfolio();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [sortKey, setSortKey] = useState<SortKey>('marketCap');
  const [sortAsc, setSortAsc] = useState(false);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const marketStats = useMemo(() => {
    const totalMarketCap = tokens.reduce((sum, t) => sum + t.marketCap, 0);
    const totalVolume = tokens.reduce((sum, t) => sum + t.volume24h, 0);
    let topGainer = tokens[0];
    for (const t of tokens) {
      if (t.change24h > topGainer.change24h) topGainer = t;
    }
    return { totalMarketCap, totalVolume, topGainer };
  }, [tokens]);

  const filteredTokens = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tokens
      .filter((token) => {
        const matchesCategory =
          category === 'All'
            ? true
            : category === 'Watchlist'
              ? isWatchlisted(token.id)
              : token.category === category;
        const matchesQuery =
          !q ||
          token.name.toLowerCase().includes(q) ||
          token.symbol.toLowerCase().includes(q) ||
          token.description.toLowerCase().includes(q);
        return matchesCategory && matchesQuery;
      })
      .toSorted((a, b) => {
        const delta = a[sortKey] - b[sortKey];
        return sortAsc ? delta : -delta;
      });
  }, [tokens, query, category, sortKey, sortAsc, isWatchlisted]);

  const topGainerUp = marketStats.topGainer.change24h >= 0;

  return (
    <div className="mt-10 md:mt-12">
      {/* Live Market KPI Bar — unified card geometry, 2x2 on mobile/tablet, 4-col on desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="ff-card p-4 sm:p-5 md:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
              Market Cap
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-subtle sm:text-[11px]">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  wsConnected ? 'bg-emerald-400' : 'bg-blue-400'
                )}
              />
              {wsConnected ? 'Live' : source}
            </span>
          </div>
          <p className="tabular-nums mt-2 text-xl font-bold text-white sm:mt-2.5 sm:text-2xl">
            {formatPrice(marketStats.totalMarketCap, { compact: true })}
          </p>
          <p className="mt-1 text-[11px] text-ink-subtle sm:text-xs">
            Across {tokens.length} tracked assets
          </p>
        </div>

        <div className="ff-card p-4 sm:p-5 md:p-6">
          <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
            24h Volume
          </span>
          <p className="tabular-nums mt-2 text-xl font-bold text-white sm:mt-2.5 sm:text-2xl">
            {formatPrice(marketStats.totalVolume, { compact: true })}
          </p>
          <p className="mt-1 text-[11px] text-ink-subtle sm:text-xs">
            Tracked spot pairs
          </p>
        </div>

        <Link
          href={`/tokens/${marketStats.topGainer.id}`}
          className="group ff-card ff-card-hover p-4 sm:p-5 md:p-6"
        >
          <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
            Top 24h Mover
          </span>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:mt-2.5">
            <span className="text-xl font-bold text-white group-hover:text-blue-300 sm:text-2xl">
              {marketStats.topGainer.symbol}
            </span>
            <span
              className={cn(
                'tabular-nums text-xs font-bold sm:text-sm',
                topGainerUp ? 'text-emerald-400' : 'text-rose-400'
              )}
            >
              {topGainerUp ? '+' : ''}
              {marketStats.topGainer.change24h.toFixed(2)}%
            </span>
          </div>
          <p className="tabular-nums mt-1 truncate text-[11px] text-ink-subtle sm:text-xs">
            {formatPrice(marketStats.topGainer.price)} • View chart →
          </p>
        </Link>

        <button
          type="button"
          onClick={() =>
            setCategory((prev) => (prev === 'Watchlist' ? 'All' : 'Watchlist'))
          }
          className={cn(
            'ff-card p-4 text-left transition-colors sm:p-5 md:p-6 cursor-pointer',
            category === 'Watchlist'
              ? 'border-brand bg-brand/25'
              : 'hover:border-brand'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle sm:text-xs">
              Watchlist
            </span>
            <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-400" />
          </div>
          <p className="tabular-nums mt-2 text-xl font-bold text-white sm:mt-2.5 sm:text-2xl">
            {watchlist.length} Saved
          </p>
          <p className="mt-1 truncate text-[11px] text-ink-subtle sm:text-xs">
            {category === 'Watchlist'
              ? 'Showing starred only'
              : 'Tap to filter starred'}
          </p>
        </button>
      </div>

      {/* Search & Horizontally Scrollable Category Strip on Mobile */}
      <div className="mt-8 flex flex-col gap-4 lg:mt-9 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-5 h-5 w-5 -translate-y-1/2 text-ink-subtle" />
          <input
            type="text"
            role="searchbox"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search token name or symbol..."
            aria-label="Search tokens"
            className="h-[50px] w-full rounded-full border border-white/12 bg-surface pr-11 pl-13 text-[15px] text-white placeholder:text-ink-subtle outline-none transition-colors focus:border-brand sm:h-[52px]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear token search"
              className="absolute top-1/2 right-4 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="no-scrollbar -mx-1 flex flex-nowrap items-center gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer',
                category === cat
                  ? 'bg-brand text-white shadow-md'
                  : 'bg-white/10 text-ink-muted hover:bg-white/15 hover:text-white'
              )}
            >
              {cat === 'Watchlist' ? (
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              ) : null}
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Table Header */}
      <div className="mt-9 hidden items-center border-b border-white/15 pb-4 text-xs font-bold uppercase tracking-[0.1em] text-ink-subtle lg:grid lg:grid-cols-[minmax(185px,1.9fr)_minmax(118px,1.2fr)_86px_minmax(88px,0.9fr)_74px_84px_188px] lg:gap-3 lg:px-3 xl:grid-cols-[minmax(230px,2.1fr)_minmax(138px,1.3fr)_96px_minmax(108px,1fr)_86px_96px_210px] xl:gap-4">
        <div>Asset</div>
        <div>
          <button
            type="button"
            onClick={() => handleSort('price')}
            className="inline-flex items-center gap-1.5 uppercase hover:text-white cursor-pointer"
          >
            Price
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
        </div>
        <div>
          <button
            type="button"
            onClick={() => handleSort('change24h')}
            className="inline-flex items-center gap-1 uppercase hover:text-white cursor-pointer"
          >
            24h
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
        </div>
        <div>
          <button
            type="button"
            onClick={() => handleSort('marketCap')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap uppercase hover:text-white cursor-pointer"
          >
            <span className="xl:hidden">MCap</span>
            <span className="hidden xl:inline">Market Cap</span>
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
        </div>
        <div>
          <button
            type="button"
            onClick={() => handleSort('volume24h')}
            className="inline-flex items-center gap-1 uppercase hover:text-white cursor-pointer"
          >
            Vol
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="whitespace-nowrap">7D Trend</div>
        <div className="text-right">Action</div>
      </div>

      {/* Token Rows */}
      <div className="divide-y divide-white/10 border-b border-white/10">
        {filteredTokens.length === 0 ? (
          <div className="py-16 text-center text-ink-muted">
            {category === 'Watchlist'
              ? 'Your watchlist is empty. Click the star next to any token to track it here.'
              : `No tokens matched “${query}”. Try BTC, ETH, SOL, or LINK.`}
          </div>
        ) : (
          filteredTokens.map((token) => {
            const positive = token.change24h >= 0;
            const starred = isWatchlisted(token.id);
            const flash = priceFlash[token.id];

            return (
              <div
                key={token.id}
                className={cn(
                  'group grid grid-cols-1 gap-3.5 py-5 transition-colors hover:bg-surface/55 lg:grid-cols-[minmax(185px,1.9fr)_minmax(118px,1.2fr)_86px_minmax(88px,0.9fr)_74px_84px_188px] lg:items-center lg:gap-3 lg:px-3 lg:py-5 xl:grid-cols-[minmax(230px,2.1fr)_minmax(138px,1.3fr)_96px_minmax(108px,1fr)_86px_96px_210px] xl:gap-4',
                  flash === 'up' && 'bg-emerald-500/8',
                  flash === 'down' && 'bg-rose-500/8'
                )}
              >
                {/* Row 1 on Mobile/Tablet (Asset + Price/24h); unwrapped into 7-col table on lg+ */}
                <div className="flex items-center justify-between gap-3 lg:contents">
                  {/* Asset + Star */}
                  <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
                    <button
                      type="button"
                      onClick={() => toggleWatchlist(token.id)}
                      aria-label={
                        starred
                          ? `Remove ${token.name} from watchlist`
                          : `Add ${token.name} to watchlist`
                      }
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-white/10 hover:text-amber-400 cursor-pointer"
                    >
                      <Star
                        className={cn(
                          'h-4 w-4',
                          starred && 'fill-amber-400 text-amber-400'
                        )}
                      />
                    </button>

                    <Link
                      href={`/tokens/${token.id}`}
                      className="flex min-w-0 items-center gap-3"
                    >
                      <TokenAvatar token={token} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-bold text-white transition-colors group-hover:text-blue-300 sm:text-[16px]">
                            {token.name}
                          </span>
                          <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-white/10 bg-surface px-2 text-[10px] font-bold uppercase tracking-wider text-blue-200">
                            {token.symbol}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-subtle">
                          {token.category}
                          {token.stakingApy ? ` • ${token.stakingApy}% APY` : ''}
                        </p>
                      </div>
                    </Link>
                  </div>

                  {/* Price & 24h grouped right on Mobile/Tablet; separate columns on lg+ */}
                  <div className="flex shrink-0 flex-col items-end gap-1 lg:contents">
                    {/* Price */}
                    <div className="min-w-0">
                      <p
                        className={cn(
                          'tabular-nums truncate text-[15px] font-bold transition-colors sm:text-[16px]',
                          flash === 'up'
                            ? 'text-emerald-300'
                            : flash === 'down'
                              ? 'text-rose-300'
                              : 'text-white'
                        )}
                      >
                        {formatPrice(token.price)}
                      </p>
                    </div>

                    {/* 24h % */}
                    <div>
                      <span
                        className={cn(
                          'tabular-nums inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold sm:py-1 sm:text-xs',
                          positive
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        )}
                      >
                        {positive ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {positive ? '+' : ''}
                        {token.change24h.toFixed(2)}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 2 on Mobile/Tablet (Compact Stats + Sparkline + Actions); unwrapped on lg+ */}
                <div className="flex flex-wrap items-center justify-between gap-3 pl-10 sm:pl-11 lg:contents">
                  <div className="flex items-center gap-5 lg:contents">
                    {/* Market Cap */}
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-ink-subtle lg:hidden">
                        MCap
                      </span>
                      <p className="tabular-nums truncate text-[13px] font-semibold text-white lg:text-[14px] xl:text-[15px]">
                        {formatPrice(token.marketCap, { compact: true })}
                      </p>
                    </div>

                    {/* 24h Volume */}
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-ink-subtle lg:hidden">
                        24h Vol
                      </span>
                      <p className="tabular-nums truncate text-[13px] font-medium text-ink-muted lg:text-xs">
                        {formatPrice(token.volume24h, { compact: true })}
                      </p>
                    </div>
                  </div>

                  {/* 7D Sparkline — visible on Tablet (sm+) & Desktop */}
                  <div className="hidden items-center sm:flex">
                    <Sparkline data={token.sparkline} positive={positive} />
                  </div>

                  {/* Actions */}
                  <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:ml-0 xl:gap-2">
                    <Link
                      href={`/tokens/${token.id}`}
                      className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-brand px-3.5 text-[11px] font-bold uppercase tracking-wider text-white transition-all hover:bg-white hover:text-brand xl:h-10 xl:px-4 xl:text-xs"
                    >
                      <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                      Chart & Trade
                    </Link>
                    <a
                      href={token.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Visit ${token.name} official website`}
                      title="Official website"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-surface text-ink-muted transition-colors hover:border-white/40 hover:text-white xl:h-10 xl:w-10"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
