package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

type apiErrorResp struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func newDiscardLogger() *slog.Logger {
	return slog.New(slog.NewJSONHandler(io.Discard, nil))
}

func newTestServer(t *testing.T, cfg Config) *httptest.Server {
	t.Helper()
	if cfg.Logger == nil {
		cfg.Logger = newDiscardLogger()
	}
	srv, err := NewServer(cfg)
	if err != nil {
		t.Fatalf("NewServer() unexpected error: %v", err)
	}
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)
	return ts
}

func doRequest(t *testing.T, client *http.Client, method, url, contentType, body string, headers map[string]string) (*http.Response, []byte) {
	t.Helper()
	var bodyReader io.Reader
	if body != "" {
		bodyReader = strings.NewReader(body)
	}
	req, err := http.NewRequest(method, url, bodyReader)
	if err != nil {
		t.Fatalf("http.NewRequest(%s, %s) error: %v", method, url, err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("client.Do(%s, %s) error: %v", method, url, err)
	}
	defer func() {
		if closeErr := resp.Body.Close(); closeErr != nil {
			t.Errorf("resp.Body.Close() error: %v", closeErr)
		}
	}()
	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("io.ReadAll() error: %v", err)
	}
	return resp, respBody
}

func assertSecurityHeaders(t *testing.T, resp *http.Response) {
	t.Helper()
	checks := map[string]string{
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options":        "DENY",
		"Referrer-Policy":        "no-referrer",
	}
	for k, want := range checks {
		if got := resp.Header.Get(k); got != want {
			t.Errorf("header %s = %q, want %q", k, got, want)
		}
	}
}

func TestHealthAndOperations(t *testing.T) {
	ts := newTestServer(t, Config{})
	client := ts.Client()

	resp, body := doRequest(t, client, http.MethodGet, ts.URL+"/health", "", "", nil)
	if got, want := resp.StatusCode, http.StatusOK; got != want {
		t.Fatalf("GET /health status = %d, want %d; body=%s", got, want, body)
	}
	assertSecurityHeaders(t, resp)

	var health map[string]string
	if err := json.Unmarshal(body, &health); err != nil {
		t.Fatalf("unmarshal /health body: %v", err)
	}
	if got, want := health["status"], "ok"; got != want {
		t.Errorf("/health status field = %q, want %q", got, want)
	}

	respOps, bodyOps := doRequest(t, client, http.MethodGet, ts.URL+"/api/v1/operations", "", "", nil)
	if got, want := respOps.StatusCode, http.StatusOK; got != want {
		t.Fatalf("GET /api/v1/operations status = %d, want %d; body=%s", got, want, bodyOps)
	}
	var opsPayload struct {
		Operations []struct {
			Name        string `json:"name"`
			Symbol      string `json:"symbol"`
			Arity       string `json:"arity"`
			Description string `json:"description"`
		} `json:"operations"`
	}
	if err := json.Unmarshal(bodyOps, &opsPayload); err != nil {
		t.Fatalf("unmarshal /operations body: %v", err)
	}
	if got, want := len(opsPayload.Operations), 7; got != want {
		t.Fatalf("len(operations) = %d, want %d", got, want)
	}
}

