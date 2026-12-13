export function cache<T>(load: (key: string) => Promise<T>) {
  const values = new Map<string, T>();
  return {
    async get(key: string): Promise<T> {
      if (values.has(key)) return values.get(key)!;
      const value = await load(key);
      values.set(key, value);
      return value;
    },
    invalidate(key: string) {
      values.delete(key);
    },
  };
}
