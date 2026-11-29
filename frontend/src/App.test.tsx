import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';

function mockFetchSequence(
  handlers: Array<
    (body: { operation: string; a: number; b?: number }) => {
      status?: number;
      json: unknown;
    }
  >,
) {
  let callIndex = 0;
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      operation: string;
      a: number;
      b?: number;
    };
    const handler = handlers[callIndex];
    callIndex += 1;
    if (!handler) {
      throw new Error(`Unexpected fetch call #${callIndex}: ${JSON.stringify(body)}`);
    }
    const { status = 200, json } = handler(body);
    return new Response(JSON.stringify(json), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('App integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('performs basic arithmetic, chaining, sqrt, unary %, and contextual binary % via backend API', async () => {
    const user = userEvent.setup();
    const fetchSpy = mockFetchSequence([
      // 5 + 3 × 2 =
      (body) => {
        expect(body).toEqual({ operation: 'add', a: 5, b: 3 });
        return {
          json: { operation: 'add', a: 5, b: 3, result: 8, expression: '5 + 3' },
        };
      },
      (body) => {
        expect(body).toEqual({ operation: 'multiply', a: 8, b: 2 });
        return {
          json: {
            operation: 'multiply',
            a: 8,
            b: 2,
            result: 16,
            expression: '8 × 2',
          },
        };
      },
      // √16 -> 4
      (body) => {
        expect(body).toEqual({ operation: 'sqrt', a: 16 });
        return {
          json: { operation: 'sqrt', a: 16, result: 4, expression: '√16' },
        };
      },
      // 50 % -> 0.5
      (body) => {
        expect(body).toEqual({ operation: 'percentage', a: 50 });
        return {
          json: { operation: 'percentage', a: 50, result: 0.5, expression: '50%' },
        };
      },
      // 200 + 15 % = -> percentage(200, 15)=30, then add(200, 30)=230
      (body) => {
        expect(body).toEqual({ operation: 'percentage', a: 200, b: 15 });
        return {
          json: {
            operation: 'percentage',
            a: 200,
            b: 15,
            result: 30,
            expression: '15% of 200',
          },
        };
      },
      (body) => {
        expect(body).toEqual({ operation: 'add', a: 200, b: 30 });
        return {
          json: {
            operation: 'add',
            a: 200,
            b: 30,
            result: 230,
            expression: '200 + 30',
          },
        };
      },
    ]);

    render(<App />);

    const readout = screen.getByRole('status', { name: 'Calculation result' });
    expect(readout).toHaveTextContent('0');

    // Chaining: 5 + 3 × 2 =
    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: '3' }));
    await user.click(screen.getByRole('button', { name: 'Multiply' }));
    await waitFor(() => expect(readout).toHaveTextContent('8'));

    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: 'Equals' }));
    await waitFor(() => expect(readout).toHaveTextContent('16'));

    // Unary sqrt on 16 -> 4
    await user.click(screen.getByRole('button', { name: 'Square root' }));
    await waitFor(() => expect(readout).toHaveTextContent('4'));

    // Unary percentage: 50 % -> 0.5
    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: '0' }));
    await user.click(screen.getByRole('button', { name: 'Percentage' }));
    await waitFor(() => expect(readout).toHaveTextContent('0.5'));

    // Binary contextual percentage: 200 + 15 % = -> 230
    await user.click(screen.getByRole('button', { name: 'All clear' }));
    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: '0' }));
    await user.click(screen.getByRole('button', { name: '0' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: '1' }));
    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: 'Percentage' }));
    await waitFor(() => expect(readout).toHaveTextContent('30'));

    await user.click(screen.getByRole('button', { name: 'Equals' }));
    await waitFor(() => expect(readout).toHaveTextContent('230'));
    expect(fetchSpy).toHaveBeenCalledTimes(6);

    // History tape has entries and recalls result into active input
    const historyAside = screen.getByRole('complementary', { name: 'History' });
    const recallBtn = within(historyAside).getByRole('button', {
      name: /Recall 8 × 2 = 16/i,
    });
    await user.click(recallBtn);
    expect(readout).toHaveTextContent('16');

    await user.click(within(historyAside).getByRole('button', { name: 'Clear' }));
    expect(
      within(historyAside).getByText(/Calculations appear here/i),
    ).toBeInTheDocument();
  });

  it('supports physical keyboard shortcuts and displays backend 422 errors in role="alert"', async () => {
    const user = userEvent.setup();
    mockFetchSequence([
      (body) => {
        expect(body).toEqual({ operation: 'divide', a: 10, b: 0 });
        return {
          status: 422,
          json: {
            error: {
              code: 'DIVISION_BY_ZERO',
              message: 'cannot divide by zero',
            },
          },
        };
      },
    ]);

    render(<App />);
    const readout = screen.getByRole('status', { name: 'Calculation result' });

    await user.keyboard('10/0=');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('DIVISION_BY_ZERO');
    expect(alert).toHaveTextContent('cannot divide by zero');

    await user.keyboard('{Escape}');
    expect(readout).toHaveTextContent('0');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('supports power, repeat equals, negative sqrt DOMAIN_ERROR recovery, and omits Form mode & shortcuts hint', async () => {
    const user = userEvent.setup();
    mockFetchSequence([
      (body) => {
        expect(body).toEqual({ operation: 'power', a: 2, b: 8 });
        return {
          json: {
            operation: 'power',
            a: 2,
            b: 8,
            result: 256,
            expression: '2 ^ 8',
          },
        };
      },
      (body) => {
        expect(body).toEqual({ operation: 'power', a: 256, b: 8 });
        return {
          json: {
            operation: 'power',
            a: 256,
            b: 8,
            result: 18446744073709551616,
            expression: '256 ^ 8',
          },
        };
      },
      (body) => {
        expect(body).toEqual({ operation: 'sqrt', a: -9 });
        return {
          status: 422,
          json: {
            error: {
              code: 'DOMAIN_ERROR',
              message: 'cannot take square root of a negative number',
            },
          },
        };
      },
    ]);

    render(<App />);

    expect(screen.queryByRole('tab', { name: 'Form' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Keypad' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Shortcuts:/i)).not.toBeInTheDocument();

    const readout = screen.getByRole('status', { name: 'Calculation result' });

    // Power: 2 ^ 8 = 256, then repeat equals -> 256 ^ 8
    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: 'Power' }));
    await user.click(screen.getByRole('button', { name: '8' }));
    await user.click(screen.getByRole('button', { name: 'Equals' }));
    await waitFor(() => expect(readout).toHaveTextContent('256'));

    await user.click(screen.getByRole('button', { name: 'Equals' }));
    await waitFor(() =>
      expect(readout).toHaveTextContent('18446744073709552000'),
    );

    // Negative sqrt via +/- and sqrt key -> 422 DOMAIN_ERROR alert, cleared on next digit
    await user.click(screen.getByRole('button', { name: '9' }));
    await user.click(screen.getByRole('button', { name: 'Toggle sign' }));
    await user.click(screen.getByRole('button', { name: 'Square root' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('DOMAIN_ERROR');
    expect(alert).toHaveTextContent(
      'cannot take square root of a negative number',
    );

    await user.click(screen.getByRole('button', { name: '4' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(readout).toHaveTextContent('4');
  });

  it('aborts superseded in-flight requests cleanly without showing an error', async () => {
    const user = userEvent.setup();
    let rejectFirst!: (err: unknown) => void;
    let callCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((_resolve, reject) => {
          rejectFirst = reject;
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }
      return new Response(
        JSON.stringify({
          operation: 'sqrt',
          a: 25,
          result: 5,
          expression: '√25',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    render(<App />);
    const readout = screen.getByRole('status', { name: 'Calculation result' });

    await user.keyboard('9r');
    await user.keyboard('25r');

    await waitFor(() => expect(readout).toHaveTextContent('5'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(typeof rejectFirst).toBe('function');
  });
});
