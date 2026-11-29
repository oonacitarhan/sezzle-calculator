import { describe, expect, it } from 'vitest';
import {
  INITIAL_KEYPAD_STATE,
  applyChainedOperatorSuccess,
  applyEqualsSuccess,
  applyPercentageSuccess,
  applySqrtSuccess,
  backspace,
  clearAll,
  formatNumericResult,
  inputDecimal,
  inputDigit,
  parseKeypadInput,
  recallValue,
  stageBinaryOperator,
  switchPendingOperator,
  toggleSign,
} from './state.ts';

describe('calculator state & validation helpers', () => {
  it('parses valid strict numbers and rejects invalid/infinite strings', () => {
    expect(parseKeypadInput(' 42.5 ')).toEqual({
      ok: true,
      value: '42.5',
    });
    expect(parseKeypadInput('-0')).toEqual({
      ok: true,
      value: '0',
    });
    expect(parseKeypadInput('1e3')).toEqual({ ok: true, value: '1e3' });
    expect(parseKeypadInput('-.1')).toEqual({ ok: true, value: '-0.1' });
    expect(parseKeypadInput('9007199254740993.')).toEqual({ ok: true, value: '9007199254740993' });

    expect(parseKeypadInput('').ok).toBe(false);
    expect(parseKeypadInput('abc').ok).toBe(false);
    expect(parseKeypadInput('Infinity').ok).toBe(false);
    expect(parseKeypadInput('NaN').ok).toBe(false);
    expect(parseKeypadInput('0x10').ok).toBe(false);
    expect(parseKeypadInput('1e500').ok).toBe(false);
    expect(parseKeypadInput('1e+21.').ok).toBe(false);
  });

  it('normalizes -0 when formatting numeric results', () => {
    expect(formatNumericResult(-0)).toBe('0');
    expect(formatNumericResult(0.3)).toBe('0.3');
  });

  it('handles digit, decimal, sign toggle, backspace, clear, and recall transitions', () => {
    let s = INITIAL_KEYPAD_STATE;
    s = inputDigit(s, '5');
    s = inputDecimal(s);
    s = inputDecimal(s); // second decimal ignored
    s = inputDigit(s, '2');
    expect(s.currentInput).toBe('5.2');

    s = toggleSign(s);
    expect(s.currentInput).toBe('-5.2');
    s = toggleSign(s);
    expect(s.currentInput).toBe('5.2');

    s = backspace(s);
    expect(s.currentInput).toBe('5.');
    s = backspace(s);
    expect(s.currentInput).toBe('5');
    s = backspace(s);
    expect(s.currentInput).toBe('0');

    s = stageBinaryOperator('add', '8');
    expect(s.waitingForSecondOperand).toBe(true);
    expect(s.expressionPreview).toBe('8 +');

    s = switchPendingOperator(s, 'multiply');
    expect(s.pendingOp).toBe('multiply');
    expect(s.expressionPreview).toBe('8 ×');

    s = recallValue(s, 12);
    expect(s.currentInput).toBe('12');
    expect(s.waitingForSecondOperand).toBe(false);

    s = clearAll();
    expect(s).toEqual(INITIAL_KEYPAD_STATE);
  });

  it('starts a signed second operand at negative zero', () => {
    const staged = stageBinaryOperator('add', '5');
    const negative = toggleSign(staged);
    expect(negative.currentInput).toBe('-0');
    expect(inputDigit(negative, '2').currentInput).toBe('-2');
    expect(toggleSign(negative).currentInput).toBe('0');
    expect(inputDigit(toggleSign(INITIAL_KEYPAD_STATE), '5').currentInput).toBe('-5');
  });

  it('starts fresh for digit, decimal, and backspace on scientific notation', () => {
    const recalled = recallValue(stageBinaryOperator('add', '2'), 1e21);
    expect(inputDigit(recalled, '4').currentInput).toBe('4');
    expect(inputDecimal(recalled).currentInput).toBe('0.');
    expect(backspace(recalled).currentInput).toBe('0');
    expect(inputDigit(recalled, '4').pendingOp).toBe('add');
    expect(toggleSign(recalled).currentInput).toBe('-1e+21');
  });

  it('applies chained operator, equals, sqrt, and unary/contextual percentage results', () => {
    const chained = applyChainedOperatorSuccess(
      { operation: 'add', a: 5, b: 3, result: 8, expression: '5 + 3' },
      'multiply',
    );
    expect(chained.firstOperand).toBe('8');
    expect(chained.pendingOp).toBe('multiply');
    expect(chained.waitingForSecondOperand).toBe(true);
    expect(chained.expressionPreview).toBe('8 ×');

    const eq = applyEqualsSuccess({
      operation: 'multiply',
      a: 8,
      b: 2,
      result: 16,
      expression: '8 × 2',
    });
    expect(eq.currentInput).toBe('16');
    expect(eq.justEvaluated).toBe(true);
    expect(eq.expressionPreview).toBe('8 × 2 =');

    const unarySqrt = applySqrtSuccess(INITIAL_KEYPAD_STATE, {
      operation: 'sqrt',
      a: 9,
      result: 3,
      expression: '√9',
    });
    expect(unarySqrt.currentInput).toBe('3');
    expect(unarySqrt.justEvaluated).toBe(true);

    const staged = stageBinaryOperator('add', '200');
    const contextualPct = applyPercentageSuccess(
      staged,
      {
        operation: 'percentage',
        a: 200,
        b: 15,
        result: 30,
        expression: '15% of 200',
      },
      true,
    );
    expect(contextualPct.currentInput).toBe('30');
    expect(contextualPct.pendingOp).toBe('add');
    expect(contextualPct.firstOperand).toBe('200');
    expect(contextualPct.expressionPreview).toBe('200 + 30');

    const unaryPct = applyPercentageSuccess(
      INITIAL_KEYPAD_STATE,
      {
        operation: 'percentage',
        a: 50,
        result: 0.5,
        expression: '50%',
      },
      false,
    );
    expect(unaryPct.currentInput).toBe('0.5');
    expect(unaryPct.justEvaluated).toBe(true);
  });
});
