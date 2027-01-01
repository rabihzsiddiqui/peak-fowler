export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function element(tag: string, text = '', className = ''): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}
