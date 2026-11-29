import type {
  BinaryOperation,
  CalculateResponse,
  Operation,
} from '../api/calculatorApi.ts';

export interface OperationMetadata {
  id: Operation;
  label: string;
  symbol: string;
}

export const OPERATION_META: Record<Operation, OperationMetadata> = {
  add: { id: 'add', label: 'Add', symbol: '+' },
  subtract: { id: 'subtract', label: 'Subtract', symbol: '−' },
  multiply: { id: 'multiply', label: 'Multiply', symbol: '×' },
  divide: { id: 'divide', label: 'Divide', symbol: '÷' },
  power: { id: 'power', label: 'Power', symbol: '^' },
  sqrt: { id: 'sqrt', label: 'Square root', symbol: '√' },
  percentage: { id: 'percentage', label: 'Percentage', symbol: '%' },
};

const MAX_INPUT_LENGTH = 24;
const STRICT_NUMBER_REGEX = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export interface HistoryEntry {
  id: string;
  operation: Operation;
  expression: string;
  result: number;
  formattedResult: string;
}

export interface KeypadState {
  currentInput: string;
  firstOperand: string | null;
  pendingOp: BinaryOperation | null;
  waitingForSecondOperand: boolean;
  justEvaluated: boolean;
  expressionPreview: string;
  error: string | null;
}

export const INITIAL_KEYPAD_STATE: KeypadState = {
  currentInput: '0',
  firstOperand: null,
  pendingOp: null,
  waitingForSecondOperand: false,
  justEvaluated: false,
  expressionPreview: '',
  error: null,
};

export function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

export function formatNumericResult(value: number): string {
  const normalized = normalizeZero(value);
  return String(normalized);
}

export type ParseResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function parseKeypadInput(raw: string): ParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Enter a number, such as 12 or -3.5.',
    };
  }
  if (!STRICT_NUMBER_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: 'Enter a valid decimal number.',
    };
  }
  if (!Number.isFinite(Number(trimmed))) {
    return {
      ok: false,
      error: 'The number is outside the representable numeric range.',
    };
  }
  const [mantissa = '', exponent] = trimmed.split(/[eE]/);
  const negative = mantissa.startsWith('-');
  const [integer = '', fraction] = mantissa.replace(/^[+-]/, '').split('.');
  if (!/[1-9]/.test(`${integer}${fraction ?? ''}`)) {
    return { ok: true, value: '0' };
  }
  const whole = integer.replace(/^0+/, '') || '0';
  const decimal = fraction ? `.${fraction}` : '';
  const power = exponent === undefined ? '' : `e${exponent}`;
  return { ok: true, value: `${negative ? '-' : ''}${whole}${decimal}${power}` };
}

export function inputDigit(state: KeypadState, digit: string): KeypadState {
  if (!/^\d$/.test(digit)) {
    return state;
  }

  if (state.waitingForSecondOperand) {
    return {
      ...state,
      currentInput: digit,
      waitingForSecondOperand: false,
      error: null,
    };
  }

  if (state.justEvaluated) {
    return {
      currentInput: digit,
      firstOperand: null,
      pendingOp: null,
      waitingForSecondOperand: false,
      justEvaluated: false,
      expressionPreview: '',
      error: null,
    };
  }

  if (/[eE]/.test(state.currentInput)) {
    return { ...state, currentInput: digit, error: null };
  }

  if (state.currentInput.length >= MAX_INPUT_LENGTH) {
    return { ...state, error: null };
  }

  let nextInput: string;
  if (state.currentInput === '0') {
    nextInput = digit;
  } else if (state.currentInput === '-0') {
    nextInput = `-${digit}`;
  } else {
    nextInput = `${state.currentInput}${digit}`;
  }

  return {
    ...state,
    currentInput: nextInput,
    error: null,
  };
}

export function inputDecimal(state: KeypadState): KeypadState {
  if (state.waitingForSecondOperand) {
    return {
      ...state,
      currentInput: '0.',
      waitingForSecondOperand: false,
      error: null,
    };
  }

  if (state.justEvaluated) {
    return {
      currentInput: '0.',
      firstOperand: null,
      pendingOp: null,
      waitingForSecondOperand: false,
      justEvaluated: false,
      expressionPreview: '',
      error: null,
    };
  }

  if (/[eE]/.test(state.currentInput)) {
    return { ...state, currentInput: '0.', error: null };
  }

  if (state.currentInput.includes('.') || state.currentInput.length >= MAX_INPUT_LENGTH) {
    return { ...state, error: null };
  }

  return {
    ...state,
    currentInput: `${state.currentInput}.`,
    error: null,
  };
}

