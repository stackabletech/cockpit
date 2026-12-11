import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sendWithProgress, UPLOAD_ABORTED } from './xhr-upload.js';

type Listener = (event: { loaded: number }) => void;

class FakeXhr {
  static last: FakeXhr;
  status = 0;
  responseText = '';
  headers: Record<string, string> = {};
  method = '';
  url = '';
  sent: unknown;
  private listeners: Record<string, Listener[]> = {};
  upload = {
    listeners: {} as Record<string, Listener[]>,
    addEventListener(type: string, listener: Listener) {
      (this.listeners[type] ??= []).push(listener);
    }
  };

  constructor() {
    FakeXhr.last = this;
  }
  addEventListener(type: string, listener: Listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.sent = body;
  }
  abort() {
    this.emit('abort');
  }
  emit(type: string) {
    for (const listener of this.listeners[type] ?? []) listener({ loaded: 0 });
    if (type !== 'progress') {
      for (const listener of this.listeners.loadend ?? []) listener({ loaded: 0 });
    }
  }
  respond(status: number, responseText = '') {
    this.status = status;
    this.responseText = responseText;
    this.emit('load');
  }
}

function send(signal?: AbortSignal, onProgress = vi.fn()) {
  return sendWithProgress({
    method: 'PUT',
    url: '/api/storage/upload/multipart/part?partNumber=1',
    body: new Blob(['data']),
    contentType: 'application/octet-stream',
    connectionId: 'conn-1',
    onProgress,
    signal
  });
}

describe('sendWithProgress', () => {
  beforeEach(() => vi.stubGlobal('XMLHttpRequest', FakeXhr));
  afterEach(() => vi.unstubAllGlobals());

  it('sends the body with its headers and resolves with the response', async () => {
    const onProgress = vi.fn();
    const result = send(undefined, onProgress);
    const xhr = FakeXhr.last;
    for (const listener of xhr.upload.listeners.progress) listener({ loaded: 2 });
    xhr.respond(200, '{"etag":"e"}');

    expect(await result).toBe('{"etag":"e"}');
    expect(xhr.method).toBe('PUT');
    expect(xhr.headers).toEqual({
      'Content-Type': 'application/octet-stream',
      'x-storage-connection-id': 'conn-1'
    });
    expect(onProgress).toHaveBeenCalledWith(2);
  });

  it.each([
    [502, 'Bad gateway page', 'server_error'],
    [403, '{"message":"denied"}', 'access_denied'],
    [409, '{"reason":"not-connected"}', 'not_connected']
  ])('maps status %i to %s', async (status, body, code) => {
    const result = send();
    FakeXhr.last.respond(status, body);
    await expect(result).rejects.toMatchObject({ code });
  });

  it('maps a network error to server_error', async () => {
    const result = send();
    FakeXhr.last.emit('error');
    await expect(result).rejects.toMatchObject({ code: 'server_error' });
  });

  it('rejects as aborted when the signal aborts', async () => {
    const controller = new AbortController();
    const result = send(controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ code: 'unknown', message: UPLOAD_ABORTED });
  });

  it('sends nothing when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const before = FakeXhr.last;

    await expect(send(controller.signal)).rejects.toMatchObject({ message: UPLOAD_ABORTED });
    expect(FakeXhr.last).toBe(before);
  });
});
