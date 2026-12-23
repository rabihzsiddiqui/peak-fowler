/** A fixed sequence of random-looking numbers, so the world looks the same every time. */
export function scatter(seed: number): () => number {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}
