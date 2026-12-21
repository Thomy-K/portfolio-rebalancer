import type { PortfolioValuation } from '../domain/valuation.js';
import type { RebalancePlan } from './rebalance-plan.js';
import type { ResolvedRebalanceOptions } from './rebalance-options.js';

/**
 * A way of turning a priced portfolio into a plan (Strategy pattern).
 *
 * The default, `TargetWeightRebalancer`, trades straight to the target
 * weights. Other policies plug in here without touching Portfolio: rebalancing
 * only to the edge of the tolerance band, cash-flow-only rebalancing (invest
 * deposits without selling), tax-aware selling that prefers losing lots, …
 */
export interface RebalanceStrategy {
  plan(valuation: PortfolioValuation, options: ResolvedRebalanceOptions): RebalancePlan;
}
