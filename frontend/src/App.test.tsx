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

  it('validates Form mode inputs, hides Second number for sqrt, handles optional percentage, and submits to backend', async () => {
    const user = userEvent.setup();
    mockFetchSequence([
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
      (body) => {
        expect(body).toEqual({ operation: 'percentage', a: 80 });
        return {
          json: {
            operation: 'percentage',
            a: 80,
            result: 0.8,
            expression: '80%',
          },
        };
      },
    ]);

    render(<App />);

    // Switch via ArrowRight keyboard navigation on tablist
    const keypadTab = screen.getByRole('tab', { name: 'Keypad' });
    keypadTab.focus();
    await user.keyboard('{ArrowRight}');

    const formTab = screen.getByRole('tab', { name: 'Form' });
    expect(formTab).toHaveAttribute('aria-selected', 'true');

    const firstInput = screen.getByLabelText('First number');
    const opSelect = screen.getByLabelText('Operation');
    const submitBtn = screen.getByRole('button', { name: 'Calculate' });

    // Submit empty -> client validation focuses First number and shows alerts
    await user.click(submitBtn);
    expect(firstInput).toHaveAttribute('aria-invalid', 'true');
    expect(firstInput).toHaveFocus();
    const initialAlerts = screen.getAllByRole('alert');
    expect(initialAlerts[0]).toHaveTextContent(/Enter a first number/i);

    // Fix First number -> error clears on input
    await user.type(firstInput, '-9');
    expect(firstInput).toHaveAttribute('aria-invalid', 'false');

    // Select sqrt -> Second number is hidden
    await user.selectOptions(opSelect, 'sqrt');
    expect(screen.queryByLabelText(/Second number/i)).not.toBeInTheDocument();

    // Submit negative sqrt -> backend 422 DOMAIN_ERROR alert
    await user.click(submitBtn);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('DOMAIN_ERROR');
    expect(alert).toHaveTextContent(
      'cannot take square root of a negative number',
    );

    // Changing operation clears stale backend alert banner immediately
    await user.selectOptions(opSelect, 'percentage');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByLabelText('Second number (optional)'),
    ).toBeInTheDocument();
    await user.clear(firstInput);
    await user.type(firstInput, '80');
    expect(
      screen.getByText('Unary mode: 80% (80 ÷ 100)'),
    ).toBeInTheDocument();

    await user.click(submitBtn);
    const readout = screen.getByRole('status', { name: 'Calculation result' });
    await waitFor(() => expect(readout).toHaveTextContent('0.8'));

    // Recall from history in Form mode populates First number
    const historyAside = screen.getByRole('complementary', { name: 'History' });
    await user.click(
      within(historyAside).getByRole('button', { name: /Recall 80% = 0\.8/i }),
    );
    expect(firstInput).toHaveValue('0.8');

    // Allows pasting valid decimal into Form input
    const secondInput = screen.getByLabelText('Second number (optional)');
    await user.click(secondInput);
    await user.paste('25');
    expect(secondInput).toHaveValue('25');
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
