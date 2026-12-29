export type Child = Node | string | false | null | undefined;
export type Props = Record<string, unknown>;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in e && !k.includes('-')) (e as unknown as Props)[k] = v; else e.setAttribute(k, String(v));
  e.append(...kids.filter((c): c is Node | string => !!c || c === '')); return e;
}
