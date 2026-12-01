import { error, isHttpError } from '@sveltejs/kit';
import type { StorageProvider } from './provider.js';

/** Rethrows `err` as a SvelteKit HTTP error; anything unrecognised becomes 502. */
function throwHttpError(err: unknown): never {
  // SvelteKit's HttpError doesn't extend Error; it has to be rethrown as is.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  if (isHttpError(err)) throw err;
  error(502, err instanceof Error ? err.message : 'Storage provider error');
}

/** Maps provider failures to consistent HTTP responses for request handlers. */
export function withStorageHttpErrors(raw: StorageProvider): StorageProvider {
  return new Proxy(raw, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          try {
            const result = value.apply(target, args);
            if (result instanceof Promise) {
              return result.catch(throwHttpError);
            }
            return result;
          } catch (err) {
            throwHttpError(err);
          }
        };
      }
      return value;
    }
  });
}
