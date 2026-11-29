import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  CalculatorApiError,
  calculate,
  isAbortError,
} from './api/calculatorApi.ts';
import type {
  BinaryOperation,
  CalculateRequest,
  CalculateResponse,
  Operation,
} from './api/calculatorApi.ts';
import {
  INITIAL_KEYPAD_STATE,
  applyChainedOperatorSuccess,
  applyEqualsSuccess,
  applyPercentageSuccess,
  applySqrtSuccess,
  backspace,
  clearAll,
  createHistoryEntry,
  formatNumericResult,
  inputDecimal,
  inputDigit,
  parseKeypadInput,
  recallValue,
  stageBinaryOperator,
  switchPendingOperator,
  toggleSign,
} from './calculator/state.ts';
import type { HistoryEntry, KeypadState } from './calculator/state.ts';
import { CalculatorDisplay } from './components/CalculatorDisplay.tsx';
import { CalculatorForm } from './components/CalculatorForm.tsx';
import type { CalculatorFormSubmitPayload } from './components/CalculatorForm.tsx';
import { CalculatorKeypad } from './components/CalculatorKeypad.tsx';
import { HistoryTape } from './components/HistoryTape.tsx';

type CalculatorMode = 'keypad' | 'form';

interface FormDisplayState {
  value: string;
  expression: string;
  error: string | null;
  errorCode: string | null;
}

interface RepeatBinaryState {
  operation: BinaryOperation;
  b: number;
}

const INITIAL_FORM_DISPLAY: FormDisplayState = {
  value: '0',
  expression: '',
  error: null,
  errorCode: null,
};

const MAX_HISTORY_ENTRIES = 50;

