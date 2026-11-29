# Sezzle Calculator

A full-stack arithmetic calculator built with a **Go REST API microservice** (`backend/`) and a **React + TypeScript frontend** (`frontend/`). Every arithmetic operation is evaluated on the backend over JSON/HTTP, paired with an accessible Braun ET66-inspired keypad interface.

## Features

- **All 7 Arithmetic Operations**:
  - Core: `add` (`+`), `subtract` (`−`), `multiply` (`×`), `divide` (`÷`)
  - Advanced: `power` (`^`), `sqrt` (`√`), `percentage` (`%` — unary `a / 100` or binary `(a / 100) * b`)
- **Calculator Keypad & Keyboard Input**:
  - Classic calculator workflow with operator chaining, repeat `=` evaluation, unary `√`, contextual `%` (e.g., `200 + 15%` evaluates `15% of 200` -> `30` before `+`), sign toggle (`±`), backspace (`⌫`), and all-clear (`AC`).
  - Key presses are processed in order during a calculation. `AC` cancels the active request and clears queued keys. If a calculation fails, the operands stay available for correction and queued keys are cleared.
  - Full physical keyboard support (`0–9`, `.`, `+`, `-`, `*`, `/`, `^`, `%`, `r` for `√`, `=` / `Enter`, `Backspace`, `Esc`).
- **Session History Tape**: Stores up to 50 recent calculations with one-click value recall into the active calculation and a Clear action.
- **Accessible & Responsive UI**: Works on desktop and mobile viewports with `>= 48px` touch targets, `aria-live="polite"` result announcements, and `role="alert"` error banners.

## Tech Stack

- **Backend**: Go `1.26` standard library only (`net/http`, `log/slog`, `math/big`, `encoding/json`) — zero external runtime dependencies.
- **Frontend**: React `19`, TypeScript `5.8`, Vite `6`, Vitest + React Testing Library + `@vitest/coverage-v8`, ESLint.
- **Containerization**: Multi-stage `Dockerfile` (`node:24-alpine` -> `golang:1.26-alpine` -> `gcr.io/distroless/static-debian12:nonroot`) + `compose.yml`.

## Repository Structure

```text
sezzle-calculator/
├── backend/
│   ├── cmd/server/
│   │   ├── main.go              # Entrypoint, env config, graceful shutdown, -healthcheck flag
│   │   └── main_test.go         # Config & healthcheck tests
│   ├── internal/
│   │   ├── calculator/
│   │   │   ├── calculator.go    # Strict JSON Number parser, exact big.Rat + IEEE-754 engine
│   │   │   └── calculator_test.go
│   │   └── httpapi/
│   │       ├── middleware.go    # CORS, security headers, panic recovery, slog request logging
│   │       ├── server.go        # REST handlers, strict JSON body decoder, optional SPA serving
│   │       └── server_test.go
│   └── go.mod
├── frontend/
│   ├── src/
│   │   ├── api/                 # Typed fetch client & tests
│   │   ├── calculator/          # Pure keypad state machine, number parser & tests
│   │   ├── components/          # Display, Keypad, HistoryTape
│   │   ├── styles/              # Design tokens & responsive layout CSS
│   │   ├── App.tsx              # Root workbench & keyboard/API integration
│   │   └── App.test.tsx
│   ├── index.html
│   ├── package.json
│   └── vite.config.ts           # Dev proxy (/api, /health -> 127.0.0.1:8080) & Vitest config
├── Dockerfile
├── compose.yml
├── prompts.md                   # Verbatim prompt history
└── README.md
```

## Prerequisites

- **For Docker run**: Docker Desktop / Docker Engine with Compose v2.
- **For local development**:
  - Go `1.26+` (or run Go commands via the `golang:1.26` Docker image)
  - Node.js `22+` / `24+` and `npm`

## Running the Application

### Option 1: Docker Compose (Recommended Full-Stack)

Builds the production React bundle and statically linked Go binary into a single distroless container serving both the UI and API on `http://127.0.0.1:8080`:

