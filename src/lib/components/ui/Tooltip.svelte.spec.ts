import { page, userEvent } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TooltipWrapper from './__tests__/TooltipWrapper.svelte';
import TooltipDialogWrapper from './__tests__/TooltipDialogWrapper.svelte';

const trigger = () => page.getByRole('button', { name: 'Trigger' });
const tooltipEl = () => document.querySelector<HTMLElement>('[role="tooltip"]');

describe('Tooltip', () => {
  it('shows the tooltip in the top layer while the trigger is hovered', async () => {
    await render(TooltipWrapper, { text: 'Delete' });
    await expect.element(trigger()).toBeVisible();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();

    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toMatchTextContent('Delete');
    expect(tooltipEl()!.matches(':popover-open')).toBe(true);

    await userEvent.unhover(trigger().element());
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows the tooltip while the trigger has keyboard focus', async () => {
    await render(TooltipWrapper, { text: 'Delete' });
    // A key press first, so that the focus counts as keyboard focus (`:focus-visible`).
    await userEvent.keyboard('{Shift}');
    (trigger().element() as HTMLElement).focus();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    (trigger().element() as HTMLElement).blur();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows no tooltip for focus that does not come from the keyboard', async () => {
    // A click opens the modal (like a menu item), which then focuses the trigger.
    const opener = document.createElement('button');
    opener.textContent = 'Open';
    document.body.prepend(opener);
    await userEvent.click(opener);
    opener.remove();
    await render(TooltipDialogWrapper, { text: 'Delete' });
    await expect.element(trigger()).toHaveFocus();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('hides the tooltip on click, e.g. when the trigger opens a menu below it', async () => {
    await render(TooltipWrapper, { text: 'Delete' });
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    await trigger().click();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows the tooltip of a disabled trigger', async () => {
    await render(TooltipWrapper, { text: 'Delete', disabled: true });
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
  });

  it('wraps long text', async () => {
    await render(TooltipWrapper, { text: 'Compressed size of this column '.repeat(5) });
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    expect(tooltipEl()!.getBoundingClientRect().width).toBeLessThanOrEqual(320);
  });

  it('hides the tooltip on Escape', async () => {
    await render(TooltipWrapper, { text: 'Delete' });
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  });

  it('renders no tooltip without text', async () => {
    await render(TooltipWrapper, {});
    await trigger().hover();
    expect(tooltipEl()).toBeNull();
  });

  it('places the tooltip on the requested side and flips it at the viewport edge', async () => {
    await render(TooltipWrapper, { text: 'Delete', orientation: 'up' });
    const button = trigger().element() as HTMLElement;

    button.style.cssText = 'position:fixed;left:200px;top:300px';
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    let t = tooltipEl()!.getBoundingClientRect();
    let b = button.getBoundingClientRect();
    expect(t.bottom).toBeLessThanOrEqual(b.top);
    expect(Math.abs(t.left + t.width / 2 - (b.left + b.width / 2))).toBeLessThan(1);

    // Not enough room above: it goes below instead.
    await userEvent.unhover(button);
    button.style.top = '0px';
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    t = tooltipEl()!.getBoundingClientRect();
    b = button.getBoundingClientRect();
    expect(t.top).toBeGreaterThanOrEqual(b.bottom);
  });

  it('keeps an anchor name the trigger already has', async () => {
    await render(TooltipWrapper, { text: 'Delete' });
    const button = trigger().element() as HTMLElement;
    button.style.setProperty('anchor-name', '--menu');
    await trigger().hover();
    expect(button.style.getPropertyValue('anchor-name')).toMatch(/^--menu, --tooltip-/);
  });

  it('shows the tooltip above an open modal', async () => {
    await render(TooltipDialogWrapper, { text: 'Delete' });
    await trigger().hover();
    await expect.element(page.getByRole('tooltip')).toBeVisible();
    // Shown after the dialog, so it is stacked above it in the top layer, and as part of the
    // dialog it is not made inert by it.
    expect(document.querySelector('dialog')!.contains(tooltipEl())).toBe(true);
    expect(tooltipEl()!.matches(':popover-open')).toBe(true);
  });
});
