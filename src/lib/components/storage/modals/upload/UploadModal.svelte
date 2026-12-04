<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { beforeNavigate, goto } from '$app/navigation';
  import type { BeforeNavigate } from '@sveltejs/kit';
  import IconClose from 'virtual:icons/material-symbols/close';
  import IconDraft from 'virtual:icons/material-symbols/draft';
  import IconUpload from 'virtual:icons/material-symbols/upload';
  import IconWarning from 'virtual:icons/material-symbols/warning';
  import IconError from 'virtual:icons/material-symbols/error';
  import IconCheckCircle from 'virtual:icons/material-symbols/check-circle';
  import * as m from '$lib/paraglide/messages.js';
  import Modal from '$lib/components/ui/Modal.svelte';
  import { checkObjectExists, uploadFile } from '$lib/storage/upload.js';
  import { MAX_UPLOAD_FILE_SIZE } from '$lib/storage/multipart.js';
  import { StorageError } from '$lib/storage/errors.js';
  import { formatFileSize, keyToName } from '$lib/storage/utils.js';
  import { connectionStore } from '$lib/storage/connection-store.svelte.js';
  import { uploadConcurrency } from '$lib/client/config.js';
  import UploadDropzone from './UploadDropzone.svelte';
  import UploadEntryStatus from './UploadEntryStatus.svelte';
  import ConflictEntry from '../shared/ConflictEntry.svelte';
  import type { ConflictEntry as ConflictEntryType } from '../shared/conflict-types.js';
  import type { FileEntry, Phase } from './types.js';
  import type { Resolution, RenameState } from '../shared/conflict-types.js';
  import type { FilePair } from '$lib/storage/file-collection.js';

  interface Props {
    open: boolean;
    bucket: string;
    prefix: string;
    initialFiles?: FilePair[];
    /** Also called when an upload is cancelled after some files were uploaded. */
    onUploaded: () => void;
  }

  let { open = $bindable(false), bucket, prefix, initialFiles = [], onUploaded }: Props = $props();

  // ── State ──────────────────────────────────────────────────────────────────

  let phase = $state<Phase>('idle');
  let entries = $state<FileEntry[]>([]);

  let cancelRequested = $state(false);
  /** The conflict check failed, so nothing was uploaded. */
  let checkFailed = $state(false);
  const uid = $props.id();
  let uploadButton = $state<HTMLButtonElement>();
  /** Aborts the requests of the running upload. */
  let uploadAbort: AbortController | null = null;
  /** Leaving the page: refreshing the listing would navigate back to it. */
  let leaving = false;
  /** Asks before an upload is stopped by leaving the page or closing the modal. */
  let stopConfirmOpen = $state(false);
  let stopReason = $state<'leave' | 'close'>('close');
  let pendingLeave: BeforeNavigate | null = null;

  // Initialise on opening as well: the parent can mount this modal closed
  // before resetting its bound open state after a previous cancellation.
  $effect(() => {
    if (open) {
      untrack(() => {
        entries = makeEntries(initialFiles);
        phase = entries.length > 0 ? 'selected' : 'idle';
        cancelRequested = false;
        checkFailed = false;
      });
    } else {
      // Closing stops the flow whichever way the modal was closed (Cancel,
      // Escape, backdrop) and aborts the requests in flight.
      untrack(() => {
        if (phase === 'checking' || phase === 'uploading') {
          cancelRequested = true;
          uploadAbort?.abort();
        }
      });
      phase = 'idle';
      entries = [];
      checkFailed = false;
    }
  });

  // ── Derived ────────────────────────────────────────────────────────────────

  const conflictEntries = $derived(entries.filter((e) => e.conflict));
  const hasUnresolved = $derived(conflictEntries.some((e) => e.resolution === null));
  // All rename entries must be explicitly confirmed (renameState === 'ok') before uploading.
  const hasUnconfirmedRename = $derived(
    entries.some((e) => e.resolution === 'rename' && e.renameState !== 'ok')
  );
  const canProceed = $derived(!hasUnresolved && !hasUnconfirmedRename);

  const totalSize = $derived(entries.reduce((sum, e) => sum + e.file.size, 0));
  const uploadedCount = $derived(entries.filter((e) => e.status === 'done').length);
  const skippedCount = $derived(entries.filter((e) => e.status === 'skipped').length);
  const errorCount = $derived(entries.filter((e) => e.status === 'error').length);
  const outcome = $derived<'complete' | 'partial' | 'failed'>(
    errorCount === 0 ? 'complete' : uploadedCount === 0 ? 'failed' : 'partial'
  );

  // ── Key helpers ────────────────────────────────────────────────────────────

  function buildTargetKey(relativePath: string): string {
    return prefix ? `${prefix}${relativePath}` : relativePath;
  }

  /**
   * Compute the final object key for an entry at upload time.
   * For renamed entries, replaces only the filename segment, preserving any
   * directory prefix within the key.
   */
  function resolvedKey(entry: FileEntry): string {
    if (entry.resolution !== 'rename') return entry.targetKey;
    const slash = entry.targetKey.lastIndexOf('/');
    const dir = slash >= 0 ? entry.targetKey.slice(0, slash + 1) : '';
    return dir + entry.customName.trim();
  }

  // ── Entry construction ─────────────────────────────────────────────────────

  function makeEntries(pairs: { file: File; relativePath: string }[]): FileEntry[] {
    return pairs.map(({ file, relativePath }) => ({
      id: crypto.randomUUID(),
      file,
      displayPath: relativePath,
      targetKey: buildTargetKey(relativePath),
      conflict: false,
      resolution: null,
      customName: file.name,
      renameState: 'idle',
      status: 'pending',
      progress: 0
    }));
  }

  // ── File selection (from UploadDropzone) ───────────────────────────────────

  function handleFilesSelected(pairs: { file: File; relativePath: string }[]) {
    entries = makeEntries(pairs);
    checkFailed = false;
    phase = 'selected';
  }

  // ── Upload flow ────────────────────────────────────────────────────────────

  async function startUploadFlow() {
    if (phase !== 'selected') return;
    cancelRequested = false;
    checkFailed = false;
    phase = 'checking';

    const connHeader = connectionStore.activeConnectionId ?? '';

    const results: { id: string; conflict: boolean }[] = [];
    try {
      for (let i = 0; i < entries.length; i += uploadConcurrency) {
        if (cancelRequested) {
          phase = 'idle';
          entries = [];
          return;
        }
        const batch = entries.slice(i, i + uploadConcurrency);
        const batchResults = await Promise.all(
          batch.map(async (e) => ({
            id: e.id,
            conflict: await checkObjectExists(bucket, e.targetKey, connHeader)
          }))
        );
        results.push(...batchResults);
      }
    } catch {
      // An unknown result must not count as "no conflict", or the upload could
      // silently overwrite. Upload nothing and let the user retry.
      if (cancelRequested) {
        phase = 'idle';
        entries = [];
        return;
      }
      await showCheckFailed();
      return;
    }

    if (cancelRequested) {
      phase = 'idle';
      entries = [];
      return;
    }
    // Every entry needs a result; a missing one must not default to "no conflict".
    if (results.length !== entries.length) {
      await showCheckFailed();
      return;
    }

    const conflictMap = new Map(results.map((r) => [r.id, r.conflict]));
    entries = entries.map((e) => ({
      ...e,
      conflict: conflictMap.get(e.id) ?? false,
      // Non-conflicting files get a placeholder resolution so they proceed to upload.
      resolution: conflictMap.get(e.id) ? null : 'replace'
    }));

    if (entries.some((e) => e.conflict)) {
      phase = 'review';
    } else {
      await doUploadAll();
    }
  }

  /** Back to the selection with the error shown; focus Upload so the user can retry. */
  async function showCheckFailed() {
    checkFailed = true;
    phase = 'selected';
    await tick();
    uploadButton?.focus();
  }

  async function confirmAndUpload() {
    if (!canProceed) return;
    cancelRequested = false;
    await doUploadAll();
  }

  async function doUploadAll() {
    // Captured now: a cancel closes and unmounts the modal while requests are in flight.
    const notifyUploaded = onUploaded;
    let anyUploaded = false;
    phase = 'uploading';
    uploadAbort = new AbortController();

    // Mark skipped entries immediately.
    entries = entries.map((e) =>
      e.resolution === 'skip' ? { ...e, status: 'skipped' as const } : e
    );

    const toUpload = entries.filter((e) => e.status !== 'skipped');
    for (let i = 0; i < toUpload.length; i += uploadConcurrency) {
      if (cancelRequested) {
        const pending = new Set(toUpload.slice(i).map((e) => e.id));
        entries = entries.map((e) =>
          pending.has(e.id) ? { ...e, status: 'skipped' as const } : e
        );
        break;
      }
      const results = await Promise.all(
        toUpload.slice(i, i + uploadConcurrency).map(doUploadEntry)
      );
      if (results.includes(true)) anyUploaded = true;
    }

    if (!cancelRequested) {
      phase = 'complete';
    } else if (anyUploaded && !leaving) {
      // Cancelled part-way: there is no Done button to refresh the listing.
      notifyUploaded();
    }
  }

  /** Uploads one entry; resolves to whether it was uploaded. */
  async function doUploadEntry(entry: FileEntry): Promise<boolean> {
    const key = resolvedKey(entry);
    entries = entries.map((e) =>
      e.id === entry.id ? { ...e, status: 'uploading' as const, progress: 0 } : e
    );
    const connHeader = connectionStore.activeConnectionId ?? '';
    try {
      await uploadFile(
        bucket,
        key,
        entry.file,
        (pct) => {
          entries = entries.map((e) => (e.id === entry.id ? { ...e, progress: pct } : e));
        },
        connHeader,
        uploadAbort?.signal
      );
      entries = entries.map((e) =>
        e.id === entry.id ? { ...e, status: 'done' as const, progress: 100 } : e
      );
      return true;
    } catch (err) {
      const msg =
        err instanceof StorageError ? mapUploadError(err) : m.storage_upload_error_unknown();
      entries = entries.map((e) =>
        e.id === entry.id ? { ...e, status: 'error' as const, errorMessage: msg } : e
      );
      return false;
    }
  }

  // ── Bulk resolution ────────────────────────────────────────────────────────

  function skipAll() {
    entries = entries.map((e) =>
      e.conflict ? { ...e, resolution: 'skip', renameState: 'idle' } : e
    );
  }

  function replaceAll() {
    entries = entries.map((e) =>
      e.conflict ? { ...e, resolution: 'replace', renameState: 'idle' } : e
    );
  }

  // ── Resolution handlers ────────────────────────────────────────────────────

  function setResolution(id: string, res: Resolution) {
    entries = entries.map((e) =>
      e.id === id
        ? {
            ...e,
            resolution: res,
            renameState: res === 'rename' ? 'editing' : 'idle'
          }
        : e
    );
  }

  function setCustomName(id: string, name: string) {
    // Any edit resets the confirmation state so the user must re-confirm.
    entries = entries.map((e) =>
      e.id === id ? { ...e, customName: name, renameState: 'editing' as const } : e
    );
  }

  /**
   * Two-stage rename button handler:
   *   1st click (not in rename mode)  → enter edit mode
   *   2nd click (editing / conflict)  → check new name against bucket
   *   click when ok                   → re-enter edit mode
   */
  async function handleRenameButtonClick(id: string) {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return;
    if (entry.resolution !== 'rename') {
      setResolution(id, 'rename');
    } else if (entry.renameState === 'ok') {
      entries = entries.map((e) => (e.id === id ? { ...e, renameState: 'editing' as const } : e));
    } else if (entry.renameState === 'editing' || entry.renameState === 'conflict') {
      await checkRename(id);
    }
  }

  /** Check whether the renamed key already exists in the bucket. */
  async function checkRename(id: string) {
    const entry = entries.find((e) => e.id === id);
    if (!entry || entry.resolution !== 'rename') return;
    // Client-side guard: name must differ from original.
    const newName = entry.customName.trim();
    if (newName === '' || newName === entry.file.name) return;

    entries = entries.map((e) => (e.id === id ? { ...e, renameState: 'checking' as const } : e));
    const newKey = resolvedKey(entry);
    const connHeader = connectionStore.activeConnectionId ?? '';
    try {
      const exists = await checkObjectExists(bucket, newKey, connHeader);
      const nextState: RenameState = exists ? 'conflict' : 'ok';
      entries = entries.map((e) => (e.id === id ? { ...e, renameState: nextState } : e));
    } catch {
      // On network error fall back to editing so the user can retry.
      entries = entries.map((e) => (e.id === id ? { ...e, renameState: 'editing' as const } : e));
    }
  }

  // ── Done / cancel ──────────────────────────────────────────────────────────

  function handleDone() {
    const hasUploads = uploadedCount > 0;
    open = false;
    if (hasUploads) onUploaded();
  }

  function handleCancel() {
    // The close effect stops a running check or upload and resets the state.
    open = false;
  }

  // ── Closing during an upload ───────────────────────────────────────────────

  // The X, Escape and the backdrop close the modal by the way; ask before that
  // stops a running upload. The explicit Cancel button stops it right away.
  function confirmClose(): boolean {
    if (phase !== 'uploading') return true;
    stopReason = 'close';
    stopConfirmOpen = true;
    return false;
  }

  function handleCloseButton() {
    if (confirmClose()) handleCancel();
  }

  function stopUploadAndClose() {
    stopConfirmOpen = false;
    // The upload may have finished while the confirmation was open.
    if (phase === 'complete') handleDone();
    else open = false;
  }

  // ── Leaving during an upload ───────────────────────────────────────────────

  // Leaving the page stops the upload, so ask first. For closing the tab or
  // reloading, cancelling makes the browser show its own confirmation.
  beforeNavigate((navigation) => {
    if (phase !== 'uploading') return;
    navigation.cancel();
    if (navigation.type === 'leave' || !navigation.to) return;
    pendingLeave = navigation;
    stopReason = 'leave';
    stopConfirmOpen = true;
  });

  function continueUpload() {
    pendingLeave = null;
    stopConfirmOpen = false;
  }

  async function stopUploadAndLeave() {
    const navigation = pendingLeave;
    pendingLeave = null;
    stopConfirmOpen = false;
    leaving = true;
    open = false;
    // Closing resets the phase, so the navigation below is no longer held up.
    await tick();
    if (!navigation?.to) return;
    if (navigation.type === 'popstate' && navigation.delta) {
      history.go(navigation.delta);
    } else if (navigation.willUnload) {
      location.assign(navigation.to.url);
    } else {
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- URL of a navigation SvelteKit already resolved
      await goto(navigation.to.url);
    }
  }

  // ── Error mapping ──────────────────────────────────────────────────────────

  function mapUploadError(err: StorageError): string {
    switch (err.code) {
      case 'not_connected':
        return m.storage_upload_error_not_connected();
      case 'access_denied':
        return m.storage_upload_error_access_denied();
      case 'no_such_bucket':
        return m.storage_upload_error_no_such_bucket();
      case 'invalid_part':
        return m.storage_upload_error_invalid_part();
      case 'file_too_large':
        return m.storage_upload_error_file_too_large();
      case 'exceeds_upload_limit':
        return m.storage_upload_error_exceeds_upload_limit({
          // No fixed-width padding inside a sentence.
          size: formatFileSize(MAX_UPLOAD_FILE_SIZE, undefined, {})
        });
      case 'server_error':
        return m.storage_upload_error_server_error();
      default:
        return m.storage_upload_error_unknown();
    }
  }