```bash
docker compose up --build
```

To run detached and wait until healthy:

```bash
docker compose up -d --build --wait
```

To stop and remove the container:

```bash
docker compose down
```

Or with plain Docker CLI:

```bash
docker build -t sezzle-calculator .
docker run --rm -p 127.0.0.1:8080:8080 --read-only --cap-drop ALL --security-opt no-new-privileges sezzle-calculator
```

### Option 2: Local Development (Separate Backend + Frontend Dev Server)

1. **Start the Go backend** (listens on `:8080` by default and allows `http://localhost:5173` & `http://127.0.0.1:5173` CORS origins):

   ```bash
   cd backend
   go run ./cmd/server
   ```

2. **Start the Vite frontend dev server** (proxies `/api` and `/health` to `http://127.0.0.1:8080`):

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

   Open `http://localhost:5173` in your browser.

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | TCP port (`1–65535`) the Go HTTP server listens on |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed origins (`*` allows all; empty disables CORS headers) |
| `STATIC_DIR` | `""` | Optional directory of built frontend assets to serve with SPA fallback |
| `VITE_API_BASE_URL` | `""` | Optional frontend override for API origin (defaults to relative `/api/v1/calculate`) |

## REST API Reference

All API error responses use a consistent JSON envelope:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation"
  }
}
```

### Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness/readiness probe (`{"status":"ok"}`) |
| `GET` | `/api/v1/operations` | Lists all 7 supported operations and their metadata |
| `POST` | `/api/v1/calculate` | Evaluates `{"operation": "...", "a": number, "b"?: number}` |
| `POST` | `/api/v1/operations/{operation}` | Evaluates `{"a": number, "b"?: number}` for a path-specified operation |

### `curl` Examples

**Health check**

```bash
curl -s http://127.0.0.1:8080/health
```

```json
{"status":"ok"}
```

**List supported operations**

```bash
curl -s http://127.0.0.1:8080/api/v1/operations
```

```json
{
  "operations": [
    {"name":"add","symbol":"+","arity":"binary","description":"Adds two numbers (a + b)"},
    {"name":"subtract","symbol":"−","arity":"binary","description":"Subtracts b from a (a - b)"},
    {"name":"multiply","symbol":"×","arity":"binary","description":"Multiplies two numbers (a * b)"},
    {"name":"divide","symbol":"÷","arity":"binary","description":"Divides a by b (a / b)"},
    {"name":"power","symbol":"^","arity":"binary","description":"Raises a to the power of b (a ^ b)"},
    {"name":"sqrt","symbol":"√","arity":"unary","description":"Computes the non-negative square root of a"},
    {"name":"percentage","symbol":"%","arity":"unary_or_binary","description":"Computes a / 100 when b is omitted, or (a / 100) * b when b is provided"}
  ]
}
```

**Binary calculation (`POST /api/v1/calculate`)**

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/calculate \
  -H "Content-Type: application/json" \
  -d '{"operation":"add","a":0.1,"b":0.2}'
```

```json
{"operation":"add","a":0.1,"b":0.2,"result":0.3,"expression":"0.1 + 0.2"}
```

**Unary square root (`POST /api/v1/operations/sqrt`)**

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/operations/sqrt \
  -H "Content-Type: application/json" \
  -d '{"a":144}'
```

```json
{"operation":"sqrt","a":144,"result":12,"expression":"√144"}
```

**Unary & binary percentage**

```bash
# Unary: 25% -> 0.25
curl -s -X POST http://127.0.0.1:8080/api/v1/calculate \
  -H "Content-Type: application/json" \
  -d '{"operation":"percentage","a":25}'
# {"operation":"percentage","a":25,"result":0.25,"expression":"25%"}

# Binary: 15% of 200 -> 30
curl -s -X POST http://127.0.0.1:8080/api/v1/calculate \
  -H "Content-Type: application/json" \
  -d '{"operation":"percentage","a":200,"b":15}'
