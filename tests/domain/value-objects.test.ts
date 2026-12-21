import { describe, expect, it } from 'vitest';
import {
  CurrencyMismatchError,
  Decimal,
  InMemoryPriceSource,
  InvalidAmountError,
  InvalidPositionError,
  InvalidRebalanceOptionsError,
  InvalidTickerError,
  InvalidWeightError,
  Money,
  Portfolio,
  PortfolioError,
  Position,
  TargetAllocation,
  Ticker,
  Weight,
} from '../../src/index.js';

describe('Ticker', () => {
  it.each([
    ['meta', 'META'],
    ['  aapl ', 'AAPL'],
    ['BRK.B', 'BRK.B'],
    ['0700', '0700'],
    ['RDS-A', 'RDS-A'],
  ])('normalises %j to %s', (raw, expected) => {
    expect(Ticker(raw)).toBe(expected);
  });

  it.each(['', '   ', 'ME TA', '.META', 'META.', 'A..B', 'ÄPPL', 'X'.repeat(16)])('rejects %j', (raw) => {
    expect(() => Ticker(raw)).toThrow(InvalidTickerError);
  });
});

describe('Money', () => {
  it('adds decimal fractions exactly, unlike floating point', () => {
    expect(Money.of(0.1, 'USD').plus(Money.of(0.2, 'USD')).equals(Money.of('0.3', 'USD'))).toBe(true);
  });

  it('normalises the currency code and refuses invalid ones', () => {
    expect(Money.of(1, 'usd').currency).toBe('USD');
    expect(() => Money.of(1, 'US')).toThrow(InvalidAmountError);
    expect(() => Money.of(1, 'DOLLARS')).toThrow(InvalidAmountError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 'abc', '', 'Infinity'])('refuses the amount %j', (amount) => {
    expect(() => Money.of(amount, 'USD')).toThrow(InvalidAmountError);
  });

  it('never mixes currencies', () => {
    const error = captureError(() => Money.of(1, 'USD').plus(Money.of(1, 'EUR')));
    expect(error).toBeInstanceOf(CurrencyMismatchError);
    expect(error).toBeInstanceOf(PortfolioError);
    expect((error as PortfolioError).code).toBe('CURRENCY_MISMATCH');
  });

  it('computes ratios and refuses to divide by zero', () => {
    expect(Money.of(40, 'USD').ratioTo(Money.of(100, 'USD')).toString()).toBe('0.4');
    expect(() => Money.of(40, 'USD').ratioTo(Money.zero('USD'))).toThrow(InvalidAmountError);
  });

  it('compares and classifies amounts', () => {
    expect(Money.of(2, 'USD').compareTo(Money.of(1, 'USD'))).toBe(1);
    expect(Money.of(-1, 'USD').isNegative()).toBe(true);
    expect(Money.of(-0, 'USD').isZero()).toBe(true);
    expect(Money.of(-0, 'USD').isNegative()).toBe(false);
    expect(Money.of(3, 'USD').minus(Money.of(5, 'USD')).negated().equals(Money.of(2, 'USD'))).toBe(true);
    expect(() => Money.of(1, 'USD').times('x')).toThrow(InvalidAmountError);
  });

  it('formats for humans and keeps full precision in toString', () => {
    expect(Money.of('1234567.891', 'USD').format()).toBe('USD 1,234,567.89');
    expect(Money.of('-1234.5', 'USD').format()).toBe('-USD 1,234.50');
    expect(Money.of('-0.001', 'USD').format()).toBe('USD 0.00');
    expect(Money.of('1234.5678', 'USD').toString()).toBe('USD 1234.5678');
  });
});

describe('parsing amounts from strings', () => {
  const stock = new InMemoryPriceSource().setPrice('META', Money.of(1, 'USD')).stock('META');

  it.each(['0x10', '0b11', '0o17', '0x1p-1'])('refuses the non-decimal notation %j', (raw) => {
    expect(() => Money.of(raw, 'USD')).toThrow(InvalidAmountError);
    expect(() => Weight.percent(raw)).toThrow(InvalidWeightError);
    expect(() => Position.of(stock, raw)).toThrow(InvalidPositionError);
  });

  it.each(['1e3', '.5', '5.', '+5', '-5', '1E-7', '5', '5.5', '-.5e3'])('accepts the plain decimal %j', (raw) => {
    expect(() => Money.of(raw, 'USD')).not.toThrow();
  });

  it.each(['.', '5..5', '1e', ''])('refuses the malformed literal %j', (raw) => {
    expect(() => Money.of(raw, 'USD')).toThrow(InvalidAmountError);
  });

  it('refuses a huge malformed amount fast, without regex backtracking', () => {
    // A long digit run the pattern could split many ways once took seconds.
    const started = performance.now();
    expect(() => Money.of('1'.repeat(100_000) + 'x', 'USD')).toThrow(InvalidAmountError);
    expect(performance.now() - started).toBeLessThan(250);
  });

  it('refuses a hex lot size', () => {
    const portfolio = Portfolio.create({
      currency: 'USD',
      cash: Money.of(10, 'USD'),
      allocation: TargetAllocation.of([[stock, Weight.FULL]]),
    });
    expect(() => portfolio.rebalance({ lotSize: '0x1' })).toThrow(InvalidRebalanceOptionsError);
  });
});

describe('Weight', () => {
  it('is explicit about its unit', () => {
    expect(Weight.percent(40).equals(Weight.fraction('0.4'))).toBe(true);
    expect(Weight.percent('33.33').fraction.toString()).toBe('0.3333');
    expect(Weight.fraction(1).percent.toString()).toBe('100');
  });

  it.each([-1, 100.0001, Number.NaN, 'abc'])('refuses the percentage %j', (value) => {
    expect(() => Weight.percent(value)).toThrow(InvalidWeightError);
  });

  it.each([-0.01, 1.01, 'x'])('refuses the fraction %j', (value) => {
    expect(() => Weight.fraction(value)).toThrow(InvalidWeightError);
  });

  it('accepts both ends of the range and prints itself', () => {
    expect(Weight.percent(0).isZero()).toBe(true);
    expect(Weight.percent(100).equals(Weight.FULL)).toBe(true);
    expect(Weight.fraction(new Decimal(1).dividedBy(3)).toString()).toBe('33.33%');
  });

  it('treats a negative zero as zero, but still refuses real negatives', () => {
    expect(Weight.percent(-0).isZero()).toBe(true);
    expect(Weight.percent(new Decimal(-1).times(0)).isZero()).toBe(true);
    expect(Weight.fraction(new Decimal(0).negated()).isZero()).toBe(true);
    expect(() => Weight.percent('-0.0001')).toThrow(InvalidWeightError);
  });
});

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the action to throw');
}
