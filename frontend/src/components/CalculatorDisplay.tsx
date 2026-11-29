export interface CalculatorDisplayProps {
  value: string;
  expression: string;
  isLoading: boolean;
  error: string | null;
  errorCode?: string | null;
}

export function CalculatorDisplay({
  value,
  expression,
  isLoading,
  error,
  errorCode = null,
}: CalculatorDisplayProps) {
  return (
    <div className="display-region">
      <div className="calculator-display">
        <div className="display-meta-row">
          {isLoading ? (
            <span className="display-status">Calculating…</span>
          ) : (
            <span className="display-status" aria-hidden="true" />
          )}
          <p className="display-expression">
            {expression ? expression : '\u00A0'}
          </p>
        </div>
        <output
          className="display-value"
          aria-label="Calculation result"
          aria-live="polite"
          aria-atomic="true"
        >
          {value}
        </output>
      </div>

      {error ? (
        <div className="error-banner" role="alert">
          <svg
            className="error-icon"
            width="18"
            height="18"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zm-.75-11.5a.75.75 0 011.5 0v4.25a.75.75 0 01-1.5 0V6.5zm.75 7.75a1 1 0 100-2 1 1 0 000 2z"
              clipRule="evenodd"
            />
          </svg>
          <div className="error-content">
            {errorCode ? <span className="error-code">{errorCode}</span> : null}
            <span>{error}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
