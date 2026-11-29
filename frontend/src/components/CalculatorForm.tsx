import { useId, useRef, useState } from 'react';
import type { Operation } from '../api/calculatorApi.ts';
import {
  OPERATION_LIST,
  describeFormPreview,
  parseStrictNumber,
} from '../calculator/state.ts';

export interface CalculatorFormSubmitPayload {
  operation: Operation;
  a: number;
  b?: number;
}

export interface CalculatorFormProps {
  firstInput: string;
  operation: Operation;
  secondInput: string;
  isLoading: boolean;
  onFirstInputChange: (value: string) => void;
  onOperationChange: (operation: Operation) => void;
  onSecondInputChange: (value: string) => void;
  onClearServerError?: () => void;
  onSubmit: (payload: CalculatorFormSubmitPayload) => Promise<void>;
}

export function CalculatorForm({
  firstInput,
  operation,
  secondInput,
  isLoading,
  onFirstInputChange,
  onOperationChange,
  onSecondInputChange,
  onClearServerError,
  onSubmit,
}: CalculatorFormProps) {
  const firstId = useId();
  const firstHintId = useId();
  const firstErrorId = useId();
  const opId = useId();
  const secondId = useId();
  const secondHintId = useId();
  const secondErrorId = useId();

  const firstRef = useRef<HTMLInputElement>(null);
  const secondRef = useRef<HTMLInputElement>(null);

  const [firstTouched, setFirstTouched] = useState(false);
  const [secondTouched, setSecondTouched] = useState(false);
  const [firstError, setFirstError] = useState<string | null>(null);
  const [secondError, setSecondError] = useState<string | null>(null);

  const isUnarySqrt = operation === 'sqrt';
  const isOptionalSecond = operation === 'percentage';

  const validateFirst = (raw: string): string | null => {
    const parsed = parseStrictNumber(raw, 'first number');
    return parsed.ok ? null : parsed.error;
  };

  const validateSecond = (raw: string, currentOp: Operation): string | null => {
    if (currentOp === 'sqrt') {
      return null;
    }
    if (currentOp === 'percentage' && raw.trim() === '') {
      return null;
    }
    const parsed = parseStrictNumber(raw, 'second number');
    return parsed.ok ? null : parsed.error;
  };

  const handleFirstChange = (nextValue: string) => {
    onFirstInputChange(nextValue);
    if (firstError) {
      const nextErr = validateFirst(nextValue);
      if (!nextErr) {
        setFirstError(null);
      }
    }
  };

  const handleFirstBlur = () => {
    setFirstTouched(true);
    if (firstInput.trim() !== '' || firstTouched) {
      setFirstError(validateFirst(firstInput));
    }
  };

  const handleSecondChange = (nextValue: string) => {
    onSecondInputChange(nextValue);
    if (secondError) {
      const nextErr = validateSecond(nextValue, operation);
      if (!nextErr) {
        setSecondError(null);
      }
    }
  };

  const handleSecondBlur = () => {
    setSecondTouched(true);
    if (secondInput.trim() !== '' || (secondTouched && !isOptionalSecond)) {
      setSecondError(validateSecond(secondInput, operation));
    }
  };

  const handleOperationSelect = (nextOp: Operation) => {
    onOperationChange(nextOp);
    if (nextOp === 'sqrt') {
      setSecondError(null);
    } else if (secondError) {
      setSecondError(validateSecond(secondInput, nextOp));
    }
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextFirstError = validateFirst(firstInput);
    const nextSecondError = validateSecond(secondInput, operation);

    setFirstTouched(true);
    setSecondTouched(true);
    setFirstError(nextFirstError);
    setSecondError(nextSecondError);

    if (nextFirstError) {
      onClearServerError?.();
      firstRef.current?.focus();
      return;
    }
    if (nextSecondError) {
      onClearServerError?.();
      secondRef.current?.focus();
      return;
    }

    const parsedA = parseStrictNumber(firstInput, 'first number');
    if (!parsedA.ok) {
      firstRef.current?.focus();
      return;
    }

    if (isUnarySqrt || (isOptionalSecond && secondInput.trim() === '')) {
      void onSubmit({
        operation,
        a: parsedA.value,
      });
      return;
    }

    const parsedB = parseStrictNumber(secondInput, 'second number');
    if (!parsedB.ok) {
      secondRef.current?.focus();
      return;
    }

    void onSubmit({
      operation,
      a: parsedA.value,
      b: parsedB.value,
    });
  };

  return (
    <form
      className="calc-form"
      onSubmit={handleFormSubmit}
      noValidate
      aria-label="Calculator form"
    >
      <div className="form-field">
        <label className="form-label" htmlFor={firstId}>
          First number
        </label>
        <p id={firstHintId} className="field-hint">
          Enter any integer or decimal (for example 200 or -3.5).
        </p>
        <input
          ref={firstRef}
          id={firstId}
          name="a"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          required
          className="form-input"
          placeholder="12.5…"
          value={firstInput}
          aria-invalid={firstError ? 'true' : 'false'}
          aria-describedby={
            firstError ? `${firstHintId} ${firstErrorId}` : firstHintId
          }
          onChange={(e) => handleFirstChange(e.target.value)}
          onBlur={handleFirstBlur}
        />
        {firstError ? (
          <p id={firstErrorId} className="field-error" role="alert">
            <span aria-hidden="true">!</span>
            <span>{firstError}</span>
          </p>
        ) : null}
      </div>

      <div className="form-field">
        <label className="form-label" htmlFor={opId}>
          Operation
        </label>
        <select
          id={opId}
          name="operation"
          className="form-select"
          value={operation}
          onChange={(e) => handleOperationSelect(e.target.value as Operation)}
        >
          {OPERATION_LIST.map((op) => (
            <option key={op.id} value={op.id}>
              {op.selectLabel}
            </option>
          ))}
        </select>
      </div>

      {!isUnarySqrt ? (
        <div className="form-field">
          <label className="form-label" htmlFor={secondId}>
            {isOptionalSecond ? 'Second number (optional)' : 'Second number'}
          </label>
          <p id={secondHintId} className="field-hint">
            {isOptionalSecond
              ? 'Leave blank for a% (a ÷ 100), or enter a rate (for example 15 for 15% of First number).'
              : 'Enter the second operand (for example 4).'}
          </p>
          <input
            ref={secondRef}
            id={secondId}
            name="b"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            required={!isOptionalSecond}
            className="form-input"
            placeholder={isOptionalSecond ? 'Optional (e.g. 15)…' : '4…'}
            value={secondInput}
            aria-invalid={secondError ? 'true' : 'false'}
            aria-describedby={
              secondError ? `${secondHintId} ${secondErrorId}` : secondHintId
            }
            onChange={(e) => handleSecondChange(e.target.value)}
            onBlur={handleSecondBlur}
          />
          {secondError ? (
            <p id={secondErrorId} className="field-error" role="alert">
              <span aria-hidden="true">!</span>
              <span>{secondError}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      <p className="form-preview" aria-live="polite">
        {describeFormPreview(operation, firstInput, secondInput)}
      </p>

      <button type="submit" className="btn-submit" disabled={isLoading}>
        {isLoading ? 'Calculating…' : 'Calculate'}
      </button>
    </form>
  );
}
