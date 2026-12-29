import type { CheckOptions } from 'archunit';

// ArchUnitTS declares its matcher on `jest.Matchers`, which Vitest no longer reads.
// Remove with archunit 2.6.2 or later, which declares it for Vitest too.
declare module 'vitest' {
  interface Matchers {
    toPassAsync(options?: CheckOptions): Promise<void>;
  }
}
