export type Row = { id: string; createdAt: number; hidden?: boolean };
export type Cursor = Pick<Row, "createdAt" | "id">;

export function page(rows: Row[], limit: number, after?: Cursor) {
  const items = rows
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter(row => !after || row.createdAt < after.createdAt)
    .slice(0, limit);
  return { items, next: items.at(-1) ?? null };
}
