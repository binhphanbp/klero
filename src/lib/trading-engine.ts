import { calculateTradeSummary, type PortfolioHolding } from '@/lib/finance';

export type OrderType = 'market' | 'limit' | 'stop_loss' | 'take_profit';
export type ConditionalOrderType = Exclude<OrderType, 'market'>;
export type OrderStatus = 'open' | 'filled' | 'cancelled';

export const STRATEGY_TAGS = [
  'DCA',
  'Breakout',
  'Dip Buy',
  'Rebalance',
  'Momentum',
  'FOMO',
] as const;

export type TradeStrategyTag = (typeof STRATEGY_TAGS)[number];

export interface OpenOrder {
  id: string;
  createdAt: string;
  tokenId: string;
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  type: ConditionalOrderType;
  triggerPriceUsd: number;
  amountUsd: number;
  quantity: number;
  strategyTag: TradeStrategyTag;
  note?: string;
  status: OrderStatus;
}

export interface TradeTransaction {
  id: string;
  timestamp: string;
  side: 'buy' | 'sell';
  orderType: OrderType;
  tokenId: string;
  symbol: string;
  name: string;
  quantity: number;
  priceUsd: number;
  grossUsd: number;
  feeUsd: number;
  realizedPnlUsd?: number;
  strategyTag: TradeStrategyTag;
  note?: string;
  fxRateAtExecution: number;
}

export interface TradingAccountState {
  cashUsd: number;
  holdings: PortfolioHolding[];
  openOrders: OpenOrder[];
  transactions: TradeTransaction[];
}

export function getReservedCashUsd(openOrders: OpenOrder[]): number {
  return openOrders
    .filter((o) => o.status === 'open' && o.side === 'buy')
    .reduce((sum, o) => sum + o.amountUsd, 0);
}

export function getReservedQuantity(
  openOrders: OpenOrder[],
  tokenId: string
): number {
  return openOrders
    .filter((o) => o.status === 'open' && o.side === 'sell' && o.tokenId === tokenId)
    .reduce((sum, o) => sum + o.quantity, 0);
}

export function shouldTriggerOrder(
  order: OpenOrder,
  currentPriceUsd: number
): boolean {
  if (order.status !== 'open' || !Number.isFinite(currentPriceUsd) || currentPriceUsd <= 0) {
    return false;
  }

  if (order.type === 'limit') {
    return order.side === 'buy'
      ? currentPriceUsd <= order.triggerPriceUsd
      : currentPriceUsd >= order.triggerPriceUsd;
  }

  if (order.type === 'stop_loss') {
    return currentPriceUsd <= order.triggerPriceUsd;
  }

  // take_profit
  return currentPriceUsd >= order.triggerPriceUsd;
}

export interface ExecuteFillParams {
  tokenId: string;
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  orderType: OrderType;
  amountUsd: number;
  executionPriceUsd: number;
  strategyTag?: TradeStrategyTag;
  note?: string;
  fxRateAtExecution: number;
  ignoreReservedForOrderId?: string;
  allowBelowMinimum?: boolean;
  exactSellQuantity?: number;
  timestamp?: string;
}

export interface ExecuteFillResult {
  ok: boolean;
  error?: string;
  nextState?: TradingAccountState;
  transaction?: TradeTransaction;
}

