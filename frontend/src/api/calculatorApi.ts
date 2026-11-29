export type BinaryOperation =
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'
  | 'power';

export type Operation = BinaryOperation | 'sqrt' | 'percentage';

export interface CalculateRequest {
  operation: Operation;
  a: string | number;
  b?: string | number;
}

export interface CalculateResponse {
  operation: Operation;
  a: number;
  b?: number;
  result: number;
  expression: string;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error: ApiErrorDetail;
}

export class CalculatorApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'CalculatorApiError';
    this.code = code;
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError';
}

export function resolveCalculateUrl(baseUrl?: string): string {
  const configured = (baseUrl ?? import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (!configured) {
    return '/api/v1/calculate';
  }
  return `${configured.replace(/\/+$/, '')}/api/v1/calculate`;
}

function isApiErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const err = (value as { error: unknown }).error;
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { code?: unknown }).code === 'string' &&
    typeof (err as { message?: unknown }).message === 'string'
  );
}

function isCalculateResponse(value: unknown): value is CalculateResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.operation === 'string' &&
    typeof candidate.a === 'number' &&
    Number.isFinite(candidate.a) &&
    typeof candidate.result === 'number' &&
    Number.isFinite(candidate.result) &&
    typeof candidate.expression === 'string'
  );
}

export interface CalculateOptions {
  signal?: AbortSignal;
  baseUrl?: string;
}

const JSON_NUMBER = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;

function encodeOperand(value: string | number): string {
  const token = String(value);
  if (token.trim() !== token || !JSON_NUMBER.test(token) || !Number.isFinite(Number(token))) {
    throw new CalculatorApiError('Enter a valid number.', 'INVALID_INPUT', 0);
  }
  return token;
}

export async function calculate(
  payload: CalculateRequest,
  options: CalculateOptions = {},
): Promise<CalculateResponse> {
  const url = resolveCalculateUrl(options.baseUrl);
  // Keep validated decimal literals as JSON numbers without rounding in JavaScript.
  const a = encodeOperand(payload.a);
  const b = payload.b === undefined ? '' : `,"b":${encodeOperand(payload.b)}`;
  const body = `{"operation":${JSON.stringify(payload.operation)},"a":${a}${b}}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body,
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new CalculatorApiError(
      'Unable to reach the calculator service. Check that the server is running and try again.',
      'NETWORK_ERROR',
      0,
    );
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
  }

  if (!response.ok) {
    if (isApiErrorEnvelope(parsed)) {
      throw new CalculatorApiError(
        parsed.error.message,
        parsed.error.code,
        response.status,
      );
    }
    throw new CalculatorApiError(
      `Calculation request failed with HTTP ${response.status}.`,
      'HTTP_ERROR',
      response.status,
    );
  }

  if (!isCalculateResponse(parsed)) {
    throw new CalculatorApiError(
      'Received an unexpected response from the calculator service.',
      'INVALID_RESPONSE',
      response.status,
    );
  }

  return parsed;
}
