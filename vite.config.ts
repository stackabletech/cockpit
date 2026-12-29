import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { enhancedImages } from '@sveltejs/enhanced-img';
import { sveltekit } from '@sveltejs/kit/vite';
import Icons from 'unplugin-icons/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

export default defineConfig({
  plugins: [
    tailwindcss(),
    enhancedImages(),
    sveltekit(),
    Icons({ compiler: 'svelte' }),
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/lib/paraglide',
      strategy: ['cookie', 'preferredLanguage', 'baseLocale']
    })
  ],
  optimizeDeps: {
    include: ['@sveltejs/kit', 'svelte']
  },
  server: { allowedHosts: true },
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json', 'json-summary'],
      reportsDirectory: './coverage',
      // Without `include`, files that no test ever imports are silently omitted from the
      // report instead of showing as 0% — set it so untested modules are actually visible.
      include: ['src/**/*.{ts,svelte}'],
      exclude: [
        'src/**/*.d.ts',
        'src/lib/paraglide/**',
        'src/lib/editor/generated/**',
        'src/lib/server/migrations/**'
      ],
      // Ratchet: just below the current totals. Raise them when coverage goes up, never lower them.
      thresholds: { statements: 60, branches: 50, functions: 60, lines: 60 }
    },
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'client',
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [
              { browser: 'chromium', headless: true },
              // In parallel files Firefox moves focus between pages, so tests that rely on
              // focus (inline rename, focus-driven menus) fail at random.
              { browser: 'firefox', headless: true, fileParallelism: false }
            ],
            viewport: { width: 1280, height: 800 },
            // Vitest matches locators exactly by default
            locators: { exact: false }
          },
          include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
          exclude: ['src/lib/server/**', 'src/architecture-tests/**'],
          setupFiles: ['src/test/setup-client.ts']
        }
      },

      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/architecture-tests/**']
        }
      }
    ]
  }
});
