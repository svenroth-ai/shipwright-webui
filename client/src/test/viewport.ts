/*
 * installViewport — a matchMedia stub that answers min-width / max-width /
 * pointer queries (and height / orientation when given) for a given viewport. Returns a restore function.
 */
export function installViewport({ width, touch = false, height }: { width: number; touch?: boolean; height?: number }): () => void {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => {
    const parts = query.split(" and ");
    const matches = parts.every((part) => {
      const min = /min-width:\s*(\d+)px/.exec(part);
      if (min) return width >= Number(min[1]);
      const max = /max-width:\s*(\d+)px/.exec(part);
      if (max) return width <= Number(max[1]);
      if (part.includes("pointer: coarse")) return touch;
      // Height and orientation answer only when a height is given.
      const minHeight = /min-height:\s*(\d+)px/.exec(part);
      if (minHeight) return height !== undefined && height >= Number(minHeight[1]);
      if (part.includes("orientation: landscape")) return height !== undefined && width > height;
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
