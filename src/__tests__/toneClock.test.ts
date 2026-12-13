/**
 * The clock that releases notes and moves playback on.
 *
 * Tone.js runs it in a worker made from a blob URL. A Content-Security-Policy can forbid that,
 * and browsers then report an `error` event on the worker instead of throwing.
 */

const mockContext = { clockSource: 'worker' };
jest.mock('tone', () => {
  class Context {}
  return {
    Context,
    getContext: () => Object.setPrototypeOf(mockContext, Context.prototype),
    start: () => Promise.resolve(),
    PolySynth: class {
      volume = { value: 0 };
      toDestination(): this {
        return this;
      }
    },
  };
});

/** Stands in for the browser's Worker, which jsdom does not have. */
class BrowserWorker {
  onerror: ((event: Event) => void) | null = null;
}
class BlockedWorker extends BrowserWorker {
  constructor() {
    super();
    setTimeout(() => this.onerror?.(new Event('error')));
  }
}
class RefusedWorker {
  constructor() {
    throw new DOMException('Blocked', 'SecurityError');
  }
}

/** Loads the audio engine on a page with the given workers and returns Tone's clock source. */
const clockWith = async (Worker: unknown): Promise<string> => {
  Object.assign(globalThis, { Worker });
  const { initTone } = await import('@/engines/toneEngine');
  await initTone();
  await new Promise((resolve) => setTimeout(resolve));
  return mockContext.clockSource;
};

const { createObjectURL } = URL;
beforeEach(() => {
  jest.resetModules(); // the engine loads Tone.js once
  mockContext.clockSource = 'worker';
  URL.createObjectURL = () => 'blob:worker';
});
afterEach(() => {
  URL.createObjectURL = createObjectURL;
  Reflect.deleteProperty(globalThis, 'Worker');
});

test('a page that blocks workers from blob URLs gets a clock that runs on timeouts', async () => {
  expect(await clockWith(BlockedWorker)).toBe('timeout');
});

test('other pages keep the clock in a worker', async () => {
  expect(await clockWith(BrowserWorker)).toBe('worker');
});

test('where creating a worker throws, Tone.js falls back by itself and audio still loads', async () => {
  expect(await clockWith(RefusedWorker)).toBe('worker');
});

export {}; // a module, as the engine is only imported dynamically
