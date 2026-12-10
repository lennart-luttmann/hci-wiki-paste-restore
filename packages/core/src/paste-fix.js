/**
 * Restores pasting into the wiki's editor textarea.
 * Bug analysis, design rationale and limits: see AGENTS.md.
 */
(() => {
  'use strict';

  if (window.__hciWikiPasteRestoreInstalled) return;
  window.__hciWikiPasteRestoreInstalled = true;

  /** The wiki's editor textarea. */
  const TARGET_SELECTOR = '#wiki__text';

  /** `beforeinput` input types that belong to a paste. */
  const PASTE_INPUT_TYPES = ['insertFromPaste', 'insertFromPasteAsQuotation'];

  const isEditor = (node) => node instanceof Element && node.matches(TARGET_SELECTOR);

  /** Plain text carried by a `paste` or paste-`beforeinput` event, if readable. */
  function pastedText(event) {
    try {
      const text =
        event.clipboardData?.getData('text/plain') ?? event.dataTransfer?.getData('text/plain');
      if (text) return text;
    } catch {
      // Clipboard not readable from this event; fall back to `data`.
    }
    return event.data || '';
  }

  /** Last-resort insertion, reached only when another listener cancelled the paste. */
  function insertText(el, text) {
    // Deprecated in Chromium, but the only scripted insertion that stays a
    // single native undo step. `setRangeText` below is the non-undoable fallback.
    try {
      if (document.execCommand('insertText', false, text)) return;
    } catch {
      // Unavailable or disabled; use the fallback.
    }

    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    el.setRangeText(text, start, end, 'end');
    el.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: text,
      }),
    );
  }

  /** Hides paste events from the guard without cancelling the default action. */
  function shield(event) {
    if (event.type === 'beforeinput' && !PASTE_INPUT_TYPES.includes(event.inputType)) return;

    const el = event.target;
    if (!isEditor(el)) return;

    if (event.defaultPrevented) {
      // Someone ran before us and cancelled the paste; insert it ourselves.
      const text = pastedText(event);
      if (text) insertText(el, text);
      return;
    }

    // No preventDefault(): the native paste proceeds, with native undo.
    event.stopImmediatePropagation();
  }

  window.addEventListener('paste', shield, true);
  window.addEventListener('beforeinput', shield, true);

  console.debug('[hci-wiki-paste-restore] paste fix active for', TARGET_SELECTOR);
})();
