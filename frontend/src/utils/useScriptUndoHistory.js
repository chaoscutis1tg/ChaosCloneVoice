/**
 * ============================================================================
 * MODULE: utils/useScriptUndoHistory.js
 * Bộ Quản Lý Lịch Sử Hoàn Tác / Làm Lại Đa Cấp (80 bước • Ctrl+Z & Ctrl+Y)
 *   - Gom nhóm thông minh theo từng từ Tiếng Việt (Telex/VNI), dấu xuống dòng,
 *     quãng nghỉ gõ (>1.1s) và thao tác dán văn bản (Paste).
 *   - Ghi nhận nguyên khối (Atomic Snapshot) cho mọi công cụ 1-chạm của Phòng thu:
 *     Xóa chữ, Đạo diễn Cáo Chao AI, Chèn vai, Chèn thẻ diễn xuất, Chia vai,
 *     Chia đoạn, Nhập File, Tách lời Audio, Mở bản nháp & Lọc từ nhạy cảm.
 *   - Tự động khôi phục cả chế độ kịch bản (`scriptMode`) lẫn vị trí con trỏ.
 * ============================================================================
 */

import { useState, useRef, useCallback } from 'react';

const MAX_HISTORY_STEPS = 80;
const COALESCE_WINDOW_MS = 1100;

function computeDiffSlices(prevStr, nextStr) {
  const a = String(prevStr || '');
  const b = String(nextStr || '');
  const minLen = Math.min(a.length, b.length);
  let pLen = 0;
  while (pLen < minLen && a[pLen] === b[pLen]) {
    pLen += 1;
  }
  let sLen = 0;
  while (
    sLen < minLen - pLen &&
    a[a.length - 1 - sLen] === b[b.length - 1 - sLen]
  ) {
    sLen += 1;
  }
  return {
    prefixLen: pLen,
    deletedSlice: a.slice(pLen, a.length - sLen),
    insertedSlice: b.slice(pLen, b.length - sLen),
  };
}

