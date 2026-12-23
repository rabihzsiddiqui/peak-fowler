/** Adds an SVG element inside another. */
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, className: string, parent: Element, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (className) el.setAttribute('class', className);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  parent.append(el);
  return el;
}

/** Shortens a number for use in a path. */
export const n = (value: number) => value.toFixed(2);
