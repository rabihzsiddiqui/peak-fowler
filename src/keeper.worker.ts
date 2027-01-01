// The service worker. It keeps the whole game on the device, so that it starts quickly and also without a connection.
// Online, players always get the newest version: the page itself comes from the network whenever that answers in time,
// and every other file has a name that changes with what is in it. vite.config.ts builds this as sw.js.

/** Filled in by vite.config.ts: every file of this build, and a mark that differs from one build to the next. */
declare const FILES: string[];
declare const BUILD: string;
// TypeScript can't have the types of pages and of service workers in one project, so these are the few that are needed.
declare const registration: ServiceWorkerRegistration;
declare const clients: { matchAll(which: { includeUncontrolled: boolean }): Promise<unknown[]> };
declare function skipWaiting(): Promise<void>;
interface Lasting extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface Asked extends Lasting {
  readonly request: Request;
  respondWith(answer: Promise<Response>): void;
}

const MINE = 'peak-fowler-';
const CACHE = MINE + BUILD;
const PAGE = './';
const PATIENCE = 4000; // milliseconds that the network gets to answer, if the game is already here

const here = (path: string) => new URL(path, registration.scope).href;
const files = new Set(FILES.map(here));
const pages = new Set([here(PAGE), here('index.html')]);

/** Keeps everything, or fails and is tried again on the next visit. Files that an earlier version had aren't downloaded again. */
async function keep(): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all([...files].map(async (file) => {
    const answer = (await caches.match(file)) ?? (await fetch(file));
    if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
    await cache.put(file, answer);
  }));
  // Last, and never from an earlier version, as its name stays the same.
  const page = await fetch(here(PAGE), { cache: 'no-cache' });
  if (!page.ok || page.redirected) throw new Error(`The page: ${page.status}`);
  await cache.put(here(PAGE), page);
  // The one game that is open came from the network just now, so it is this version as well. With more of them, one may be
  // an older version in the middle of a match that still needs its files. Then this waits until they are all closed.
  if ((await clients.matchAll({ includeUncontrolled: true })).length <= 1) await skipWaiting();
}

async function tidy(): Promise<void> {
  for (const name of await caches.keys()) if (name.startsWith(MINE) && name !== CACHE) await caches.delete(name);
}

async function open(request: Request): Promise<Response> {
  const kept = await (await caches.open(CACHE)).match(here(PAGE));
  if (!kept) return fetch(request);
  const fresh = fetch(request).then((answer) => {
    // A page that moved still has to lead to its new place.
    return answer.ok || answer.type === 'opaqueredirect' ? answer : kept;
  }, () => kept);
  return Promise.race([fresh, new Promise<Response>((late) => setTimeout(late, PATIENCE, kept))]);
}

async function find(request: Request): Promise<Response> {
  return (await (await caches.open(CACHE)).match(request.url)) ?? fetch(request);
}

addEventListener('install', (e) => (e as Lasting).waitUntil(keep()));
addEventListener('activate', (e) => (e as Lasting).waitUntil(tidy()));
addEventListener('fetch', (e) => {
  const { request } = e as Asked, [address] = request.url.split(/[?#]/) as [string];
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    if (pages.has(address)) (e as Asked).respondWith(open(request));
  } else if (files.has(request.url)) (e as Asked).respondWith(find(request));
});

export {}; // so that TypeScript keeps the names in here to themselves
