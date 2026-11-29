import { describe, expect, it } from 'vitest';
import {
  INITIAL_KEYPAD_STATE,
  applyChainedOperatorSuccess,
  applyEqualsSuccess,
  applyPercentageSuccess,
  applySqrtSuccess,
  backspace,
  clearAll,
  describeFormPreview,
  formatNumericResult,
  inputDecimal,
  inputDigit,
  parseStrictNumber,
  recallValue,
  stageBinaryOperator,
  switchPendingOperator,
  toggleSign,
} from './state.ts';

describe('calculator state & validation helpers', () => {
  it('parses valid strict numbers and rejects invalid/infinite strings', () => {
    expect(parseStrictNumber(' 42.5 ', 'first number')).toEqual({
      ok: true,
      value: 42.5,
    });
    expect(parseStrictNumber('-0', 'first number')).toEqual({
      ok: true,
      value: 0,
    });
    expect(parseStrictNumber('1e3', 'first number')).toEqual({
      ok: true,
      value: 1000,
    });

    expect(parseStrictNumber('', 'first number').ok).toBe(false);
    expect(parseStrictNumber('abc', 'first number').ok).toBe(false);
    expect(parseStrictNumber('Infinity', 'first number').ok).toBe(false);
    expect(parseStrictNumber('NaN', 'first number').ok).toBe(false);
    expect(parseStrictNumber('0x10', 'first number').ok).toBe(false);
    expect(parseStrictNumber('1e500', 'first number').ok).toBe(false);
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

    s = stageBinaryOperator(inputDigit(s, '8'), 'add');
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

  it('applies chained operator, equals, sqrt, and unary/contextual percentage results', () => {
    const chained = applyChainedOperatorSuccess(
      { operation: 'add', a: 5, b: 3, result: 8, expression: '5 + 3' },
      'multiply',
    );
    expect(chained.firstOperand).toBe(8);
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

    const staged = stageBinaryOperator(
      inputDigit(INITIAL_KEYPAD_STATE, '200'.slice(0, 1)),
      'add',
    );
    const withFirst200 = { ...staged, firstOperand: 200 };
    const contextualPct = applyPercentageSuccess(
      withFirst200,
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
    expect(contextualPct.firstOperand).toBe(200);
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

  it('builds form previews for sqrt, unary percentage, binary percentage, and binary ops', () => {
    expect(describeFormPreview('sqrt', '9', '')).toBe('Preview: √9');
    expect(describeFormPreview('percentage', '50', '')).toBe(
      'Unary mode: 50% (50 ÷ 100)',
    );
    expect(describeFormPreview('percentage', '200', '15')).toBe(
      'Binary mode: 15% of 200',
    );
    expect(describeFormPreview('power', '2', '10')).toBe('Preview: 2 ^ 10');
  });
});
