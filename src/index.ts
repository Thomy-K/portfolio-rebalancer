/**
 * Portfolio rebalancing module.
 *
 * Domain (what a portfolio is):
 *   Ticker · Money · Weight · Stock · Position · TargetAllocation · Portfolio · PortfolioValuation
 * Rebalancing (what to do about it):
 *   RebalanceOptions · RebalanceStrategy · TargetWeightRebalancer · RebalancePlan · Trade
 */
export { Decimal, type DecimalLike } from './shared/decimal.js';
export * from './shared/errors.js';

export { Ticker } from './domain/ticker.js';
export { Currency, Money } from './domain/money.js';
export { Weight } from './domain/weight.js';
export { type Stock, type PriceSource, MarketStock, InMemoryPriceSource } from './domain/stock.js';
export { Position } from './domain/position.js';
export { type AllocationTarget, TargetAllocation } from './domain/target-allocation.js';
export { type AssetValuation, PortfolioValuation } from './domain/valuation.js';
export { type PortfolioProps, Portfolio } from './domain/portfolio.js';

export {
  LotSize,
  type RebalanceOptions,
  type ResolvedRebalanceOptions,
} from './rebalancing/rebalance-options.js';
export { type RebalanceStrategy } from './rebalancing/rebalance-strategy.js';
export { TargetWeightRebalancer } from './rebalancing/target-weight-rebalancer.js';
export { type PlannedAllocation, type RebalanceStatus, RebalancePlan } from './rebalancing/rebalance-plan.js';
export { type TradeSide, Trade } from './rebalancing/trade.js';