export function toggleSign(state: KeypadState): KeypadState {
  if (state.waitingForSecondOperand) {
    return {
      ...state,
      currentInput: '-0',
      waitingForSecondOperand: false,
      error: null,
    };
  }

  const nextInput = state.currentInput.startsWith('-')
    ? state.currentInput.slice(1)
    : `-${state.currentInput}`;

  return {
    ...state,
    currentInput: nextInput,
    justEvaluated: false,
    expressionPreview: state.justEvaluated ? '' : state.expressionPreview,
    error: null,
  };
}

export function backspace(state: KeypadState): KeypadState {
  if (state.waitingForSecondOperand) {
    return { ...state, error: null };
  }

  if (state.justEvaluated) {
    return {
      ...INITIAL_KEYPAD_STATE,
    };
  }

  if (/[eE]/.test(state.currentInput)) {
    return { ...state, currentInput: '0', error: null };
  }

  const sliced = state.currentInput.slice(0, -1);
  const nextInput = sliced === '' || sliced === '-' ? '0' : sliced;
  return {
    ...state,
    currentInput: nextInput,
    error: null,
  };
}

export function clearAll(): KeypadState {
  return { ...INITIAL_KEYPAD_STATE };
}

export function recallValue(state: KeypadState, value: number): KeypadState {
  const formatted = formatNumericResult(value);
  if (state.waitingForSecondOperand && state.pendingOp !== null) {
    return {
      ...state,
      currentInput: formatted,
      waitingForSecondOperand: false,
      error: null,
    };
  }

  return {
    currentInput: formatted,
    firstOperand: null,
    pendingOp: null,
    waitingForSecondOperand: false,
    justEvaluated: false,
    expressionPreview: '',
    error: null,
  };
}

export function stageBinaryOperator(
  op: BinaryOperation,
  firstOperand: string,
): KeypadState {
  return {
    currentInput: firstOperand,
    firstOperand,
    pendingOp: op,
    waitingForSecondOperand: true,
    justEvaluated: false,
    expressionPreview: `${firstOperand} ${OPERATION_META[op].symbol}`,
    error: null,
  };
}

export function switchPendingOperator(
  state: KeypadState,
  op: BinaryOperation,
): KeypadState {
  const base = state.firstOperand ?? state.currentInput;
  return {
    ...state,
    pendingOp: op,
    expressionPreview: `${base} ${OPERATION_META[op].symbol}`,
    error: null,
  };
}

export function applyChainedOperatorSuccess(
  res: CalculateResponse,
  nextOp: BinaryOperation,
): KeypadState {
  const formatted = formatNumericResult(res.result);
  return {
    currentInput: formatted,
    firstOperand: formatted,
    pendingOp: nextOp,
    waitingForSecondOperand: true,
    justEvaluated: false,
    expressionPreview: `${formatted} ${OPERATION_META[nextOp].symbol}`,
    error: null,
  };
}

export function applyEqualsSuccess(res: CalculateResponse): KeypadState {
  const formatted = formatNumericResult(res.result);
  return {
    currentInput: formatted,
    firstOperand: null,
    pendingOp: null,
    waitingForSecondOperand: false,
    justEvaluated: true,
    expressionPreview: `${res.expression} =`,
    error: null,
  };
}

export function applySqrtSuccess(
  state: KeypadState,
  res: CalculateResponse,
): KeypadState {
  const formatted = formatNumericResult(res.result);
  if (state.pendingOp !== null && state.firstOperand !== null) {
    return {
      ...state,
      currentInput: formatted,
      waitingForSecondOperand: false,
      justEvaluated: false,
      expressionPreview: `${state.firstOperand} ${OPERATION_META[state.pendingOp].symbol} ${res.expression}`,
      error: null,
    };
  }

  return {
    currentInput: formatted,
    firstOperand: null,
    pendingOp: null,
    waitingForSecondOperand: false,
    justEvaluated: true,
    expressionPreview: `${res.expression} =`,
    error: null,
  };
}

export function applyPercentageSuccess(
  state: KeypadState,
  res: CalculateResponse,
  isContextualBinary: boolean,
): KeypadState {
  const formatted = formatNumericResult(res.result);
  if (isContextualBinary && state.pendingOp !== null && state.firstOperand !== null) {
    return {
      ...state,
      currentInput: formatted,
      waitingForSecondOperand: false,
      justEvaluated: false,
      expressionPreview: `${state.firstOperand} ${OPERATION_META[state.pendingOp].symbol} ${formatted}`,
      error: null,
    };
  }

  return {
    currentInput: formatted,
    firstOperand: null,
    pendingOp: null,
    waitingForSecondOperand: false,
    justEvaluated: true,
    expressionPreview: `${res.expression} =`,
    error: null,
  };
}

export function createHistoryEntry(res: CalculateResponse, id: string): HistoryEntry {
  return {
    id,
    operation: res.operation,
    expression: res.expression,
    result: res.result,
    formattedResult: formatNumericResult(res.result),
  };
}