export function useScriptUndoHistory(initialText = '', initialMode = 'single') {
  const textareaRef = useRef(null);
  const [text, setTextState] = useState(initialText);
  const [scriptMode, setScriptModeState] = useState(initialMode);
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });

  const stacksRef = useRef({ past: [], future: [] });
  const liveRef = useRef({
    text: initialText,
    scriptMode: initialMode,
    selStart: initialText.length,
    selEnd: initialText.length,
  });
  const editMetaRef = useRef({ ts: 0, kind: '' });

  const syncCounts = useCallback(() => {
    const p = stacksRef.current.past.length;
    const f = stacksRef.current.future.length;
    setHistoryCounts((prev) => (prev.past === p && prev.future === f ? prev : { past: p, future: f }));
  }, []);

  const recordSelection = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (typeof el.selectionStart === 'number') {
      liveRef.current.selStart = el.selectionStart;
      liveRef.current.selEnd =
        typeof el.selectionEnd === 'number' ? el.selectionEnd : el.selectionStart;
    }
  }, []);

  const setScriptMode = useCallback((nextModeOrUpdater) => {
    const curMode = liveRef.current.scriptMode;
    const resolved =
      typeof nextModeOrUpdater === 'function' ? nextModeOrUpdater(curMode) : nextModeOrUpdater;
    if (!resolved || resolved === curMode) return;
    liveRef.current.scriptMode = resolved;
    editMetaRef.current = { ts: 0, kind: '' };
    setScriptModeState(resolved);
  }, []);

  const hydrateInitialScript = useCallback((nextText, nextMode) => {
    const cleanText = typeof nextText === 'string' ? nextText : liveRef.current.text;
    const cleanMode = nextMode || liveRef.current.scriptMode;
    liveRef.current = {
      text: cleanText,
      scriptMode: cleanMode,
      selStart: cleanText.length,
      selEnd: cleanText.length,
    };
    stacksRef.current = { past: [], future: [] };
    editMetaRef.current = { ts: 0, kind: '' };
    setTextState(cleanText);
    setScriptModeState(cleanMode);
    setHistoryCounts({ past: 0, future: 0 });
  }, []);

  const commitScriptChange = useCallback(
    (nextTextOrUpdater, nextMode, nextCaretPos) => {
      const prev = liveRef.current;
      const resolvedText =
        typeof nextTextOrUpdater === 'function'
          ? nextTextOrUpdater(prev.text)
          : String(nextTextOrUpdater ?? '');
      const resolvedMode = nextMode || prev.scriptMode;

      if (resolvedText === prev.text && resolvedMode === prev.scriptMode) {
        return;
      }

      const el = textareaRef.current;
      const curSelStart =
        el && typeof el.selectionStart === 'number' ? el.selectionStart : prev.selStart;
      const curSelEnd =
        el && typeof el.selectionEnd === 'number' ? el.selectionEnd : prev.selEnd;

      stacksRef.current.past.push({
        text: prev.text,
        scriptMode: prev.scriptMode,
        selStart: curSelStart,
        selEnd: curSelEnd,
      });
      if (stacksRef.current.past.length > MAX_HISTORY_STEPS) {
        stacksRef.current.past.shift();
      }
      stacksRef.current.future = [];
      editMetaRef.current = { ts: 0, kind: 'atomic' };

      const targetCaret =
        typeof nextCaretPos === 'number' ? nextCaretPos : resolvedText.length;

      liveRef.current = {
        text: resolvedText,
        scriptMode: resolvedMode,
        selStart: targetCaret,
        selEnd: targetCaret,
      };

      setTextState(resolvedText);
      if (resolvedMode !== prev.scriptMode) {
        setScriptModeState(resolvedMode);
      }
      syncCounts();

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('chaostudio-vn-ime-reset'));
      }

      if (typeof nextCaretPos === 'number' && el) {
        requestAnimationFrame(() => {
          try {
            el.focus();
            el.setSelectionRange(nextCaretPos, nextCaretPos);
          } catch {
            // ignore
          }
        });
      }
    },
    [syncCounts]
  );

  const handleTextareaChange = useCallback(
    (e) => {
      const nextText = e.target.value;
      const prev = liveRef.current;
      if (nextText === prev.text) return;

      const now = Date.now();
      const { prefixLen, deletedSlice, insertedSlice } = computeDiffSlices(prev.text, nextText);
      const isPureDelete = insertedSlice.length === 0 && deletedSlice.length > 0;
      const isLargePasteOrCut = insertedSlice.length > 4 || deletedSlice.length > 4;
      const hasNewline = insertedSlice.includes('\n') || deletedSlice.includes('\n');
      const isNewWordAfterSpace =
        deletedSlice.length === 0 &&
        insertedSlice.length === 1 &&
        !/\s/.test(insertedSlice) &&
        prefixLen > 0 &&
        /\s/.test(prev.text[prefixLen - 1]);

      const nextKind = isPureDelete ? 'deleting' : 'typing';
      const meta = editMetaRef.current;
      const withinWindow = now - meta.ts <= COALESCE_WINDOW_MS;

      const shouldCoalesce =
        stacksRef.current.past.length > 0 &&
        withinWindow &&
        meta.kind === nextKind &&
        !isLargePasteOrCut &&
        !hasNewline &&
        !isNewWordAfterSpace;

      if (!shouldCoalesce) {
        stacksRef.current.past.push({
          text: prev.text,
          scriptMode: prev.scriptMode,
          selStart: prev.selStart,
          selEnd: prev.selEnd,
        });
        if (stacksRef.current.past.length > MAX_HISTORY_STEPS) {
          stacksRef.current.past.shift();
        }
      }
      stacksRef.current.future = [];
      editMetaRef.current = {
        ts: isLargePasteOrCut || hasNewline ? 0 : now,
        kind: isLargePasteOrCut || hasNewline ? 'paste' : nextKind,
      };

      const caretNow =
        typeof e.target.selectionStart === 'number'
          ? e.target.selectionStart
          : prefixLen + insertedSlice.length;
      const caretEndNow =
        typeof e.target.selectionEnd === 'number' ? e.target.selectionEnd : caretNow;

      liveRef.current = {
        text: nextText,
        scriptMode: prev.scriptMode,
        selStart: caretNow,
        selEnd: caretEndNow,
      };

      setTextState(nextText);
      syncCounts();
    },
    [syncCounts]
  );

  const undoScript = useCallback(() => {
    const { past, future } = stacksRef.current;
    if (past.length === 0) return false;

    const el = textareaRef.current;
    const cur = liveRef.current;
    const curSelStart =
      el && document.activeElement === el && typeof el.selectionStart === 'number'
        ? el.selectionStart
        : cur.selStart;
    const curSelEnd =
      el && document.activeElement === el && typeof el.selectionEnd === 'number'
        ? el.selectionEnd
        : cur.selEnd;

    const target = past.pop();
    future.push({
      text: cur.text,
      scriptMode: cur.scriptMode,
      selStart: curSelStart,
      selEnd: curSelEnd,
    });
    if (future.length > MAX_HISTORY_STEPS) {
      future.shift();
    }

    editMetaRef.current = { ts: 0, kind: '' };
    const nextStart = Math.min(target.selStart ?? target.text.length, target.text.length);
    const nextEnd = Math.min(target.selEnd ?? nextStart, target.text.length);

    liveRef.current = {
      text: target.text,
      scriptMode: target.scriptMode,
      selStart: nextStart,
      selEnd: nextEnd,
    };

    setTextState(target.text);
    setScriptModeState(target.scriptMode);
    syncCounts();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('chaostudio-vn-ime-reset'));
    }

    requestAnimationFrame(() => {
      const box = textareaRef.current;
      if (box && !box.disabled) {
        try {
          box.focus({ preventScroll: true });
          box.setSelectionRange(nextStart, nextEnd);
        } catch {
          // ignore
        }
      }
    });
    return true;
  }, [syncCounts]);

  const redoScript = useCallback(() => {
    const { past, future } = stacksRef.current;
    if (future.length === 0) return false;

    const el = textareaRef.current;
    const cur = liveRef.current;
    const curSelStart =
      el && document.activeElement === el && typeof el.selectionStart === 'number'
        ? el.selectionStart
        : cur.selStart;
    const curSelEnd =
      el && document.activeElement === el && typeof el.selectionEnd === 'number'
        ? el.selectionEnd
        : cur.selEnd;

    const target = future.pop();
    past.push({
      text: cur.text,
      scriptMode: cur.scriptMode,
      selStart: curSelStart,
      selEnd: curSelEnd,
    });
    if (past.length > MAX_HISTORY_STEPS) {
      past.shift();
    }

    editMetaRef.current = { ts: 0, kind: '' };
    const nextStart = Math.min(target.selStart ?? target.text.length, target.text.length);
    const nextEnd = Math.min(target.selEnd ?? nextStart, target.text.length);

    liveRef.current = {
      text: target.text,
      scriptMode: target.scriptMode,
      selStart: nextStart,
      selEnd: nextEnd,
    };

    setTextState(target.text);
    setScriptModeState(target.scriptMode);
    syncCounts();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('chaostudio-vn-ime-reset'));
    }

    requestAnimationFrame(() => {
      const box = textareaRef.current;
      if (box && !box.disabled) {
        try {
          box.focus({ preventScroll: true });
          box.setSelectionRange(nextStart, nextEnd);
        } catch {
          // ignore
        }
      }
    });
    return true;
  }, [syncCounts]);

  return {
    scriptTextareaRef: textareaRef,
    text,
    scriptMode,
    setScriptMode,
    canUndo: historyCounts.past > 0,
    canRedo: historyCounts.future > 0,
    undoStepsCount: historyCounts.past,
    redoStepsCount: historyCounts.future,
    commitScriptChange,
    handleTextareaChange,
    hydrateInitialScript,
    recordSelection,
    undoScript,
    redoScript,
  };
}
