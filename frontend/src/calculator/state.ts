import type {
  BinaryOperation,
  CalculateResponse,
  Operation,
} from '../api/calculatorApi.ts';

export type OperationArity = 'binary' | 'unary' | 'unary_or_binary';

export interface OperationMetadata {
  id: Operation;
  label: string;
  symbol: string;
  arity: OperationArity;
  selectLabel: string;
}

export const OPERATION_LIST: readonly OperationMetadata[] = [
  { id: 'add', label: 'Add', symbol: '+', arity: 'binary', selectLabel: 'Add (+)' },
  { id: 'subtract', label: 'Subtract', symbol: '−', arity: 'binary', selectLabel: 'Subtract (−)' },
  { id: 'multiply', label: 'Multiply', symbol: '×', arity: 'binary', selectLabel: 'Multiply (×)' },
  { id: 'divide', label: 'Divide', symbol: '÷', arity: 'binary', selectLabel: 'Divide (÷)' },
  { id: 'power', label: 'Power', symbol: '^', arity: 'binary', selectLabel: 'Power (xʸ)' },
  { id: 'sqrt', label: 'Square root', symbol: '√', arity: 'unary', selectLabel: 'Square root (√)' },
  {
    id: 'percentage',
    label: 'Percentage',
    symbol: '%',
    arity: 'unary_or_binary',
    selectLabel: 'Percentage (%)',
  },
] as const;

export const OPERATION_META: Record<Operation, OperationMetadata> = {
  add: OPERATION_LIST[0]!,
  subtract: OPERATION_LIST[1]!,
  multiply: OPERATION_LIST[2]!,
  divide: OPERATION_LIST[3]!,
  power: OPERATION_LIST[4]!,
  sqrt: OPERATION_LIST[5]!,
  percentage: OPERATION_LIST[6]!,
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
  firstOperand: number | null;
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
  | { ok: true; value: number }
  | { ok: false; error: string };

export function parseStrictNumber(raw: string, fieldName = 'value'): ParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: `Enter a ${fieldName}, such as 12 or -3.5.`,
    };
  }
  if (!STRICT_NUMBER_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: `Enter a valid decimal number for ${fieldName} (for example 42 or -3.5).`,
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return {
      ok: false,
      error: `The ${fieldName} is outside the representable numeric range.`,
    };
  }
  return { ok: true, value: normalizeZero(parsed) };
}

export function parseKeypadInput(raw: string): number {
  const parsed = parseStrictNumber(raw);
  return parsed.ok ? parsed.value : 0;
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
    const toggled = state.currentInput.startsWith('-')
      ? state.currentInput.slice(1)
      : state.currentInput === '0'
        ? '-0'
        : `-${state.currentInput}`;
    return {
      ...state,
      currentInput: toggled,
      waitingForSecondOperand: false,
      error: null,
    };
  }

  if (state.currentInput === '0') {
    return {
      ...state,
      justEvaluated: false,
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
  state: KeypadState,
  op: BinaryOperation,
): KeypadState {
  const firstOperand = parseKeypadInput(state.currentInput);
  return {
    currentInput: formatNumericResult(firstOperand),
    firstOperand,
    pendingOp: op,
    waitingForSecondOperand: true,
    justEvaluated: false,
    expressionPreview: `${formatNumericResult(firstOperand)} ${OPERATION_META[op].symbol}`,
    error: null,
  };
}

export function switchPendingOperator(
  state: KeypadState,
  op: BinaryOperation,
): KeypadState {
  const base = state.firstOperand ?? parseKeypadInput(state.currentInput);
  return {
    ...state,
    pendingOp: op,
    expressionPreview: `${formatNumericResult(base)} ${OPERATION_META[op].symbol}`,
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
    firstOperand: res.result,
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
    firstOperand: res.result,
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
      expressionPreview: `${formatNumericResult(state.firstOperand)} ${OPERATION_META[state.pendingOp].symbol} ${res.expression}`,
      error: null,
    };
  }

  return {
    currentInput: formatted,
    firstOperand: res.result,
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
      expressionPreview: `${formatNumericResult(state.firstOperand)} ${OPERATION_META[state.pendingOp].symbol} ${formatted}`,
      error: null,
    };
  }

  return {
    currentInput: formatted,
    firstOperand: res.result,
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

export function describeFormPreview(
  operation: Operation,
  rawA: string,
  rawB: string,
): string {
  const aDisplay = rawA.trim() || 'a';
  const bDisplay = rawB.trim();
  if (operation === 'sqrt') {
    return `Preview: √${aDisplay}`;
  }
  if (operation === 'percentage') {
    return bDisplay
      ? `Binary mode: ${bDisplay}% of ${aDisplay}`
      : `Unary mode: ${aDisplay}% (${aDisplay} ÷ 100)`;
  }
  return `Preview: ${aDisplay} ${OPERATION_META[operation].symbol} ${bDisplay || 'b'}`;
}