export function executeFill(
  state: TradingAccountState,
  params: ExecuteFillParams
): ExecuteFillResult {
  const {
    tokenId,
    symbol,
    name,
    side,
    orderType,
    amountUsd,
    executionPriceUsd,
    strategyTag = 'DCA',
    note,
    fxRateAtExecution,
    ignoreReservedForOrderId,
    allowBelowMinimum = false,
    exactSellQuantity,
    timestamp = new Date().toISOString(),
  } = params;

  if (!Number.isFinite(executionPriceUsd) || executionPriceUsd <= 0) {
    return { ok: false, error: 'Invalid execution price.' };
  }

  const remainingOrders = ignoreReservedForOrderId
    ? state.openOrders.filter((o) => o.id !== ignoreReservedForOrderId)
    : state.openOrders;

  const existingSellHolding =
    side === 'sell'
      ? state.holdings.find((h) => h.tokenId === tokenId)
      : undefined;
  const sellReservedQty =
    side === 'sell' ? getReservedQuantity(remainingOrders, tokenId) : 0;
  const sellAvailableQty = Math.max(
    0,
    (existingSellHolding?.quantity ?? 0) - sellReservedQty
  );
  const sellAvailableUsd = sellAvailableQty * executionPriceUsd;

  // Allow full liquidation of sub-$10 dust positions so users are never trapped with unsellable dust
  const isFullDustLiquidation =
    side === 'sell' &&
    sellAvailableUsd > 0 &&
    sellAvailableUsd < 10 &&
    amountUsd >= sellAvailableUsd - 0.05;

  const minAmount = allowBelowMinimum || isFullDustLiquidation ? 0.01 : 10;
  if (!Number.isFinite(amountUsd) || amountUsd < minAmount) {
    return { ok: false, error: 'Minimum simulated order is $10.' };
  }

  const calc = calculateTradeSummary({
    side,
    amountUsd,
    tokenPriceUsd: executionPriceUsd,
  });

  if (side === 'buy') {
    const reservedCash = getReservedCashUsd(remainingOrders);
    const availableCash = Math.max(0, state.cashUsd - reservedCash);
    if (amountUsd > availableCash + 0.01) {
      return {
        ok: false,
        error:
          reservedCash > 0
            ? `Insufficient unreserved cash ($${availableCash.toFixed(2)} available, $${reservedCash.toFixed(2)} reserved in open orders).`
            : 'Insufficient paper USD cash balance for this order.',
      };
    }

    const prevHolding = state.holdings.find((h) => h.tokenId === tokenId);
    const nextHoldings = prevHolding
      ? state.holdings.map((h) => {
          if (h.tokenId !== tokenId) return h;
          const newQty = h.quantity + calc.quantity;
          const newAvg =
            (h.quantity * h.avgBuyPriceUsd + calc.quantity * executionPriceUsd) /
            newQty;
          return { ...h, quantity: newQty, avgBuyPriceUsd: newAvg };
        })
      : [
          ...state.holdings,
          {
            tokenId,
            symbol,
            name,
            quantity: calc.quantity,
            avgBuyPriceUsd: executionPriceUsd,
          },
        ];

    const tx: TradeTransaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      side: 'buy',
      orderType,
      tokenId,
      symbol,
      name,
      quantity: calc.quantity,
      priceUsd: executionPriceUsd,
      grossUsd: calc.grossUsd,
      feeUsd: calc.feeUsd,
      strategyTag,
      note: note?.trim() ? note.trim().slice(0, 120) : undefined,
      fxRateAtExecution,
    };

    return {
      ok: true,
      transaction: tx,
      nextState: {
        cashUsd: Math.max(0, state.cashUsd - amountUsd),
        holdings: nextHoldings,
        openOrders: remainingOrders,
        transactions: [tx, ...state.transactions].slice(0, 80),
      },
    };
  }

  // Sell path
  const existingHolding = existingSellHolding;
  const reservedQty = sellReservedQty;
  const availableQty = sellAvailableQty;
  const availableUsd = sellAvailableUsd;

  if (!existingHolding || amountUsd > availableUsd + 0.05) {
    return {
      ok: false,
      error:
        reservedQty > 0
          ? `Insufficient unreserved ${symbol} balance (some units are locked in open sell/stop orders).`
          : `Insufficient ${symbol} balance to sell.`,
    };
  }

  const requestedQty =
    typeof exactSellQuantity === 'number' && exactSellQuantity > 0
      ? exactSellQuantity
      : calc.quantity;

  // Dust sweep: when closing >= 99.2% of unreserved balance or leaving < $1 residual dust (e.g. MAX during live tick), sweep full availableQty cleanly
  const residualUsd = Math.max(0, availableQty - requestedQty) * executionPriceUsd;
  const shouldSweepDust =
    typeof exactSellQuantity !== 'number' &&
    availableQty > 0 &&
    (requestedQty >= availableQty * 0.992 || residualUsd < 1.0);

  const soldQty = shouldSweepDust
    ? availableQty
    : Math.min(availableQty, requestedQty);
  const actualGrossUsd = Number((soldQty * executionPriceUsd).toFixed(2));
  const actualFeeUsd = Number((actualGrossUsd * 0.001).toFixed(2));
  const actualNetUsd = Math.max(0, Number((actualGrossUsd - actualFeeUsd).toFixed(2)));
  const realizedPnlUsd = Number(
    ((executionPriceUsd - existingHolding.avgBuyPriceUsd) * soldQty - actualFeeUsd).toFixed(2)
  );

  const nextHoldings = state.holdings
    .map((h) => {
      if (h.tokenId !== tokenId) return h;
      return { ...h, quantity: Math.max(0, h.quantity - soldQty) };
    })
    .filter((h) => h.quantity > 1e-7);

  const tx: TradeTransaction = {
    id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp,
    side: 'sell',
    orderType,
    tokenId,
    symbol,
    name,
    quantity: soldQty,
    priceUsd: executionPriceUsd,
    grossUsd: actualGrossUsd,
    feeUsd: actualFeeUsd,
    realizedPnlUsd,
    strategyTag,
    note: note?.trim() ? note.trim().slice(0, 120) : undefined,
    fxRateAtExecution,
  };

  return {
    ok: true,
    transaction: tx,
    nextState: {
      cashUsd: state.cashUsd + actualNetUsd,
      holdings: nextHoldings,
      openOrders: remainingOrders,
      transactions: [tx, ...state.transactions].slice(0, 80),
    },
  };
}

