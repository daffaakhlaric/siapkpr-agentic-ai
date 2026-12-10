// Cache hasil hitung berat untuk tampilan (skor sementara, skor total). Kuncinya objek state yang sama (WeakMap), jadi otomatis
// ikut hilang saat state diganti. Hanya untuk fungsi tampilan: JANGAN dipakai di engine (state di sana diubah langsung saat transisi).
export function memoByState<A extends unknown[], R>(fn: (state: any, ...a: A) => R, key: (...a: A) => string) {
  const cache = new WeakMap<object, Map<string, R>>();
  return (state: any, ...a: A): R => {
    if (!state || typeof state !== "object") return fn(state, ...a);
    let m = cache.get(state);
    if (!m) cache.set(state, (m = new Map()));
    const k = key(...a);
    if (m.has(k)) return m.get(k)!;
    const r = fn(state, ...a);
    if (m.size > 12) m.clear();
    m.set(k, r);
    return r;
  };
}