# {"operation":"percentage","a":200,"b":15,"result":30,"expression":"15% of 200"}
```

### Error Responses

| HTTP Status | Error `code` | Trigger Condition |
| --- | --- | --- |
| `400` | `INVALID_REQUEST` | Malformed JSON, non-object body, trailing tokens, unknown fields, or non-numeric/non-finite operand (e.g., `null`, `"123"`, `true`, `1e500`) |
| `400` | `INVALID_INPUT` | Missing `operation`, missing required `a` or `b`, or unexpected `b` on `sqrt` |
| `400` | `UNSUPPORTED_OPERATION` | Operation name outside the 7 supported operations |
| `404` | `NOT_FOUND` | Unknown `/api/*` or `/health/*` route (or unknown asset when `STATIC_DIR` is enabled) |
| `405` | `METHOD_NOT_ALLOWED` | Disallowed HTTP method on a valid route (includes `Allow` header) |
| `413` | `PAYLOAD_TOO_LARGE` | Request body exceeds `4096` bytes |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | Missing or non-`application/json` `Content-Type` header |
| `422` | `DIVISION_BY_ZERO` | `divide` with `b == 0` |
| `422` | `DOMAIN_ERROR` | `sqrt(a < 0)`, `0^(b < 0)`, or `(a < 0)^(non-integer b)` |
| `422` | `OVERFLOW` | Result evaluates to `Inf` or `NaN` |
| `500` | `INTERNAL_ERROR` | Unexpected panic recovered by middleware or response encoding failure |

Example `422` error response:

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/calculate \
  -H "Content-Type: application/json" \
  -d '{"operation":"divide","a":10,"b":0}'
```

```json
{"error":{"code":"DIVISION_BY_ZERO","message":"cannot divide by zero"}}
```

## Design Decisions & Assumptions

1. **Bounded Exact Decimal Arithmetic (`math/big.Rat`) with `float64` Fallback**:
   The keypad sends entered digits as JSON numbers without first rounding them in JavaScript, and the API echoes the operand digits in the response and expression. For `add`, `subtract`, `multiply`, `divide`, and `percentage`, the API uses `math/big.Rat` on operands up to 64 characters with scientific exponents from −30 through 30. This makes common decimal calculations like `0.1 + 0.2 = 0.3` exact before the final conversion. Results use `float64`, and arithmetic outside the rational bounds falls back to `float64`. Chaining, repeat equals, and recalling history reuse the returned result at that precision. Signed zero is normalized to `0`.
2. **Mathematical Domain Semantics**:
   - `0 ^ 0 = 1` following IEEE-754 / Go `math.Pow` convention.
   - `divide` by `0` (`0` or `-0`), `sqrt(a < 0)`, `0 ^ (b < 0)`, and `(a < 0) ^ (non-integer b)` are rejected with HTTP `422` (`DIVISION_BY_ZERO` / `DOMAIN_ERROR`) rather than returning `NaN`/`Inf` or complex numbers.
   - Any calculation producing `Inf` or `NaN` returns `422 OVERFLOW`.
3. **Unary vs. Binary Percentage**:
   `percentage` supports both unary (`b` omitted -> `a / 100`, formatted as `"{a}%"`) and binary (`b` provided -> `(a / 100) * b`, formatted as `"{b}% of {a}"`), supporting both standalone `%` presses and contextual chains like `200 + 15%` in the keypad.
4. **Zero External Go Dependencies**:
   Built entirely with Go's standard library (`net/http` method/path routing in Go 1.22+, `log/slog` structured JSON logs, `math/big`, `encoding/json`) to keep supply-chain surface and binary size minimal.
5. **Strict Request Decoding & Status Semantics**:
   Requires `Content-Type: application/json` (`415` otherwise), caps bodies at `4096` bytes via `http.MaxBytesReader` (`413`), rejects unknown fields and trailing JSON tokens, and validates explicitly supplied operands against the JSON number grammar. Requests with `null` operands return `400 INVALID_REQUEST`. Omit `b` for unary operations. Responses include `"b":0` when a zero operand was supplied.
6. **Hardened Single-Container Deployment**:
   The `Dockerfile` compiles the frontend assets and a static Go binary (`CGO_ENABLED=0`) into `gcr.io/distroless/static-debian12:nonroot`. `compose.yml` binds `127.0.0.1:8080`, runs with a `read_only` root filesystem, drops all Linux capabilities (`cap_drop: ALL`), sets `no-new-privileges:true`, and uses the binary's built-in `-healthcheck` flag so no `curl` or shell is needed in the runtime image.
7. **Braun ET66-Inspired Accessible Frontend**:
   Uses a high-contrast light chassis with a dark `#131b24` readout (`IBM Plex Sans` & `IBM Plex Mono`), `>= 48px` tap targets, `aria-live="polite"` output readout, and `role="alert"` error banners backed by server-side validation. A recalled value in scientific notation can be used directly or have its sign toggled. Pressing a digit, decimal point, or backspace starts editing a fresh operand.

## Testing, Linting & Coverage

All checks below were run directly against the final code.

### Backend (`backend/`)

Verified inside `golang:1.26` and `golangci/golangci-lint:latest`:

```bash
# Formatting, vet, race-enabled tests & coverage (in backend/)
gofmt -l .
go vet ./...
CGO_ENABLED=1 go test -race -v -coverprofile=coverage.out ./...
go tool cover -func=coverage.out

# Linter
golangci-lint run ./...
```

**Measured Backend Results**:

- `gofmt -l .`: 0 unformatted files
- `go vet ./...`: 0 issues
- `golangci-lint run ./...`: `0 issues.`
- All three packages passed `go test -race`.

| Backend package | Statement coverage |
| --- | ---: |
| `cmd/server` | 50.0% |
| `internal/calculator` | 96.9% |
| `internal/httpapi` | 84.8% |
| **Total** | **83.5%** |

### Frontend (`frontend/`)

```bash
cd frontend
npm run typecheck
npm run lint
npm run build
npm run test:coverage
```

**Measured Frontend Results**:

- `npm run typecheck` (`tsc -b --noEmit`): passed (0 errors)
- `npm run lint` (`eslint .`): passed (0 errors)
- `npm run build` (`tsc -b && vite build`): passed
- `npm run test:coverage` (`vitest run --coverage`): **3 test files passed (18 tests passed)**
  - `src/calculator/state.test.ts`: 6 passed
  - `src/api/calculatorApi.test.ts`: 5 passed
  - `src/App.test.tsx`: 7 passed

| File | % Stmts | % Branch | % Funcs | % Lines |
| --- | --- | --- | --- | --- |
| **All files** | **92.37** | **88.28** | **91.48** | **92.37** |
| `src/App.tsx` | 89.52 | 85.26 | 100.00 | 89.52 |
| `src/api/calculatorApi.ts` | 94.69 | 92.85 | 100.00 | 94.69 |
| `src/calculator/state.ts` | 88.34 | 87.01 | 100.00 | 88.34 |
| `src/components/CalculatorDisplay.tsx` | 100.00 | 87.50 | 100.00 | 100.00 |
| `src/components/CalculatorKeypad.tsx` | 100.00 | 100.00 | 75.00 | 100.00 |
| `src/components/HistoryTape.tsx` | 100.00 | 100.00 | 100.00 | 100.00 |

### Browser check

Chrome DevTools emulation verified 320 px and 390 px mobile layouts and the 1280 px desktop layout. At both mobile widths the keypad fit without horizontal scrolling. Touch checks against the containerized Go API covered chaining with a 450 ms network delay, negative operand entry, and the division-by-zero message. Keyboard input preserved all digits in the large-integer subtraction.

## Prompt History

The user prompts used to build and verify this project are recorded in [`prompts.md`](./prompts.md).
