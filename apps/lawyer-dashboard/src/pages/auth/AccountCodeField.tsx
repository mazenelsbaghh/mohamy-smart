import { InputOtp } from '@heroui/react';
import { normalizeDigits } from '@mohamy/shared-utils';
import { useCallback, useEffect, useId, useRef, type ClipboardEvent } from 'react';
import './AccountCodeField.css';

const arabicNumerals = new Intl.NumberFormat('ar-EG', { useGrouping: false });
const codeLength = 6;

function readClipboardCode(text: string) {
  const digitRuns = normalizeDigits(text).match(/[0-9]+/g) ?? [];
  const digits = digitRuns.join('');
  if (digits.length <= codeLength) return digits;

  // A copied message can also contain a phone number or timestamp.
  const codes = new Set(digitRuns.filter(run => run.length === codeLength));
  return codes.size === 1 ? codes.values().next().value : undefined;
}

type Props = {
  name: string;
  value: string;
  onChange: (code: string) => void;
  onInvalidPaste: (message: string) => void;
  onComplete?: () => void;
  error?: string;
  inputRef?: (input: HTMLInputElement | null) => void;
  autoFocus?: boolean;
  readOnly?: boolean;
};

export default function AccountCodeField({ name, value, onChange, onInvalidPaste, onComplete, error, inputRef, autoFocus, readOnly }: Props) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const codeInput = useRef<HTMLInputElement | null>(null);
  const attachInput = useCallback((input: HTMLInputElement | null) => {
    codeInput.current = input;
    inputRef?.(input);
    if (!input) return;

    // HeroUI puts aria props on the wrapper. The focusable input needs them too.
    input.setAttribute('aria-label', 'رمز التحقق');
    input.setAttribute('aria-describedby', error ? `${errorId} ${helpId}` : helpId);
    if (error) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }, [error, errorId, helpId, inputRef]);

  useEffect(() => {
    const input = codeInput.current;
    if (input && error && !readOnly && value.length === codeLength && input === document.activeElement) {
      input.select();
    }
  }, [error, readOnly, value.length]);

  const changeCode = (code: string) => {
    onChange(code);
    if (code.length === codeLength) onComplete?.();
  };

  const pasteCode = (event: ClipboardEvent<HTMLDivElement>) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    event.preventDefault();
    event.stopPropagation();

    if (readOnly) return;
    const digits = readClipboardCode(event.clipboardData.getData('text/plain'));
    if (digits === undefined) {
      onInvalidPaste('انسخ رمز التحقق المكوّن من ٦ أرقام فقط.');
      return;
    }
    if (!digits) return;

    const start = input.selectionStart ?? value.length;
    const end = input.selectionEnd ?? start;
    const code = (digits.length >= codeLength ? digits : value.slice(0, start) + digits + value.slice(end)).slice(0, codeLength);
    changeCode(code);
    if (code.length === codeLength) return;

    requestAnimationFrame(() => {
      if (document.activeElement === input) input.setSelectionRange(start + digits.length, start + digits.length);
    });
  };

  return (
    <div className="office-code-field" dir="ltr" onPasteCapture={pasteCode}>
      <InputOtp
        role="group"
        aria-label=""
        ref={attachInput}
        name={name}
        autoComplete="one-time-code"
        inputMode="numeric"
        length={codeLength}
        minLength={0}
        allowedKeys="^[0-9٠-٩۰-۹]*$"
        classNames={{ segment: 'office-code-segment' }}
        value={value.replace(/[0-9]/g, digit => arabicNumerals.format(Number(digit)))}
        onValueChange={digits => changeCode(normalizeDigits(digits))}
        isInvalid={Boolean(error)}
        isReadOnly={readOnly}
        autoFocus={autoFocus}
        variant="bordered"
      />
      {error && <p className="error" id={errorId} role="alert" dir="rtl">{error}</p>}
      <p className="office-code-help" id={helpId} dir="rtl">
        <b>يمكنك لصق الرمز كاملًا</b>
        <small>تُقبل الأرقام العربية والإنجليزية.</small>
      </p>
    </div>
  );
}
