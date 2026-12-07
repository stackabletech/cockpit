import { describe, expect, it } from 'vitest';
import { ConnectionSchema } from './validation.js';

function urlErrors(connectionUrl: string): string[] {
  const result = ConnectionSchema.safeParse({ connectionUrl });
  if (result.success) return [];
  return result.error.issues
    .filter((issue) => issue.path[0] === 'connectionUrl')
    .map((issue) => issue.message);
}

describe('ConnectionSchema connectionUrl', () => {
  it('accepts a URL without credentials', () => {
    expect(urlErrors('https://trino.example.com:8443')).toEqual([]);
  });

  it.each(['https://user:secret@trino.example.com', 'https://user@trino.example.com'])(
    'rejects credentials in %s',
    (url) => {
      expect(urlErrors(url)).toEqual([
        'Enter credentials under Basic authentication, not in the URL.'
      ]);
    }
  );

  it('reports only the format error for an invalid URL', () => {
    expect(urlErrors('not a url')).toEqual([
      'Enter a valid URL, e.g. https://trino.example.com:8443.'
    ]);
  });
});
