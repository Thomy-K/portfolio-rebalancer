import { Decimal } from '../../../src/index.js';

/**
 * Parses a non-negative amount typed by a person: `12`, `12.5`, `.5`, `12.`, or
 * with thousands separators, `1,234.50`. Anything else (signs, exponents, a
 * decimal comma) is undefined, so the field can say what is wrong instead of
 * guessing. Empty text is undefined too; callers decide what empty means.
 */
const PLAIN = /^(\d+\.?\d*|\.\d+)$/;
const GROUPED = /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/;

export function parseAmount(raw: string): Decimal | undefined {
  const text = raw.trim();
  if (PLAIN.test(text)) return new Decimal(text.endsWith('.') ? text.slice(0, -1) : text);
  if (GROUPED.test(text)) return new Decimal(text.replaceAll(',', '').replace(/\.$/, ''));
  return undefined;
}

/** Empty means zero; anything else must parse. */
export function parseAmountOrZero(raw: string): Decimal | undefined {
  return raw.trim() === '' ? new Decimal(0) : parseAmount(raw);
}
