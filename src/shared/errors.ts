/**
 * Every failure the module raises on purpose is a `PortfolioError` with a stable,
 * machine-readable `code`. Callers (an API layer, a UI) can switch on the code
 * instead of parsing messages, and `instanceof` still works for each subclass.
 *
 * Validation happens at construction time ("parse, don't validate"): once a Money,
 * Weight, Position or TargetAllocation exists, it is valid, so the rebalancing
 * algorithm never has to re-check its inputs.
 */
export abstract class PortfolioError extends Error {
  abstract readonly code: string;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class InvalidTickerError extends PortfolioError {
  readonly code = 'INVALID_TICKER';
}

export class InvalidAmountError extends PortfolioError {
  readonly code = 'INVALID_AMOUNT';
}

export class CurrencyMismatchError extends PortfolioError {
  readonly code = 'CURRENCY_MISMATCH';
}

export class InvalidWeightError extends PortfolioError {
  readonly code = 'INVALID_WEIGHT';
}

export class InvalidAllocationError extends PortfolioError {
  readonly code = 'INVALID_ALLOCATION';
}

export class InvalidPositionError extends PortfolioError {
  readonly code = 'INVALID_POSITION';
}

export class PriceUnavailableError extends PortfolioError {
  readonly code = 'PRICE_UNAVAILABLE';
}

export class InvalidPriceError extends PortfolioError {
  readonly code = 'INVALID_PRICE';
}

export class InvalidRebalanceOptionsError extends PortfolioError {
  readonly code = 'INVALID_REBALANCE_OPTIONS';
}

export class InvalidPlanError extends PortfolioError {
  readonly code = 'INVALID_PLAN';
}
