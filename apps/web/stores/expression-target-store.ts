'use client';

import { create } from 'zustand';

/**
 * Which expression field the user is editing.
 *
 * This is what makes "click a field in the data browser, it appears in the input I was
 * typing in" possible. Registration is explicit — an `ExpressionInput` announces itself on
 * focus — rather than sniffing `document.activeElement`, so the panel can only ever insert
 * into a field that actually accepts expressions.
 *
 * The target survives blur on purpose: clicking the data panel necessarily blurs the input,
 * and forgetting the target at that moment would make insertion impossible.
 */
export interface ExpressionTarget {
  id: string;
  label: string;
  /** Current text, so the panel can show a live resolved preview of it. */
  value: string;
  /** Splices text at the caret (or replaces the selection) and commits the change. */
  insert: (text: string) => void;
}

interface ExpressionTargetState {
  target: ExpressionTarget | null;
  setTarget: (target: ExpressionTarget) => void;
  updateValue: (id: string, value: string) => void;
  clear: (id?: string) => void;
}

export const useExpressionTargetStore = create<ExpressionTargetState>((set) => ({
  target: null,

  setTarget: (target) => set({ target }),

  // Keeps the preview in sync while the user types, without re-registering the target.
  updateValue: (id, value) =>
    set((state) =>
      state.target && state.target.id === id
        ? { target: { ...state.target, value } }
        : state,
    ),

  clear: (id) =>
    set((state) => (!id || state.target?.id === id ? { target: null } : state)),
}));
