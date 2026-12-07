/*
 * installViewport — a matchMedia stub that answers min-width / max-width /
 * pointer queries for a given viewport. Returns a restore function.
 */
export function installViewport({ width, touch = false }: { width: number; touch?: boolean }): () => void {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => {
    const parts = query.split(" and ");
    const matches = parts.every((part) => {
      const min = /min-width:\s*(\d+)px/.exec(part);
      if (min) return width >= Number(min[1]);
      const max = /max-width:\s*(\d+)px/.exec(part);
      if (max) return width <= Number(max[1]);
      if (part.includes("pointer: coarse")) return touch;
      return false;
    });
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}