export function App() {
  const keypadTabId = useId();
  const formTabId = useId();
  const keypadPanelId = useId();
  const formPanelId = useId();

  const keypadTabRef = useRef<HTMLButtonElement>(null);
  const formTabRef = useRef<HTMLButtonElement>(null);

  const [mode, setMode] = useState<CalculatorMode>('keypad');
  const [keypadState, setKeypadState] = useState<KeypadState>(
    INITIAL_KEYPAD_STATE,
  );
  const [keypadErrorCode, setKeypadErrorCode] = useState<string | null>(null);
  const [repeatBinary, setRepeatBinary] = useState<RepeatBinaryState | null>(
    null,
  );

  const [formFirstInput, setFormFirstInput] = useState<string>('');
  const [formOperation, setFormOperation] = useState<Operation>('add');
  const [formSecondInput, setFormSecondInput] = useState<string>('');
  const [formDisplay, setFormDisplay] =
    useState<FormDisplayState>(INITIAL_FORM_DISPLAY);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const historyCounterRef = useRef(0);
  const keypadStateRef = useRef(keypadState);
  const repeatBinaryRef = useRef(repeatBinary);

  useEffect(() => {
    keypadStateRef.current = keypadState;
  }, [keypadState]);

  useEffect(() => {
    repeatBinaryRef.current = repeatBinary;
  }, [repeatBinary]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const appendHistory = useCallback((res: CalculateResponse) => {
    historyCounterRef.current += 1;
    const entry = createHistoryEntry(res, `hist-${historyCounterRef.current}`);
    setHistory((prev) => [entry, ...prev].slice(0, MAX_HISTORY_ENTRIES));
  }, []);

  const executeCalculation = useCallback(
    async (payload: CalculateRequest): Promise<CalculateResponse | null> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsLoading(true);

      try {
        const res = await calculate(payload, { signal: controller.signal });
        if (abortControllerRef.current === controller) {
          setIsLoading(false);
        }
        return res;
      } catch (error) {
        if (isAbortError(error)) {
          return null;
        }
        if (abortControllerRef.current === controller) {
          setIsLoading(false);
        }
        throw error;
      }
    },
    [],
  );

  const handleDigit = useCallback((digit: string) => {
    setKeypadErrorCode(null);
    setKeypadState((prev) => inputDigit(prev, digit));
  }, []);

  const handleDecimal = useCallback(() => {
    setKeypadErrorCode(null);
    setKeypadState((prev) => inputDecimal(prev));
  }, []);

  const handleToggleSign = useCallback(() => {
    setKeypadErrorCode(null);
    setKeypadState((prev) => toggleSign(prev));
  }, []);

  const handleBackspace = useCallback(() => {
    setKeypadErrorCode(null);
    setKeypadState((prev) => backspace(prev));
  }, []);

  const handleClear = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsLoading(false);
    setKeypadErrorCode(null);
    setRepeatBinary(null);
    setKeypadState(clearAll());
  }, []);

  const reportKeypadError = useCallback((error: unknown) => {
    if (error instanceof CalculatorApiError) {
      setKeypadErrorCode(error.code);
      setKeypadState((prev) => ({ ...prev, error: error.message }));
      return;
    }
    setKeypadErrorCode('ERROR');
    setKeypadState((prev) => ({
      ...prev,
      error: 'Unable to complete the calculation. Please try again.',
    }));
  }, []);

  const handleBinaryOp = useCallback(
    async (op: BinaryOperation) => {
      const current = keypadStateRef.current;
      setKeypadErrorCode(null);

      if (current.pendingOp !== null && current.waitingForSecondOperand) {
        setKeypadState((prev) => switchPendingOperator(prev, op));
        return;
      }

      if (
        current.pendingOp !== null &&
        !current.waitingForSecondOperand &&
        current.firstOperand !== null
      ) {
        const secondVal = parseKeypadInput(current.currentInput);
        try {
          const res = await executeCalculation({
            operation: current.pendingOp,
            a: current.firstOperand,
            b: secondVal,
          });
          if (!res) return;
          setRepeatBinary(null);
          setKeypadState(applyChainedOperatorSuccess(res, op));
          appendHistory(res);
        } catch (error) {
          reportKeypadError(error);
        }
        return;
      }

      setRepeatBinary(null);
      setKeypadState((prev) => stageBinaryOperator(prev, op));
    },
    [appendHistory, executeCalculation, reportKeypadError],
  );

  const handleSqrt = useCallback(async () => {
    const current = keypadStateRef.current;
    setKeypadErrorCode(null);
    const operand = parseKeypadInput(current.currentInput);

    try {
      const res = await executeCalculation({
        operation: 'sqrt',
        a: operand,
      });
      if (!res) return;
      if (current.pendingOp === null) {
        setRepeatBinary(null);
      }
      setKeypadState((prev) => applySqrtSuccess(prev, res));
      appendHistory(res);
    } catch (error) {
      reportKeypadError(error);
    }
  }, [appendHistory, executeCalculation, reportKeypadError]);

  const handlePercentage = useCallback(async () => {
    const current = keypadStateRef.current;
    setKeypadErrorCode(null);
    const currentVal = parseKeypadInput(current.currentInput);
    const isContextualBinary =
      current.pendingOp !== null && current.firstOperand !== null;

    const payload: CalculateRequest = isContextualBinary
      ? {
          operation: 'percentage',
          a: current.firstOperand!,
          b: currentVal,
        }
      : {
          operation: 'percentage',
          a: currentVal,
        };

    try {
      const res = await executeCalculation(payload);
      if (!res) return;
      if (!isContextualBinary) {
        setRepeatBinary(null);
      }
      setKeypadState((prev) =>
        applyPercentageSuccess(prev, res, isContextualBinary),
      );
      appendHistory(res);
    } catch (error) {
      reportKeypadError(error);
    }
  }, [appendHistory, executeCalculation, reportKeypadError]);

  const handleEquals = useCallback(async () => {
    const current = keypadStateRef.current;
    setKeypadErrorCode(null);

    if (current.pendingOp !== null && current.firstOperand !== null) {
      const secondVal = parseKeypadInput(current.currentInput);
      const op = current.pendingOp;
      try {
        const res = await executeCalculation({
          operation: op,
          a: current.firstOperand,
          b: secondVal,
        });
        if (!res) return;
        setRepeatBinary({ operation: op, b: secondVal });
        setKeypadState(applyEqualsSuccess(res));
        appendHistory(res);
      } catch (error) {
        reportKeypadError(error);
      }
      return;
    }

    const repeat = repeatBinaryRef.current;
    if (repeat && current.justEvaluated) {
      const firstVal = parseKeypadInput(current.currentInput);
      try {
        const res = await executeCalculation({
          operation: repeat.operation,
          a: firstVal,
          b: repeat.b,
        });
        if (!res) return;
        setKeypadState(applyEqualsSuccess(res));
        appendHistory(res);
      } catch (error) {
        reportKeypadError(error);
      }
    }
  }, [appendHistory, executeCalculation, reportKeypadError]);

  const clearFormError = useCallback(() => {
    setFormDisplay((prev) =>
      prev.error ? { ...prev, error: null, errorCode: null } : prev,
    );
  }, []);

  const handleFormFirstInputChange = useCallback(
    (value: string) => {
      clearFormError();
      setFormFirstInput(value);
    },
    [clearFormError],
  );

  const handleFormOperationChange = useCallback(
    (operation: Operation) => {
      clearFormError();
      setFormOperation(operation);
    },
    [clearFormError],
  );

  const handleFormSecondInputChange = useCallback(
    (value: string) => {
      clearFormError();
      setFormSecondInput(value);
    },
    [clearFormError],
  );

  const handleFormSubmit = useCallback(
    async (payload: CalculatorFormSubmitPayload) => {
      setFormDisplay((prev) => ({
        ...prev,
        error: null,
        errorCode: null,
      }));
      try {
        const res = await executeCalculation(payload);
        if (!res) return;
        setFormDisplay({
          value: formatNumericResult(res.result),
          expression: `${res.expression} =`,
          error: null,
          errorCode: null,
        });
        appendHistory(res);
      } catch (error) {
        if (error instanceof CalculatorApiError) {
          setFormDisplay((prev) => ({
            ...prev,
            error: error.message,
            errorCode: error.code,
          }));
          return;
        }
        setFormDisplay((prev) => ({
          ...prev,
          error: 'Unable to complete the calculation. Please try again.',
          errorCode: 'ERROR',
        }));
      }
    },
    [appendHistory, executeCalculation],
  );

  const handleRecallHistory = useCallback(
    (value: number) => {
      if (mode === 'form') {
        setFormFirstInput(formatNumericResult(value));
        setFormDisplay((prev) => ({
          ...prev,
          error: null,
          errorCode: null,
        }));
        return;
      }
      setKeypadErrorCode(null);
      setKeypadState((prev) => recallValue(prev, value));
    },
    [mode],
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      if (mode === 'keypad') {
        setMode('form');
        formTabRef.current?.focus();
      } else {
        setMode('keypad');
        keypadTabRef.current?.focus();
      }
    }
  };

  useEffect(() => {
    if (mode !== 'keypad') {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = event.key;
      if (/^\d$/.test(key)) {
        event.preventDefault();
        handleDigit(key);
        return;
      }
      if (key === '.') {
        event.preventDefault();
        handleDecimal();
        return;
      }
      if (key === '+') {
        event.preventDefault();
        void handleBinaryOp('add');
        return;
      }
      if (key === '-') {
        event.preventDefault();
        void handleBinaryOp('subtract');
        return;
      }
      if (key === '*') {
        event.preventDefault();
        void handleBinaryOp('multiply');
        return;
      }
      if (key === '/') {
        event.preventDefault();
        void handleBinaryOp('divide');
        return;
      }
      if (key === '^') {
        event.preventDefault();
        void handleBinaryOp('power');
        return;
      }
      if (key === '%') {
        event.preventDefault();
        void handlePercentage();
        return;
      }
      if (key === 'r' || key === 'R') {
        event.preventDefault();
        void handleSqrt();
        return;
      }
      if (key === '=') {
        event.preventDefault();
        void handleEquals();
        return;
      }
      if (key === 'Enter') {
        const isNativeInteractive =
          target &&
          (target.tagName === 'BUTTON' || target.tagName === 'A');
        if (!isNativeInteractive) {
          event.preventDefault();
          void handleEquals();
        }
        return;
      }
      if (key === 'Backspace') {
        event.preventDefault();
        handleBackspace();
        return;
      }
      if (key === 'Escape') {
        event.preventDefault();
        handleClear();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    mode,
    handleBackspace,
    handleBinaryOp,
    handleClear,
    handleDecimal,
    handleDigit,
    handleEquals,
    handlePercentage,
    handleSqrt,
  ]);

  const activeDisplay =
    mode === 'keypad'
      ? {
          value: keypadState.currentInput,
          expression: keypadState.expressionPreview,
          error: keypadState.error,
          errorCode: keypadErrorCode,
        }
      : formDisplay;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to calculator
      </a>

      <header className="app-header">
        <h1 className="app-title">Sezzle Calculator</h1>
        <p className="app-subtitle">Precision arithmetic instrument</p>
      </header>

      <div className="workbench">
        <main
          id="main-content"
          tabIndex={-1}
          className="instrument-chassis"
          aria-label="Calculator"
        >
          <h2 className="visually-hidden">Calculator workspace</h2>

          <div className="chassis-toolbar">
            <div
              className="mode-tablist"
              role="tablist"
              aria-label="Input mode"
              onKeyDown={handleTabKeyDown}
            >
              <button
                ref={keypadTabRef}
                id={keypadTabId}
                type="button"
                role="tab"
                className="mode-tab"
                aria-selected={mode === 'keypad'}
                aria-controls={keypadPanelId}
                tabIndex={mode === 'keypad' ? 0 : -1}
                onClick={() => setMode('keypad')}
              >
                Keypad
              </button>
              <button
                ref={formTabRef}
                id={formTabId}
                type="button"
                role="tab"
                className="mode-tab"
                aria-selected={mode === 'form'}
                aria-controls={formPanelId}
                tabIndex={mode === 'form' ? 0 : -1}
                onClick={() => setMode('form')}
              >
                Form
              </button>
            </div>
          </div>

          <CalculatorDisplay
            value={activeDisplay.value}
            expression={activeDisplay.expression}
            isLoading={isLoading}
            error={activeDisplay.error}
            errorCode={activeDisplay.errorCode}
          />

          <div
            id={keypadPanelId}
            role="tabpanel"
            aria-labelledby={keypadTabId}
            hidden={mode !== 'keypad'}
          >
            {mode === 'keypad' ? (
              <CalculatorKeypad
                pendingOp={keypadState.pendingOp}
                onDigit={handleDigit}
                onDecimal={handleDecimal}
                onToggleSign={handleToggleSign}
                onBackspace={handleBackspace}
                onClear={handleClear}
                onBinaryOp={(op) => void handleBinaryOp(op)}
                onSqrt={() => void handleSqrt()}
                onPercentage={() => void handlePercentage()}
                onEquals={() => void handleEquals()}
              />
            ) : null}
          </div>

          <div
            id={formPanelId}
            role="tabpanel"
            aria-labelledby={formTabId}
            hidden={mode !== 'form'}
          >
            {mode === 'form' ? (
              <CalculatorForm
                firstInput={formFirstInput}
                operation={formOperation}
                secondInput={formSecondInput}
                isLoading={isLoading}
                onFirstInputChange={handleFormFirstInputChange}
                onOperationChange={handleFormOperationChange}
                onSecondInputChange={handleFormSecondInputChange}
                onClearServerError={clearFormError}
                onSubmit={handleFormSubmit}
              />
            ) : null}
          </div>
        </main>

        <HistoryTape
          entries={history}
          onRecall={handleRecallHistory}
          onClear={handleClearHistory}
        />
      </div>
    </div>
  );
}

export default App;