export interface CreateConditionalOrderParams {
  tokenId: string;
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  type: ConditionalOrderType;
  triggerPriceUsd: number;
  currentPriceUsd: number;
  amountUsd: number;
  strategyTag?: TradeStrategyTag;
  note?: string;
}

export interface CreateConditionalOrderResult {
  ok: boolean;
  error?: string;
  order?: OpenOrder;
  nextState?: TradingAccountState;
}

export function createConditionalOrder(
  state: TradingAccountState,
  params: CreateConditionalOrderParams
): CreateConditionalOrderResult {
  const {
    tokenId,
    symbol,
    name,
    side,
    type,
    triggerPriceUsd,
    currentPriceUsd,
    amountUsd,
    strategyTag = 'DCA',
    note,
  } = params;

  if (!Number.isFinite(amountUsd) || amountUsd < 10) {
    return { ok: false, error: 'Minimum conditional order is $10.' };
  }
  if (!Number.isFinite(triggerPriceUsd) || triggerPriceUsd <= 0) {
    return { ok: false, error: 'Enter a valid trigger price above $0.' };
  }

  if (type === 'stop_loss' && side !== 'sell') {
    return { ok: false, error: 'Stop-Loss orders protect existing holdings and must be Sell orders.' };
  }
  if (type === 'take_profit' && side !== 'sell') {
    return { ok: false, error: 'Take-Profit orders lock gains on existing holdings and must be Sell orders.' };
  }

  if (type === 'limit' && side === 'buy' && triggerPriceUsd >= currentPriceUsd) {
    return {
      ok: false,
      error: `Limit Buy price must be below live spot ($${currentPriceUsd.toFixed(2)}). Use Market for immediate fills.`,
    };
  }
  if (type === 'limit' && side === 'sell' && triggerPriceUsd <= currentPriceUsd) {
    return {
      ok: false,
      error: `Limit Sell price must be above live spot ($${currentPriceUsd.toFixed(2)}). Use Market for immediate fills.`,
    };
  }
  if (type === 'stop_loss' && triggerPriceUsd >= currentPriceUsd) {
    return {
      ok: false,
      error: `Stop-Loss trigger must be below live spot ($${currentPriceUsd.toFixed(2)}).`,
    };
  }
  if (type === 'take_profit' && triggerPriceUsd <= currentPriceUsd) {
    return {
      ok: false,
      error: `Take-Profit trigger must be above live spot ($${currentPriceUsd.toFixed(2)}).`,
    };
  }

  if (side === 'buy') {
    const reservedCash = getReservedCashUsd(state.openOrders);
    const availableCash = Math.max(0, state.cashUsd - reservedCash);
    if (amountUsd > availableCash + 0.01) {
      return {
        ok: false,
        error: `Insufficient unreserved cash ($${availableCash.toFixed(2)} available).`,
      };
    }

    const order: OpenOrder = {
      id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      tokenId,
      symbol,
      name,
      side: 'buy',
      type,
      triggerPriceUsd,
      amountUsd,
      quantity: Number(((amountUsd * 0.999) / triggerPriceUsd).toFixed(6)),
      strategyTag,
      note: note?.trim() ? note.trim().slice(0, 120) : undefined,
      status: 'open',
    };

    return {
      ok: true,
      order,
      nextState: {
        ...state,
        openOrders: [order, ...state.openOrders].slice(0, 30),
      },
    };
  }

  // Conditional Sell (limit / stop_loss / take_profit)
  const existingHolding = state.holdings.find((h) => h.tokenId === tokenId);
  const reservedQty = getReservedQuantity(state.openOrders, tokenId);
  const availableQty = Math.max(0, (existingHolding?.quantity ?? 0) - reservedQty);
  const neededQty = amountUsd / currentPriceUsd;

  if (!existingHolding || neededQty > availableQty + 1e-6) {
    return {
      ok: false,
      error: `Insufficient unreserved ${symbol} units to place this ${type.replace('_', ' ')} order.`,
    };
  }

  const clampedQty = Math.min(availableQty, neededQty);
  const order: OpenOrder = {
    id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    tokenId,
    symbol,
    name,
    side: 'sell',
    type,
    triggerPriceUsd,
    amountUsd: Number((clampedQty * triggerPriceUsd).toFixed(2)),
    quantity: Number(clampedQty.toFixed(6)),
    strategyTag,
    note: note?.trim() ? note.trim().slice(0, 120) : undefined,
    status: 'open',
  };

  return {
    ok: true,
    order,
    nextState: {
      ...state,
      openOrders: [order, ...state.openOrders].slice(0, 30),
    },
  };
}

