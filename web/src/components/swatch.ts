/**
 * One fixed colour per row position, used for the same stock in the table and
 * the chart. Mid-tone chart inks, distinct from the sell / buy colours, all at
 * least 3:1 against the white ground.
 */
const SWATCHES = ['#2E5E8C', '#B26B00', '#6B4C9A', '#137C72', '#9C4F2B', '#46713A', '#8A3F6E', '#4F6B7D'];

export function swatch(index: number): string {
  return SWATCHES[index % SWATCHES.length] ?? '#4F6B7D';
}
