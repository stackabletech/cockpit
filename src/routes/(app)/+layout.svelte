<script lang="ts">
  import { page } from '$app/state';
  import * as m from '$lib/paraglide/messages.js';
  import Sidebar from '$lib/components/layout/sidebar/Sidebar.svelte';
  import Header from '$lib/components/layout/header/Header.svelte';
  import ToastHost from '$lib/components/ToastHost.svelte';
  import SessionExpiredModal from '$lib/components/layout/SessionExpiredModal.svelte';
  import { bookmarksInDisplayOrder } from '$lib/dashboard/types';
  import { readStorage, writeStorage } from '$lib/client/local-storage';
  import { errorTitle } from '$lib/client/error-title';

  let { children, data } = $props();

  let sidebarCollapsed = $state(readStorage('sidebar_collapsed') === 'true');
  let mobileOpen = $state(false);

  $effect(() => {
    writeStorage('sidebar_collapsed', String(sidebarCollapsed));
  });

  // Routes name themselves through their load (`PageData.title`). An error page without
  // one, such as the 404 of the catch-all route, is titled after the error.
  const pageTitle = $derived(
    page.data.title?.() ?? (page.error ? errorTitle(page.status) : undefined)
  );

  let mainEl: HTMLElement | undefined = $state();

  // <main> is only focusable while the skip link has sent focus there. A
  // permanent tabindex would let every click inside the page focus <main>,
  // which takes focus away from body and disables the file browser shortcuts.
  function skipToMain(event: MouseEvent) {
    // Leave modified clicks (open in new tab/window) to the browser.
    if (!mainEl || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    mainEl.setAttribute('tabindex', '-1');
    mainEl.addEventListener('blur', () => mainEl?.removeAttribute('tabindex'), { once: true });
    mainEl.focus();
  }
</script>

<svelte:head>
  <title>{pageTitle ? `${pageTitle} | ${m.app_name()}` : m.app_name()}</title>
</svelte:head>

<div class="bg-base-100 flex h-dvh overflow-hidden">
  <!-- Bypass block (WCAG 2.4.1): first tab stop on every page. -->
  <a
    href="#main-content"
    onclick={skipToMain}
    class="
      btn btn-primary btn-sm sr-only
      focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-100
    "
  >
    {m.skip_to_content()}
  </a>

  <Sidebar
    bind:collapsed={sidebarCollapsed}
    bind:mobileOpen
    storageBrowserEnabled={data.storageBrowserEnabled}
    bookmarks={bookmarksInDisplayOrder(data.globalBookmarks, data.bookmarks)}
  />

  <div class="flex min-w-0 flex-1 flex-col">
    <Header
      title={pageTitle ?? m.app_name()}
      {mobileOpen}
      user={data.user}
      onToggleMobile={() => (mobileOpen = !mobileOpen)}
    />

    <!-- `isolate` keeps every z-index inside a page below the shell (see "Layering" in AGENTS.md). -->
    <main
      bind:this={mainEl}
      id="main-content"
      class="bg-base-200 isolate flex-1 overflow-auto p-(--page-gutter) focus:outline-none"
    >
      {@render children()}
    </main>
  </div>
</div>

<ToastHost />

<!-- Only signed-in users can lose their session; without OIDC there is none. -->
{#if data.user}
  <SessionExpiredModal />
{/if}