export function cancelOpenOrder(
  state: TradingAccountState,
  orderId: string
): TradingAccountState {
  return {
    ...state,
    openOrders: state.openOrders.filter((o) => o.id !== orderId),
  };
}

export function matchOpenOrders(
  state: TradingAccountState,
  livePrices: Record<string, number>,
  fxRateAtExecution: number
): {
  nextState: TradingAccountState;
  filledOrders: { order: OpenOrder; transaction: TradeTransaction }[];
} {
  if (state.openOrders.length === 0) {
    return { nextState: state, filledOrders: [] };
  }

  let current = state;
  const filledOrders: { order: OpenOrder; transaction: TradeTransaction }[] = [];

  for (const order of state.openOrders) {
    const livePrice = livePrices[order.tokenId];
    if (typeof livePrice !== 'number' || !shouldTriggerOrder(order, livePrice)) {
      continue;
    }

    const fillAmountUsd =
      order.side === 'buy'
        ? order.amountUsd
        : Number((order.quantity * livePrice).toFixed(2));

    const res = executeFill(current, {
      tokenId: order.tokenId,
      symbol: order.symbol,
      name: order.name,
      side: order.side,
      orderType: order.type,
      amountUsd: fillAmountUsd,
      executionPriceUsd: livePrice,
      strategyTag: order.strategyTag,
      note: order.note,
      fxRateAtExecution,
      ignoreReservedForOrderId: order.id,
      allowBelowMinimum: true,
      exactSellQuantity: order.side === 'sell' ? order.quantity : undefined,
    });

    if (res.ok && res.nextState && res.transaction) {
      current = res.nextState;
      filledOrders.push({ order, transaction: res.transaction });
    }
  }

  return { nextState: current, filledOrders };
}
