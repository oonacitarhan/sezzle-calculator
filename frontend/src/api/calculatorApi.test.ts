import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CalculatorApiError,
  calculate,
  isAbortError,
  resolveCalculateUrl,
} from './calculatorApi.ts';

describe('calculatorApi', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves relative URL by default and normalizes custom base URLs', () => {
    expect(resolveCalculateUrl('')).toBe('/api/v1/calculate');
    expect(resolveCalculateUrl('  ')).toBe('/api/v1/calculate');
    expect(resolveCalculateUrl('http://127.0.0.1:8080/')).toBe(
      'http://127.0.0.1:8080/api/v1/calculate',
    );
    expect(resolveCalculateUrl('https://calc.example.com///')).toBe(
      'https://calc.example.com/api/v1/calculate',
    );
  });

  it('sends POST /api/v1/calculate with b=0 preserved and omits b when undefined', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            operation: 'add',
            a: 5,
            b: 0,
            result: 5,
            expression: '5 + 0',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            operation: 'sqrt',
            a: 9,
            result: 3,
            expression: '√9',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const binaryRes = await calculate({ operation: 'add', a: 5, b: 0 });
    expect(binaryRes.result).toBe(5);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/calculate',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'add', a: 5, b: 0 }),
      }),
    );

    const unaryRes = await calculate({ operation: 'sqrt', a: 9 });
    expect(unaryRes.result).toBe(3);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/calculate',
      expect.objectContaining({
        body: JSON.stringify({ operation: 'sqrt', a: 9 }),
      }),
    );
  });

  it('throws structured CalculatorApiError when backend returns error envelope', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'DIVISION_BY_ZERO',
            message: 'cannot divide by zero',
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      calculate({ operation: 'divide', a: 10, b: 0 }),
    ).rejects.toMatchObject({
      name: 'CalculatorApiError',
      code: 'DIVISION_BY_ZERO',
      status: 422,
      message: 'cannot divide by zero',
    });
  });

  it('handles non-JSON HTTP errors and invalid success payloads cleanly', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      );

    await expect(
      calculate({ operation: 'add', a: 1, b: 2 }),
    ).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      status: 502,
    });

    await expect(
      calculate({ operation: 'add', a: 1, b: 2 }),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 200,
    });
  });

  it('wraps network failures and rethrows AbortError untouched', async () => {
    const abortErr = new DOMException('Aborted', 'AbortError');
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(abortErr);

    await expect(
      calculate({ operation: 'add', a: 1, b: 2 }),
    ).rejects.toBeInstanceOf(CalculatorApiError);

    try {
      await calculate({ operation: 'add', a: 1, b: 2 });
      expect.unreachable('Expected AbortError');
    } catch (err) {
      expect(isAbortError(err)).toBe(true);
    }
  });
});
