'use client';

import { useCallback, useEffect, useId, useRef } from 'react';
import { Input, type InputProps } from '@/components/ui/input';
import { Textarea, type TextareaProps } from '@/components/ui/textarea';
import { useExpressionTargetStore } from '@/stores/expression-target-store';

interface ExpressionFieldProps {
  /** Shown in the data panel so the user knows where an insert will land. */
  fieldLabel: string;
  value: string;
  onValueChange: (value: string) => void;
  onBeginEdit?: () => void;
}

/**
 * An input that participates in click-to-insert.
 *
 * On focus it registers itself as the active expression target; the data-mapping panel
 * then inserts at the caret. Everything else behaves like the plain Input — this is a
 * capability, not a different control.
 */
export function ExpressionInput({
  fieldLabel,
  value,
  onValueChange,
  onBeginEdit,
  ...props
}: ExpressionFieldProps & Omit<InputProps, 'value' | 'onChange'>) {
  const ref = useRef<HTMLInputElement>(null);
  const { register, handleChange } = useExpressionRegistration({
    fieldLabel,
    value,
    onValueChange,
    ref,
  });

  return (
    <Input
      ref={ref}
      value={value}
      onFocus={() => {
        onBeginEdit?.();
        register();
      }}
      onChange={handleChange}
      {...props}
    />
  );
}

export function ExpressionTextarea({
  fieldLabel,
  value,
  onValueChange,
  onBeginEdit,
  ...props
}: ExpressionFieldProps & Omit<TextareaProps, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { register, handleChange } = useExpressionRegistration({
    fieldLabel,
    value,
    onValueChange,
    ref,
  });

  return (
    <Textarea
      ref={ref}
      value={value}
      onFocus={() => {
        onBeginEdit?.();
        register();
      }}
      onChange={handleChange}
      {...props}
    />
  );
}

function useExpressionRegistration({
  fieldLabel,
  value,
  onValueChange,
  ref,
}: {
  fieldLabel: string;
  value: string;
  onValueChange: (value: string) => void;
  ref: React.RefObject<HTMLInputElement | HTMLTextAreaElement>;
}): {
  register: () => void;
  unregister: () => void;
  handleChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
} {
  const id = useId();
  const setTarget = useExpressionTargetStore((state) => state.setTarget);
  const updateValue = useExpressionTargetStore((state) => state.updateValue);
  const clear = useExpressionTargetStore((state) => state.clear);

  /*
   * The latest value has to be readable at insert time. A ref rather than a closure over
   * `value`, because the registered `insert` outlives the render that created it.
   */
  const latest = useRef(value);
  latest.current = value;

  const insert = useCallback(
    (text: string) => {
      const element = ref.current;
      const current = latest.current;

      if (!element) {
        onValueChange(current + text);
        return;
      }

      const start = element.selectionStart ?? current.length;
      const end = element.selectionEnd ?? current.length;
      const next = `${current.slice(0, start)}${text}${current.slice(end)}`;

      onValueChange(next);
      updateValue(id, next);

      // Put the caret after what was inserted, once React has re-rendered the value.
      requestAnimationFrame(() => {
        element.focus();
        const caret = start + text.length;
        element.setSelectionRange(caret, caret);
      });
    },
    [id, onValueChange, ref, updateValue],
  );

  const register = useCallback(() => {
    setTarget({ id, label: fieldLabel, value: latest.current, insert });
  }, [fieldLabel, id, insert, setTarget]);

  const unregister = useCallback(() => clear(id), [clear, id]);

  // Unmounting (a different node selected) must not leave a stale target behind.
  useEffect(() => unregister, [unregister]);

  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      onValueChange(event.target.value);
      updateValue(id, event.target.value);
    },
    [id, onValueChange, updateValue],
  );

  return { register, unregister, handleChange };
}