func TestCalculateAndOperationEndpoints(t *testing.T) {
	ts := newTestServer(t, Config{})
	client := ts.Client()

	tests := []struct {
		name        string
		path        string
		contentType string
		body        string
		wantResult  float64
		wantExpr    string
		wantHasB    bool
		wantBVal    float64
	}{
		{
			name:        "calculate add exact decimal",
			path:        "/api/v1/calculate",
			contentType: "application/json; charset=utf-8",
			body:        `{"operation":"add","a":0.1,"b":0.2}`,
			wantResult:  0.3,
			wantExpr:    "0.1 + 0.2",
			wantHasB:    true,
			wantBVal:    0.2,
		},
		{
			name:        "calculate add with b=0 keeps b field",
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":5,"b":0}`,
			wantResult:  5,
			wantExpr:    "5 + 0",
			wantHasB:    true,
			wantBVal:    0,
		},
		{
			name:        "calculate sqrt omits b field",
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"sqrt","a":9}`,
			wantResult:  3,
			wantExpr:    "√9",
			wantHasB:    false,
		},
		{
			name:        "operation endpoint unary percentage",
			path:        "/api/v1/operations/percentage",
			contentType: "application/json",
			body:        `{"a":50}`,
			wantResult:  0.5,
			wantExpr:    "50%",
			wantHasB:    false,
		},
		{
			name:        "operation endpoint binary percentage",
			path:        "/api/v1/operations/percentage",
			contentType: "application/json",
			body:        `{"a":19.99,"b":15}`,
			wantResult:  2.9985,
			wantExpr:    "15% of 19.99",
			wantHasB:    true,
			wantBVal:    15,
		},
		{
			name:        "operation endpoint divide",
			path:        "/api/v1/operations/divide",
			contentType: "application/json",
			body:        `{"a":10,"b":4}`,
			wantResult:  2.5,
			wantExpr:    "10 ÷ 4",
			wantHasB:    true,
			wantBVal:    4,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			resp, raw := doRequest(t, client, http.MethodPost, ts.URL+tc.path, tc.contentType, tc.body, nil)
			if got, want := resp.StatusCode, http.StatusOK; got != want {
				t.Fatalf("POST %s status = %d, want %d; body=%s", tc.path, got, want, raw)
			}
			assertSecurityHeaders(t, resp)

			var res struct {
				Operation  string   `json:"operation"`
				A          float64  `json:"a"`
				B          *float64 `json:"b"`
				Result     float64  `json:"result"`
				Expression string   `json:"expression"`
			}
			if err := json.Unmarshal(raw, &res); err != nil {
				t.Fatalf("unmarshal response: %v", err)
			}
			if res.Result != tc.wantResult {
				t.Errorf("result = %v, want %v", res.Result, tc.wantResult)
			}
			if res.Expression != tc.wantExpr {
				t.Errorf("expression = %q, want %q", res.Expression, tc.wantExpr)
			}
			if tc.wantHasB {
				if res.B == nil || *res.B != tc.wantBVal {
					t.Errorf("b = %v, want %v", res.B, tc.wantBVal)
				}
			} else if res.B != nil || bytes.Contains(raw, []byte(`"b"`)) {
				t.Errorf("expected omitted b, got body=%s", raw)
			}
		})
	}
}

func TestCalculatePreservesOperandDigits(t *testing.T) {
	ts := newTestServer(t, Config{})
	const body = `{"operation":"subtract","a":9007199254740993,"b":9007199254740992}`
	resp, raw := doRequest(t, ts.Client(), http.MethodPost, ts.URL+"/api/v1/calculate", "application/json", body, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("POST /api/v1/calculate status = %d, want 200; body=%s", resp.StatusCode, raw)
	}
	var result struct {
		A          json.Number `json:"a"`
		B          json.Number `json:"b"`
		Result     float64     `json:"result"`
		Expression string      `json:"expression"`
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if result.A != "9007199254740993" || result.B != "9007199254740992" || result.Result != 1 ||
		result.Expression != "9007199254740993 − 9007199254740992" {
		t.Errorf("unexpected calculation response: %s", raw)
	}
	if !bytes.Contains(raw, []byte(`"a":9007199254740993,"b":9007199254740992`)) {
		t.Errorf("operands must be JSON numbers: %s", raw)
	}
}

func TestHTTPErrorCases(t *testing.T) {
	ts := newTestServer(t, Config{})
	client := ts.Client()

	oversized := `{"operation":"add","a":1,"b":` + strings.Repeat("1", 4100) + `}`

	tests := []struct {
		name        string
		method      string
		path        string
		contentType string
		body        string
		wantStatus  int
		wantCode    string
		wantAllow   string
	}{
		{
			name:        "unsupported media type text/plain",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "text/plain",
			body:        `{"operation":"add","a":1,"b":2}`,
			wantStatus:  http.StatusUnsupportedMediaType,
			wantCode:    "UNSUPPORTED_MEDIA_TYPE",
		},
		{
			name:        "missing content type",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "",
			body:        `{"operation":"add","a":1,"b":2}`,
			wantStatus:  http.StatusUnsupportedMediaType,
			wantCode:    "UNSUPPORTED_MEDIA_TYPE",
		},
		{
			name:        "payload too large",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        oversized,
			wantStatus:  http.StatusRequestEntityTooLarge,
			wantCode:    "PAYLOAD_TOO_LARGE",
		},
		{
			name:        "empty body",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        "",
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "quoted string operand rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":"123","b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "boolean operand rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":true,"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "array operand rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":[1],"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "object operand rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":{"v":1},"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "out of float64 range rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":1e500,"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "unknown field rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":1,"b":2,"extra":9}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "trailing json tokens rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":1,"b":2}{"extra":1}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "null top level body rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `null`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "missing a operand",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_INPUT",
		},
		{
			name:        "explicit null a rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"add","a":null,"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "explicit null b on percentage rejected",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"percentage","a":200,"b":null}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "explicit null b on square root rejected",
			method:      http.MethodPost,
			path:        "/api/v1/operations/sqrt",
			contentType: "application/json",
			body:        `{"a":4,"b":null}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_REQUEST",
		},
		{
			name:        "missing b operand for binary op",
			method:      http.MethodPost,
			path:        "/api/v1/operations/multiply",
			contentType: "application/json",
			body:        `{"a":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_INPUT",
		},
		{
			name:        "unexpected b operand for sqrt",
			method:      http.MethodPost,
			path:        "/api/v1/operations/sqrt",
			contentType: "application/json",
			body:        `{"a":9,"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "INVALID_INPUT",
		},
		{
			name:        "unsupported operation on calculate",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"modulo","a":9,"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "UNSUPPORTED_OPERATION",
		},
		{
			name:        "unsupported operation on operations path",
			method:      http.MethodPost,
			path:        "/api/v1/operations/modulo",
			contentType: "application/json",
			body:        `{"a":9,"b":2}`,
			wantStatus:  http.StatusBadRequest,
			wantCode:    "UNSUPPORTED_OPERATION",
		},
		{
			name:       "unknown route returns json 404",
			method:     http.MethodGet,
			path:       "/api/v1/unknown",
			wantStatus: http.StatusNotFound,
			wantCode:   "NOT_FOUND",
		},
		{
			name:       "wrong method on health returns 405 with Allow",
			method:     http.MethodPost,
			path:       "/health",
			wantStatus: http.StatusMethodNotAllowed,
			wantCode:   "METHOD_NOT_ALLOWED",
			wantAllow:  "GET, HEAD",
		},
		{
			name:       "wrong method on calculate returns 405 with Allow",
			method:     http.MethodGet,
			path:       "/api/v1/calculate",
			wantStatus: http.StatusMethodNotAllowed,
			wantCode:   "METHOD_NOT_ALLOWED",
			wantAllow:  "POST",
		},
		{
			name:       "wrong method on operations/{op} returns 405 with Allow",
			method:     http.MethodGet,
			path:       "/api/v1/operations/add",
			wantStatus: http.StatusMethodNotAllowed,
			wantCode:   "METHOD_NOT_ALLOWED",
			wantAllow:  "POST",
		},
		{
			name:        "divide by zero 422",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"divide","a":10,"b":0}`,
			wantStatus:  http.StatusUnprocessableEntity,
			wantCode:    "DIVISION_BY_ZERO",
		},
		{
			name:        "sqrt negative 422",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"sqrt","a":-1}`,
			wantStatus:  http.StatusUnprocessableEntity,
			wantCode:    "DOMAIN_ERROR",
		},
		{
			name:        "power overflow 422",
			method:      http.MethodPost,
			path:        "/api/v1/calculate",
			contentType: "application/json",
			body:        `{"operation":"power","a":10,"b":1000}`,
			wantStatus:  http.StatusUnprocessableEntity,
			wantCode:    "OVERFLOW",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			resp, raw := doRequest(t, client, tc.method, ts.URL+tc.path, tc.contentType, tc.body, nil)
			if got := resp.StatusCode; got != tc.wantStatus {
				t.Fatalf("%s %s status = %d, want %d; body=%s", tc.method, tc.path, got, tc.wantStatus, raw)
			}
			assertSecurityHeaders(t, resp)

			if tc.wantAllow != "" {
				if got := resp.Header.Get("Allow"); got != tc.wantAllow {
					t.Errorf("Allow header = %q, want %q", got, tc.wantAllow)
				}
			}

			var errResp apiErrorResp
			if err := json.Unmarshal(raw, &errResp); err != nil {
				t.Fatalf("unmarshal error envelope %q: %v", raw, err)
			}
			if got := errResp.Error.Code; got != tc.wantCode {
				t.Errorf("error.code = %q, want %q; message=%q", got, tc.wantCode, errResp.Error.Message)
			}
			if errResp.Error.Message == "" {
				t.Errorf("error.message is empty")
			}
		})
	}
}