</script>

<Modal bind:open closeguard={confirmClose}>
  <div class="modal-box w-full max-w-lg">
    <!-- Header -->
    <div class="mb-4 flex items-center justify-between">
      <h2 class="text-base-content text-lg font-semibold">
        {m.storage_upload_title()}
      </h2>
      <div class="tooltip tooltip-bottom" data-tip={m.storage_upload_close()}>
        <button
          class="btn btn-ghost btn-sm btn-square"
          onclick={handleCloseButton}
          aria-label={m.storage_upload_close()}
        >
          <IconClose class="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!-- Target prefix info -->
    {#if prefix}
      <p class="text-muted mb-3 truncate text-xs">
        {m.storage_upload_to_prefix({ prefix })}
      </p>
    {/if}

    <!-- ── idle: drag-and-drop zone ────────────────────────────────────── -->
    {#if phase === 'idle'}
      <UploadDropzone onFilesSelected={handleFilesSelected} />

      <!-- ── selected: file list preview ──────────────────────────────────── -->
    {:else if phase === 'selected'}
      <ul
        class="bg-base-200 divide-base-300 mb-3 max-h-64 divide-y overflow-y-auto rounded-lg"
        aria-label={entries.length === 1
          ? `1 ${m.storage_file()}`
          : `${entries.length} ${m.storage_files()}`}
      >
        {#each entries as entry (entry.id)}
          <li class="flex items-center gap-3 px-4 py-2.5">
            <IconDraft class="text-primary size-5 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-sm">{entry.displayPath}</span>
            <span class="text-muted shrink-0 text-xs">{formatFileSize(entry.file.size)}</span>
          </li>
        {/each}
      </ul>
      <p class="text-muted mb-4 text-xs">
        {entries.length === 1 ? `1 ${m.storage_file()}` : `${entries.length} ${m.storage_files()}`}
        &nbsp;&middot;&nbsp;{m.storage_upload_total_size({
          size: formatFileSize(totalSize)
        })}
      </p>
      {#if checkFailed}
        <div role="alert" class="alert alert-error mb-4 text-sm">
          <IconError class="size-5 shrink-0" aria-hidden="true" />
          <span>{m.storage_upload_check_error()}</span>
        </div>
      {/if}
      <div class="flex justify-end gap-2">
        <button class="btn btn-ghost btn-sm" onclick={handleCancel}>
          {m.storage_upload_overwrite_cancel()}
        </button>
        <button
          bind:this={uploadButton}
          class="btn btn-primary btn-sm gap-1"
          onclick={startUploadFlow}
        >
          <IconUpload class="size-4" aria-hidden="true" />
          {m.storage_upload_start()}
        </button>
      </div>

      <!-- ── checking ─────────────────────────────────────────────────────── -->
    {:else if phase === 'checking'}
      <div class="flex flex-col items-center justify-center gap-3 py-8" aria-live="polite">
        <span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
        <span class="text-muted text-sm">{m.storage_upload_checking()}</span>
        <button class="btn btn-ghost btn-sm mt-2" onclick={handleCancel}>
          {m.storage_upload_overwrite_cancel()}
        </button>
      </div>

      <!-- ── review: conflict resolution ──────────────────────────────────── -->
    {:else if phase === 'review'}
      <div class="mb-3 flex items-start gap-2">
        <IconWarning class="text-warning mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div>
          <p class="text-base-content font-semibold">{m.storage_upload_conflicts_title()}</p>
          <p class="text-muted mt-0.5 text-sm">{m.storage_upload_conflicts_desc()}</p>
        </div>
      </div>

      <div class="mb-2 flex justify-end gap-2">
        <button class="btn btn-ghost btn-xs" onclick={skipAll}>
          {m.storage_upload_skip_all()}
        </button>
        <button class="btn btn-ghost btn-xs" onclick={replaceAll}>
          {m.storage_upload_replace_all()}
        </button>
      </div>

      <ul
        class="border-base-300 mb-4 max-h-72 divide-y overflow-y-auto rounded-lg border"
        aria-label={m.storage_upload_conflicts_title()}
      >
        {#each conflictEntries as entry (entry.id)}
          {@const mappedEntry: ConflictEntryType = {
            id: entry.id,
            originalName: keyToName(entry.targetKey) || entry.file.name,
            conflict: entry.conflict,
            resolution: entry.resolution,
            customName: entry.customName,
            renameState: entry.renameState
          }}
          <ConflictEntry
            entry={mappedEntry}
            onSetResolution={(res) => setResolution(entry.id, res)}
            onSetCustomName={(name) => setCustomName(entry.id, name)}
            onRenameButtonClick={() => handleRenameButtonClick(entry.id)}
            onCheckRename={() => checkRename(entry.id)}
          />
        {/each}
      </ul>

      <div class="flex justify-end gap-2">
        <button class="btn btn-ghost btn-sm" onclick={handleCancel}>
          {m.storage_upload_overwrite_cancel()}
        </button>
        <button
          class="btn btn-primary btn-sm gap-1"
          onclick={confirmAndUpload}
          disabled={!canProceed}
          aria-disabled={!canProceed}
        >
          <IconUpload class="size-4" aria-hidden="true" />
          {m.storage_upload_start()}
        </button>
      </div>

      <!-- ── uploading ─────────────────────────────────────────────────────── -->
    {:else if phase === 'uploading'}
      <ul
        class="border-base-300 mb-3 max-h-72 divide-y overflow-y-auto rounded-lg border"
        aria-label={m.storage_upload_title()}
        aria-live="polite"
      >
        {#each entries as entry (entry.id)}
          <UploadEntryStatus {entry} />
        {/each}
      </ul>
      <div class="flex justify-end">
        <button class="btn btn-ghost btn-sm" onclick={handleCancel}>
          {m.storage_upload_overwrite_cancel()}
        </button>
      </div>

      <!-- ── complete ───────────────────────────────────────────────────────── -->
    {:else if phase === 'complete'}
      <div class="mb-4 flex items-center gap-3 py-2" role="status">
        {#if outcome === 'complete'}
          <IconCheckCircle class="text-success size-10 shrink-0" aria-hidden="true" />
        {:else if outcome === 'partial'}
          <IconWarning class="text-warning size-10 shrink-0" aria-hidden="true" />
        {:else}
          <IconError class="text-error size-10 shrink-0" aria-hidden="true" />
        {/if}
        <div>
          <p class="text-base-content font-semibold">
            {#if outcome === 'complete'}
              {m.storage_upload_complete_title()}
            {:else if outcome === 'partial'}
              {m.storage_upload_partial_title()}
            {:else}
              {m.storage_upload_failed_title()}
            {/if}
          </p>
          <p class="text-muted mt-0.5 text-sm">
            {m.storage_upload_complete_summary({
              uploaded: uploadedCount,
              skipped: skippedCount,
              failed: errorCount
            })}
          </p>
        </div>
      </div>

      {#if errorCount > 0}
        <ul
          class="bg-error/10 mb-4 max-h-40 overflow-y-auto rounded-lg px-3 py-2"
          aria-label={m.storage_upload_status_failed()}
        >
          {#each entries.filter((e) => e.status === 'error') as entry (entry.id)}
            {@const errName =
              entry.resolution === 'rename' && entry.customName.trim()
                ? entry.customName.trim()
                : keyToName(entry.targetKey) || entry.file.name}
            <li class="text-error py-1 text-xs">
              {errName}: {entry.errorMessage}
            </li>
          {/each}
        </ul>
      {/if}

      <div class="flex justify-end">
        <button class="btn btn-primary btn-sm" onclick={handleDone}>
          {m.storage_upload_done()}
        </button>
      </div>
    {/if}
  </div>
</Modal>

<Modal bind:open={stopConfirmOpen} aria-labelledby="{uid}-stop-title">
  <div class="modal-box max-w-sm">
    <h3 id="{uid}-stop-title" class="mb-3 flex items-center gap-2 text-lg font-bold">
      <IconWarning class="text-warning size-5 shrink-0" aria-hidden="true" />
      {m.storage_upload_leave_title()}
    </h3>
    <p class="text-base-content/80 text-sm">
      {stopReason === 'leave' ? m.storage_upload_leave_desc() : m.storage_upload_close_desc()}
    </p>
    <div class="modal-action mt-6">
      {#if stopReason === 'leave'}
        <button class="btn btn-ghost btn-sm" onclick={continueUpload}>
          {m.storage_upload_leave_stay()}
        </button>
        <button class="btn btn-error btn-sm" onclick={stopUploadAndLeave}>
          {m.storage_upload_leave_confirm()}
        </button>
      {:else}
        <button class="btn btn-ghost btn-sm" onclick={continueUpload}>
          {m.storage_upload_close_continue()}
        </button>
        <button class="btn btn-error btn-sm" onclick={stopUploadAndClose}>
          {m.storage_upload_close_confirm()}
        </button>
      {/if}
    </div>
  </div>
</Modal>
