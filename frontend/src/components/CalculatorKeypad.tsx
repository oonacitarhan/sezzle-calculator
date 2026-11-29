import type { BinaryOperation } from '../api/calculatorApi.ts';

export interface CalculatorKeypadProps {
  pendingOp: BinaryOperation | null;
  onDigit: (digit: string) => void;
  onDecimal: () => void;
  onToggleSign: () => void;
  onBackspace: () => void;
  onClear: () => void;
  onBinaryOp: (op: BinaryOperation) => void;
  onSqrt: () => void;
  onPercentage: () => void;
  onEquals: () => void;
}

export function CalculatorKeypad({
  pendingOp,
  onDigit,
  onDecimal,
  onToggleSign,
  onBackspace,
  onClear,
  onBinaryOp,
  onSqrt,
  onPercentage,
  onEquals,
}: CalculatorKeypadProps) {
  return (
    <div className="keypad-wrapper">
      <div className="keypad-grid" role="group" aria-label="Calculator keypad">
        <button
          type="button"
          className="key-btn key-util"
          aria-label="All clear"
          onClick={onClear}
        >
          <span aria-hidden="true">AC</span>
        </button>
        <button
          type="button"
          className="key-btn key-util"
          aria-label="Toggle sign"
          onClick={onToggleSign}
        >
          ±
        </button>
        <button
          type="button"
          className="key-btn key-op"
          aria-label="Percentage"
          onClick={onPercentage}
        >
          %
        </button>
        <button
          type="button"
          className="key-btn key-op"
          aria-label="Divide"
          aria-pressed={pendingOp === 'divide'}
          onClick={() => onBinaryOp('divide')}
        >
          ÷
        </button>

        <button
          type="button"
          className="key-btn key-op"
          aria-label="Square root"
          onClick={onSqrt}
        >
          √
        </button>
        <button
          type="button"
          className="key-btn key-op"
          aria-label="Power"
          aria-pressed={pendingOp === 'power'}
          onClick={() => onBinaryOp('power')}
        >
          <span aria-hidden="true">xʸ</span>
        </button>
        <button
          type="button"
          className="key-btn key-util"
          aria-label="Backspace"
          onClick={onBackspace}
        >
          ⌫
        </button>
        <button
          type="button"
          className="key-btn key-op"
          aria-label="Multiply"
          aria-pressed={pendingOp === 'multiply'}
          onClick={() => onBinaryOp('multiply')}
        >
          ×
        </button>

        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('7')}
        >
          7
        </button>
        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('8')}
        >
          8
        </button>
        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('9')}
        >
          9
        </button>
        <button
          type="button"
          className="key-btn key-op"
          aria-label="Subtract"
          aria-pressed={pendingOp === 'subtract'}
          onClick={() => onBinaryOp('subtract')}
        >
          −
        </button>

        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('4')}
        >
          4
        </button>
        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('5')}
        >
          5
        </button>
        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('6')}
        >
          6
        </button>
        <button
          type="button"
          className="key-btn key-op"
          aria-label="Add"
          aria-pressed={pendingOp === 'add'}
          onClick={() => onBinaryOp('add')}
        >
          +
        </button>

        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('1')}
        >
          1
        </button>
        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('2')}
        >
          2
        </button>
        <button
          type="button"
          className="key-btn key-num"
          onClick={() => onDigit('3')}
        >
          3
        </button>
        <button
          type="button"
          className="key-btn key-equals"
          aria-label="Equals"
          onClick={onEquals}
        >
          =
        </button>

        <button
          type="button"
          className="key-btn key-num key-zero"
          onClick={() => onDigit('0')}
        >
          0
        </button>
        <button
          type="button"
          className="key-btn key-num"
          aria-label="Decimal point"
          onClick={onDecimal}
        >
          .
        </button>
      </div>

      <p className="keyboard-hint">
        Shortcuts: 0–9, ., +, -, *, /, ^, %, r (√), =, Backspace, Esc
      </p>
    </div>
  );
}