func TestCORSAndPanicRecovery(t *testing.T) {
	ts := newTestServer(t, Config{
		CORSAllowedOrigins: ParseAllowedOrigins("http://localhost:5173, http://127.0.0.1:5173"),
	})
	client := ts.Client()

	// Allowed preflight.
	resp, _ := doRequest(t, client, http.MethodOptions, ts.URL+"/api/v1/calculate", "", "", map[string]string{
		"Origin": "http://localhost:5173",
	})
	if got, want := resp.StatusCode, http.StatusNoContent; got != want {
		t.Fatalf("preflight status = %d, want %d", got, want)
	}
	if got, want := resp.Header.Get("Access-Control-Allow-Origin"), "http://localhost:5173"; got != want {
		t.Errorf("Access-Control-Allow-Origin = %q, want %q", got, want)
	}

	// Disallowed origin omits Access-Control-Allow-Origin.
	respDisallowed, _ := doRequest(t, client, http.MethodGet, ts.URL+"/health", "", "", map[string]string{
		"Origin": "https://evil.example",
	})
	if got := respDisallowed.Header.Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("disallowed origin got Access-Control-Allow-Origin = %q, want empty", got)
	}

	// Panic recovery returns 500 JSON envelope.
	panicHandler := withSecurityHeaders(withPanicRecovery(newDiscardLogger(), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		panic("boom")
	})))
	panicTS := httptest.NewServer(panicHandler)
	defer panicTS.Close()

	respPanic, rawPanic := doRequest(t, panicTS.Client(), http.MethodGet, panicTS.URL+"/panic", "", "", nil)
	if got, want := respPanic.StatusCode, http.StatusInternalServerError; got != want {
		t.Fatalf("panic status = %d, want %d; body=%s", got, want, rawPanic)
	}
	assertSecurityHeaders(t, respPanic)

	var errResp apiErrorResp
	if err := json.Unmarshal(rawPanic, &errResp); err != nil {
		t.Fatalf("unmarshal panic error envelope: %v", err)
	}
	if got, want := errResp.Error.Code, "INTERNAL_ERROR"; got != want {
		t.Errorf("panic error.code = %q, want %q", got, want)
	}
}

