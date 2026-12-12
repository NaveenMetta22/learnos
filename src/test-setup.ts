// Node 25 ships its own `localStorage`, and without a --localstorage-file it is a broken stub that shadows jsdom's.
// When the global one cannot clear(), replace it with a plain in-memory Storage so every test file gets a working one.
if (typeof globalThis.localStorage === 'undefined' || typeof globalThis.localStorage.clear !== 'function') {
  const m = new Map<string, string>()
  const store = {
    getItem: (k: string) => m.get(String(k)) ?? null,
    setItem: (k: string, v: string) => void m.set(String(k), String(v)),
    removeItem: (k: string) => void m.delete(String(k)),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true })
}
