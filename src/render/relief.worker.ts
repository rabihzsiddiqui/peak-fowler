import { relief, type ReliefKind } from './relief';

// Makes one surface's pictures away from the page, which goes on loading meanwhile.
addEventListener('message', ({ data: [kind, size] }: MessageEvent<[ReliefKind, number]>) => {
  const made = relief(kind, size);
  postMessage(made, { transfer: [made.colour.buffer, made.normal.buffer, made.detail.buffer] });
});
