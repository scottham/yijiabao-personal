// Code and name are rendered separately. Only supplemental columns are user preferences.
export const quoteColumns = {
  mwCols: {
    core: ['price', 'premium', 'delta'],
    extra: ['nav', 'avg20', 'pct1y', 'spread'],
  },
  mwPriceCols: {
    core: ['price', 'prevClose', 'delta'],
    extra: ['avg20'],
  },
  tbCols: {
    core: ['close', 'nav', 'rate', 'delta', 'date'],
    extra: ['fav', 'market', 'benchmark', 'avg20', 'pct1y', 'zscore', 'spread', 'spark'],
  },
  tbPriceCols: {
    core: ['close', 'prevClose', 'delta', 'date'],
    extra: ['fav', 'market', 'benchmark', 'avg20', 'spark'],
  },
}

export type QuoteTable = keyof typeof quoteColumns

export function visibleColumns(table: QuoteTable, selected: string[]) {
  const { core, extra } = quoteColumns[table]
  return [...core, ...extra.filter((key) => selected.includes(key))]
}
