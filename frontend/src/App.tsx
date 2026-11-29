import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalculatorApiError,
  calculate,
  isAbortError,
} from './api/calculatorApi.ts';
import type {
  BinaryOperation,
  CalculateRequest,
  CalculateResponse,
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
import { CalculatorKeypad } from './components/CalculatorKeypad.tsx';
import { HistoryTape } from './components/HistoryTape.tsx';

interface RepeatBinaryState {
  operation: BinaryOperation;
  b: string;
}

const MAX_HISTORY_ENTRIES = 50;

export function App() {
  const [keypadState, setKeypadState] = useState<KeypadState>(
    INITIAL_KEYPAD_STATE,
  );
  const [keypadErrorCode, setKeypadErrorCode] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingActionsRef = useRef<Array<() => void>>([]);
  const historyCounterRef = useRef(0);
  const keypadStateRef = useRef(keypadState);
  const repeatBinaryRef = useRef<RepeatBinaryState | null>(null);

  const cancelCalculation = useCallback(() => {
    const controller = abortControllerRef.current;
    abortControllerRef.current = null;
    pendingActionsRef.current = [];
    controller?.abort();
  }, []);

  useEffect(() => cancelCalculation, [cancelCalculation]);

  const updateKeypad = useCallback((next: KeypadState) => {
    keypadStateRef.current = next;
    setKeypadState(next);
  }, []);

  const enqueueKeypadAction = useCallback((action: () => void) => {
    if (abortControllerRef.current) {
      pendingActionsRef.current.push(action);
      return;
    }
    action();
  }, []);

  const editKeypad = useCallback(
    (edit: (state: KeypadState) => KeypadState) => {
      enqueueKeypadAction(() => {
        setKeypadErrorCode(null);
        updateKeypad(edit(keypadStateRef.current));
      });
    },
    [enqueueKeypadAction, updateKeypad],
  );

  const handleDigit = useCallback((digit: string) => {
    editKeypad((state) => inputDigit(state, digit));
  }, [editKeypad]);

  const handleDecimal = useCallback(() => editKeypad(inputDecimal), [editKeypad]);
  const handleToggleSign = useCallback(() => editKeypad(toggleSign), [editKeypad]);
  const handleBackspace = useCallback(() => editKeypad(backspace), [editKeypad]);

  const handleClear = useCallback(() => {
    cancelCalculation();
    setIsLoading(false);
    setKeypadErrorCode(null);
    repeatBinaryRef.current = null;
    updateKeypad(clearAll());
  }, [cancelCalculation, updateKeypad]);

  const reportKeypadError = useCallback((code: string, message: string) => {
    setKeypadErrorCode(code);
    updateKeypad({ ...keypadStateRef.current, error: message });
  }, [updateKeypad]);

  const readOperand = useCallback((state: KeypadState) => {
    setKeypadErrorCode(null);
    const parsed = parseKeypadInput(state.currentInput);
    if (parsed.ok) return parsed.value;
    reportKeypadError('INVALID_INPUT', parsed.error);
    return null;
  }, [reportKeypadError]);

  const executeCalculation = useCallback(
    async (payload: CalculateRequest, onSuccess: (res: CalculateResponse) => void) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsLoading(true);

      try {
        const res = await calculate(payload, { signal: controller.signal });
        if (abortControllerRef.current !== controller) return;

        onSuccess(res);
        historyCounterRef.current += 1;
        const entry = createHistoryEntry(res, 'hist-' + historyCounterRef.current);
        setHistory((prev) => [entry, ...prev].slice(0, MAX_HISTORY_ENTRIES));
      } catch (error) {
        if (abortControllerRef.current !== controller) return;

        // A failed operation leaves the current operands available for correction.
        pendingActionsRef.current = [];
        if (error instanceof CalculatorApiError) {
          reportKeypadError(error.code, error.message);
        } else if (!isAbortError(error)) {
          reportKeypadError('ERROR', 'Unable to complete the calculation. Please try again.');
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          while (!abortControllerRef.current && pendingActionsRef.current.length > 0) {
            pendingActionsRef.current.shift()?.();
          }
          setIsLoading(abortControllerRef.current !== null);
        }
      }
    },
    [reportKeypadError],
  );

  const handleBinaryOp = useCallback((op: BinaryOperation) => {
    enqueueKeypadAction(() => {
      const current = keypadStateRef.current;
      if (current.waitingForSecondOperand) {
        setKeypadErrorCode(null);
        updateKeypad(switchPendingOperator(current, op));
        return;
      }

      const operand = readOperand(current);
      if (operand === null) return;

      if (current.pendingOp !== null && current.firstOperand !== null) {
        void executeCalculation({
          operation: current.pendingOp,
          a: current.firstOperand,
          b: operand,
        }, (res) => {
          repeatBinaryRef.current = null;
          updateKeypad(applyChainedOperatorSuccess(res, op));
        });
        return;
      }

      repeatBinaryRef.current = null;
      updateKeypad(stageBinaryOperator(op, operand));
    });
  }, [enqueueKeypadAction, executeCalculation, readOperand, updateKeypad]);

  const handleUnary = useCallback((operation: 'sqrt' | 'percentage') => {
    enqueueKeypadAction(() => {
      const current = keypadStateRef.current;
      const operand = readOperand(current);
      if (operand === null) return;

      const base = operation === 'percentage' ? current.firstOperand : null;
      const payload = base === null
        ? { operation, a: operand }
        : { operation, a: base, b: operand };

      void executeCalculation(payload, (res) => {
        if (current.pendingOp === null) repeatBinaryRef.current = null;
        const next = operation === 'sqrt'
          ? applySqrtSuccess(current, res)
          : applyPercentageSuccess(current, res, base !== null);
        updateKeypad(next);
      });
    });
  }, [enqueueKeypadAction, executeCalculation, readOperand, updateKeypad]);

  const handleEquals = useCallback(() => {
    enqueueKeypadAction(() => {
      const current = keypadStateRef.current;
      const { pendingOp, firstOperand } = current;
      const repeat = current.justEvaluated ? repeatBinaryRef.current : null;

      if (pendingOp !== null && firstOperand !== null) {
        const operand = readOperand(current);
        if (operand === null) return;

        void executeCalculation({ operation: pendingOp, a: firstOperand, b: operand }, (res) => {
          repeatBinaryRef.current = { operation: pendingOp, b: operand };
          updateKeypad(applyEqualsSuccess(res));
        });
      } else if (repeat) {
        const operand = readOperand(current);
        if (operand === null) return;

        void executeCalculation({ ...repeat, a: operand }, (res) => {
          updateKeypad(applyEqualsSuccess(res));
        });
      }
    });
  }, [enqueueKeypadAction, executeCalculation, readOperand, updateKeypad]);

  const handleRecallHistory = useCallback((value: number) => {
    editKeypad((state) => recallValue(state, value));
  }, [editKeypad]);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  useEffect(() => {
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
        handleBinaryOp('add');
        return;
      }
      if (key === '-') {
        event.preventDefault();
        handleBinaryOp('subtract');
        return;
      }
      if (key === '*') {
        event.preventDefault();
        handleBinaryOp('multiply');
        return;
      }
      if (key === '/') {
        event.preventDefault();
        handleBinaryOp('divide');
        return;
      }
      if (key === '^') {
        event.preventDefault();
        handleBinaryOp('power');
        return;
      }
      if (key === '%') {
        event.preventDefault();
        handleUnary('percentage');
        return;
      }
      if (key === 'r' || key === 'R') {
        event.preventDefault();
        handleUnary('sqrt');
        return;
      }
      if (key === '=') {
        event.preventDefault();
        handleEquals();
        return;
      }
      if (key === 'Enter') {
        const isNativeInteractive =
          target &&
          (target.tagName === 'BUTTON' || target.tagName === 'A');
        if (!isNativeInteractive) {
          event.preventDefault();
          handleEquals();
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
    handleBackspace,
    handleBinaryOp,
    handleClear,
    handleDecimal,
    handleDigit,
    handleEquals,
    handleUnary,
  ]);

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

          <CalculatorDisplay
            value={keypadState.currentInput}
            expression={keypadState.expressionPreview}
            isLoading={isLoading}
            error={keypadState.error}
            errorCode={keypadErrorCode}
          />

          <CalculatorKeypad
            pendingOp={keypadState.pendingOp}
            onDigit={handleDigit}
            onDecimal={handleDecimal}
            onToggleSign={handleToggleSign}
            onBackspace={handleBackspace}
            onClear={handleClear}
            onBinaryOp={handleBinaryOp}
            onSqrt={() => handleUnary('sqrt')}
            onPercentage={() => handleUnary('percentage')}
            onEquals={handleEquals}
          />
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
