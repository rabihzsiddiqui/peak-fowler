import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from '../public/manifest.webmanifest?raw';

const HOME = 'https://game.test/', SOUND = `${HOME}assets/hit-a1.wav`;

describe('the manifest', () => {
  const { icons, screenshots } = JSON.parse(manifest) as Record<'icons' | 'screenshots', { src: string; sizes: string }[]>;

  it.each([...icons, ...screenshots])('has $src in the size it says', async ({ src, sizes }) => {
    const { width, height } = await sharp(`public/${src}`).metadata();
    expect(`${width}x${height}`).toBe(sizes);
  });
});

describe('the service worker', () => {
  let stores: Map<string, Map<string, Response>>;
  let network: ReturnType<typeof vi.fn<(asked: string | { url: string }) => Promise<Response>>>;
  let open: number; // how many pages show the game
  const skipWaiting = vi.fn(async () => {});
  let on: Record<string, (e: object) => void>;

  const addressOf = (asked: string | { url: string }) => (typeof asked === 'string' ? asked : asked.url);
  const offline = () => network.mockRejectedValue(new TypeError('offline'));

  /** Loads the worker of one build, as the browser does with each new version. */
  async function load(build: string, files = ['assets/hit-a1.wav']): Promise<void> {
    vi.stubGlobal('BUILD', build);
    vi.stubGlobal('FILES', files);
    on = {};
    vi.resetModules();
    await import('../src/keeper.worker');
  }
  async function tell(event: 'install' | 'activate'): Promise<void> {
    let work: Promise<unknown> | undefined;
    on[event]!({ waitUntil: (all: Promise<unknown>) => (work = all) });
    await work;
  }
  /** What the worker answers, or nothing if it leaves the request to the browser. */
  async function ask(url: string, mode = 'cors', method = 'GET'): Promise<string | undefined> {
    let answer: Promise<Response> | undefined;
    on['fetch']!({ request: { url, mode, method }, respondWith: (given: Promise<Response>) => (answer = given) });
    return (await answer)?.text();
  }

  beforeEach(async () => {
    vi.useRealTimers();
    stores = new Map();
    open = 1;
    skipWaiting.mockClear();
    network = vi.fn(async (asked) => new Response(`online ${addressOf(asked)}`));
    const store = (name: string) => {
      const all = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, all);
      return { match: async (url: string) => all.get(url)?.clone(), put: async (url: string, answer: Response) => void all.set(url, answer) };
    };
    vi.stubGlobal('caches', {
      open: async (name: string) => store(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (url: string) => [...stores.values()].find((all) => all.has(url))?.get(url)?.clone(),
    });
    vi.stubGlobal('fetch', network);
    vi.stubGlobal('registration', { scope: HOME });
    vi.stubGlobal('clients', { matchAll: async () => Array(open).fill({}) });
    vi.stubGlobal('skipWaiting', skipWaiting);
    vi.stubGlobal('addEventListener', (type: string, listener: (e: object) => void) => (on[type] = listener));
    await load('one');
    await tell('install');
    await tell('activate');
  });

  it('starts the game without a connection', async () => {
    offline();
    expect(await ask(HOME, 'navigate')).toBe(`online ${HOME}`);
    expect(await ask(`${HOME}index.html?from=home`, 'navigate')).toBe(`online ${HOME}`);
    expect(await ask(SOUND)).toBe(`online ${SOUND}`);
  });

  it('opens the newest page when there is a connection', async () => {
    network.mockResolvedValue(new Response('newer'));
    expect(await ask(HOME, 'navigate')).toBe('newer');
  });

  it('opens the page it has when the server fails or takes too long', async () => {
    network.mockResolvedValueOnce(new Response('broken', { status: 500 }));
    expect(await ask(HOME, 'navigate')).toBe(`online ${HOME}`);
    vi.useFakeTimers();
    network.mockReturnValueOnce(new Promise(() => {}));
    const answer = ask(HOME, 'navigate');
    await vi.advanceTimersByTimeAsync(5000);
    expect(await answer).toBe(`online ${HOME}`);
  });

  it('leaves everything else to the browser', async () => {
    expect(await ask(`${HOME}font-license.txt`, 'navigate')).toBeUndefined();
    expect(await ask(`${HOME}assets/from-a-newer-version.wav`)).toBeUndefined();
    expect(await ask(SOUND, 'cors', 'POST')).toBeUndefined();
  });

  it('downloads only what changed for a new version, and clears the old one away', async () => {
    network.mockClear();
    await load('two', ['assets/hit-a1.wav', 'assets/new-b2.wav']);
    await tell('install');
    expect(network.mock.calls.map(([asked]) => addressOf(asked))).toEqual([`${HOME}assets/new-b2.wav`, HOME]);
    await tell('activate');
    expect([...stores.keys()]).toEqual(['peak-fowler-two']);
  });

  it('takes over at once from a single page, and waits when more are open', async () => {
    expect(skipWaiting).toHaveBeenCalledTimes(1);
    open = 2;
    await load('two');
    await tell('install');
    expect(skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('does not install half a game', async () => {
    await load('two', ['assets/gone.wav']);
    network.mockResolvedValue(new Response('', { status: 404 }));
    await expect(tell('install')).rejects.toThrow('404');
  });
});