func TestStaticSPAServing(t *testing.T) {
	dir := t.TempDir()
	assetsDir := filepath.Join(dir, "assets")
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><html><body>calc</body></html>"), 0o644); err != nil {
		t.Fatalf("WriteFile index.html: %v", err)
	}
	if err := os.WriteFile(filepath.Join(assetsDir, "app.js"), []byte("console.log('ok');"), 0o644); err != nil {
		t.Fatalf("WriteFile app.js: %v", err)
	}

	ts := newTestServer(t, Config{StaticDir: dir})
	client := ts.Client()

	// Root serves index.html with no-cache.
	respRoot, bodyRoot := doRequest(t, client, http.MethodGet, ts.URL+"/", "", "", nil)
	if got, want := respRoot.StatusCode, http.StatusOK; got != want {
		t.Fatalf("GET / status = %d, want %d", got, want)
	}
	if got, want := respRoot.Header.Get("Cache-Control"), "no-cache"; got != want {
		t.Errorf("GET / Cache-Control = %q, want %q", got, want)
	}
	if !strings.Contains(string(bodyRoot), "calc") {
		t.Errorf("GET / body = %q, want index.html content", bodyRoot)
	}

	// Assets served with immutable caching.
	respAsset, _ := doRequest(t, client, http.MethodGet, ts.URL+"/assets/app.js", "", "", nil)
	if got, want := respAsset.StatusCode, http.StatusOK; got != want {
		t.Fatalf("GET /assets/app.js status = %d, want %d", got, want)
	}
	if got, want := respAsset.Header.Get("Cache-Control"), "public, max-age=31536000, immutable"; got != want {
		t.Errorf("asset Cache-Control = %q, want %q", got, want)
	}

	// SPA route falls back to index.html.
	respSPA, bodySPA := doRequest(t, client, http.MethodGet, ts.URL+"/history", "", "", nil)
	if got, want := respSPA.StatusCode, http.StatusOK; got != want {
		t.Fatalf("GET /history status = %d, want %d", got, want)
	}
	if got, want := respSPA.Header.Get("Cache-Control"), "no-cache"; got != want {
		t.Errorf("SPA fallback Cache-Control = %q, want %q", got, want)
	}
	if !strings.Contains(string(bodySPA), "calc") {
		t.Errorf("SPA fallback body = %q, want index.html content", bodySPA)
	}

	// Unknown /api/... still returns JSON 404.
	respAPI404, rawAPI404 := doRequest(t, client, http.MethodGet, ts.URL+"/api/v1/does-not-exist", "", "", nil)
	if got, want := respAPI404.StatusCode, http.StatusNotFound; got != want {
		t.Fatalf("GET /api/v1/does-not-exist status = %d, want %d", got, want)
	}
	var errResp apiErrorResp
	if err := json.Unmarshal(rawAPI404, &errResp); err != nil {
		t.Fatalf("unmarshal 404 body: %v", err)
	}
	if got, want := errResp.Error.Code, "NOT_FOUND"; got != want {
		t.Errorf("404 error.code = %q, want %q", got, want)
	}

	// Missing asset returns JSON 404 instead of index.html.
	respMissingAsset, _ := doRequest(t, client, http.MethodGet, ts.URL+"/assets/missing.js", "", "", nil)
	if got, want := respMissingAsset.StatusCode, http.StatusNotFound; got != want {
		t.Fatalf("GET /assets/missing.js status = %d, want %d", got, want)
	}
}

func TestConcurrentRequests(t *testing.T) {
	ts := newTestServer(t, Config{})
	client := ts.Client()

	const workers = 24
	var wg sync.WaitGroup
	wg.Add(workers)
	errCh := make(chan error, workers)

	for i := range workers {
		go func(idx int) {
			defer wg.Done()
			reqBody := `{"operation":"add","a":0.1,"b":0.2}`
			if idx%2 == 1 {
				reqBody = `{"operation":"percentage","a":19.99,"b":15}`
			}
			req, err := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/calculate", strings.NewReader(reqBody))
			if err != nil {
				errCh <- err
				return
			}
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err != nil {
				errCh <- err
				return
			}
			defer func() {
				_ = resp.Body.Close()
			}()
			if resp.StatusCode != http.StatusOK {
				errCh <- io.ErrUnexpectedEOF
			}
		}(i)
	}

	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Errorf("concurrent request error: %v", err)
	}
}
