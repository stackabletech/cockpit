import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { faker } from '@faker-js/faker';
import TimestampDisplay from './TimestampDisplay.svelte';

describe('TimestampDisplay', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('absolute mode (relative=false)', () => {
    it('should render a formatted date', async () => {
      const date = new Date(2026, 4, 13); // 13 May 2026
      await render(TimestampDisplay, { date });

      await expect.element(page.getByText(/May.*13.*2026|13.*May.*2026/)).toBeInTheDocument();
    });

    it('should accept an ISO string', async () => {
      const date = '2025-01-15T10:30:00Z';
      await render(TimestampDisplay, { date });

      await expect.element(page.getByText(/Jan.*15.*2025|15.*Jan.*2025/)).toBeInTheDocument();
    });

    it('should have a tooltip with full timestamp', async () => {
      const date = new Date(2026, 4, 13, 14, 30);
      await render(TimestampDisplay, { date });

      await userEvent.hover(document.querySelector('time')!);
      await expect.element(page.getByRole('tooltip')).toMatchTextContent(/14:30|2:30/);
    });
  });

  describe('accessibility', () => {
    it('gives screen readers the full timestamp and a machine-readable date', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 14, 0, 0));
      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^2h ago, /)).toBeInTheDocument();
      const time = document.querySelector('time')!;
      expect(time.dateTime).toBe(date.toISOString());
      expect(time.querySelector('.sr-only')?.textContent).toMatch(/Jan.*2026.*12:00|12:00.*2026/);
    });
  });

  describe('relative mode (relative=true)', () => {
    it('should show "just now" for less than 1 minute ago', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 12, 0, 30));

      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^just now, /)).toBeInTheDocument();
    });

    it('should show minutes ago', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 12, 5, 0));

      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^5m ago, /)).toBeInTheDocument();
    });

    it('should show hours ago', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 15, 0, 0));

      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^3h ago, /)).toBeInTheDocument();
    });

    it('should show days ago', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 8, 12, 0, 0));

      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^7d ago, /)).toBeInTheDocument();
    });

    it('should show months ago', async () => {
      // 91 days ago guarantees Math.floor(91/30) = 3
      const date = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^3mo ago, /)).toBeInTheDocument();
    });

    it('should show years ago', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2028, 0, 1, 12, 0, 0));

      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^2y ago, /)).toBeInTheDocument();
    });

    it('should handle boundary at exactly 60 minutes', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 13, 0, 0));

      const date = new Date(2026, 0, 1, 12, 0, 0);
      await render(TimestampDisplay, { date, relative: true });

      await expect.element(page.getByText(/^1h ago, /)).toBeInTheDocument();
    });
  });

  describe('tooltip position', () => {
    it('places the tooltip on the requested side', async () => {
      await render(TimestampDisplay, { date: new Date(), relative: true, tooltip: 'down' });

      const label = page.getByText(/^just now, /);
      await label.hover();
      await expect.element(page.getByRole('tooltip')).toBeVisible();
      const tooltip = page.getByRole('tooltip').element().getBoundingClientRect();
      expect(tooltip.top).toBeGreaterThanOrEqual(label.element().getBoundingClientRect().bottom);
    });
  });

  describe('edge cases with faker', () => {
    it('should handle random past dates', async () => {
      const date = faker.date.past({ years: 5 });
      await render(TimestampDisplay, { date });

      const el = page.getByText(/.+/);
      await expect.element(el).toBeInTheDocument();
    });

    it('should handle ISO string input from faker', async () => {
      const date = faker.date.recent().toISOString();
      await render(TimestampDisplay, { date, relative: true });

      const el = page.getByText(/.+/);
      await expect.element(el).toBeInTheDocument();
    });
  });
});
