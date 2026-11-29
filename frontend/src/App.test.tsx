import { act, render, screen, waitFor, within } from '@testing-library/react';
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

  it('uses the next digit as a new operand when a chained request is still pending', async () => {
    const user = userEvent.setup();
    let finishFirst!: (response: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce(Response.json({
        operation: 'add', a: 5, b: 4, result: 9, expression: '5 + 4',
      }));
    render(<App />);

    await user.keyboard('2+3+4=');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toBe('{"operation":"add","a":2,"b":3}');

    finishFirst(Response.json({
      operation: 'add', a: 2, b: 3, result: 5, expression: '2 + 3',
    }));
    const readout = screen.getByRole('status', { name: 'Calculation result' });
    await waitFor(() => expect(readout.textContent).toBe('9'));
    expect(fetchSpy.mock.calls[1]?.[1]?.body).toBe('{"operation":"add","a":5,"b":4}');
  });

  it('clears queued keys and ignores a late response after All Clear', async () => {
    const user = userEvent.setup();
    let finishFirst!: (response: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce(Response.json({
        operation: 'sqrt', a: 25, result: 5, expression: '√25',
      }));
    render(<App />);
    const readout = screen.getByRole('status', { name: 'Calculation result' });

    await user.keyboard('2+3+4={Escape}25r');
    expect(fetchSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await waitFor(() => expect(readout.textContent).toBe('5'));

    await act(async () => {
      finishFirst(Response.json({
        operation: 'add', a: 2, b: 3, result: 5, expression: '2 + 3',
      }));
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('button', { name: /^Recall/ })).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends entered digits as exact JSON operands and displays the returned expression', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"operation":"subtract","a":9007199254740993,"b":9007199254740992,"result":1,"expression":"9007199254740993 − 9007199254740992"}',
    ));
    render(<App />);

    await user.keyboard('9007199254740993-9007199254740992=');
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toBe(
      '{"operation":"subtract","a":9007199254740993,"b":9007199254740992}',
    );
    await screen.findByText('9007199254740993 − 9007199254740992 =');
    expect(screen.getByRole('status', { name: 'Calculation result' }).textContent).toBe('1');
  });

  it('starts fresh when editing a recalled value in scientific notation', async () => {
    const user = userEvent.setup();
    const fetchSpy = mockFetchSequence([
      () => ({ json: { operation: 'power', a: 10, b: 21, result: 1e21, expression: '10 ^ 21' } }),
      (body) => {
        expect(body).toEqual({ operation: 'add', a: 0.2, b: 1 });
        return { json: { operation: 'add', a: 0.2, b: 1, result: 1.2, expression: '0.2 + 1' } };
      },
    ]);
    render(<App />);
    const readout = screen.getByRole('status', { name: 'Calculation result' });

    await user.keyboard('10^21=');
    await user.click(await screen.findByRole('button', { name: /^Recall/ }));
    expect(readout.textContent).toBe('1e+21');
    await user.keyboard('.');
    expect(readout.textContent).toBe('0.');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await user.keyboard('2+1=');
    await waitFor(() => expect(readout.textContent).toBe('1.2'));
  });
});
