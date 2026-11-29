package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"

	"sezzle-calculator/backend/internal/calculator"
)

const maxRequestBodyBytes = 4096

// Config configures the HTTP API server.
type Config struct {
	CORSAllowedOrigins []string
	StaticDir          string
	Logger             *slog.Logger
}

// Server serves the calculator REST API and optional SPA static assets.
type Server struct {
	logger  *slog.Logger
	mux     *http.ServeMux
	handler http.Handler
	static  fs.FS
}

type healthResponse struct {
	Status string `json:"status"`
}

type operationsResponse struct {
	Operations []calculator.OperationInfo `json:"operations"`
}

type calculateRequest struct {
	Operation string `json:"operation"`
	operationRequest
}

type operationRequest struct {
	A requestOperand `json:"a"`
	B requestOperand `json:"b"`
}

// requestOperand leaves omitted fields unset and validates every explicit value.
type requestOperand struct {
	number *calculator.Number
}

func (o *requestOperand) UnmarshalJSON(data []byte) error {
	var number calculator.Number
	if err := number.UnmarshalJSON(data); err != nil {
		return err
	}
	o.number = &number
	return nil
}

type errorEnvelope struct {
	Error errorDetail `json:"error"`
}

type errorDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// NewServer constructs a configured Server with routing and middleware applied.
func NewServer(cfg Config) (*Server, error) {
	logger := cfg.Logger
	if logger == nil {
		logger = slog.Default()
	}

	var staticFS fs.FS
	if cfg.StaticDir != "" {
		info, err := os.Stat(cfg.StaticDir)
		if err != nil {
			return nil, fmt.Errorf("stat static dir %q: %w", cfg.StaticDir, err)
		}
		if !info.IsDir() {
			return nil, fmt.Errorf("static dir %q is not a directory", cfg.StaticDir)
		}
		staticFS = os.DirFS(cfg.StaticDir)
	}

	s := &Server{
		logger: logger,
		mux:    http.NewServeMux(),
		static: staticFS,
	}

	s.mux.HandleFunc("/health", s.handleHealth)
	s.mux.HandleFunc("/api/v1/operations", s.handleOperations)
	s.mux.HandleFunc("/api/v1/calculate", s.handleCalculate)
	s.mux.HandleFunc("/api/v1/operations/{operation}", s.handleOperationByName)
	s.mux.HandleFunc("/", s.handleFallback)

	s.handler = withRequestLogging(
		logger,
		withSecurityHeaders(
			withPanicRecovery(
				logger,
				withCORS(cfg.CORSAllowedOrigins, s.mux),
			),
		),
	)

	return s, nil
}

// ServeHTTP dispatches HTTP requests through the server middleware stack.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeMethodNotAllowed(w, s.logger, "GET, HEAD")
		return
	}
	writeJSON(w, s.logger, http.StatusOK, healthResponse{Status: "ok"})
}

func (s *Server) handleOperations(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeMethodNotAllowed(w, s.logger, "GET, HEAD")
		return
	}
	writeJSON(w, s.logger, http.StatusOK, operationsResponse{Operations: calculator.Operations()})
}

func (s *Server) handleCalculate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeMethodNotAllowed(w, s.logger, "POST")
		return
	}

	var req calculateRequest
	if !s.decodeJSONBody(w, r, &req) {
		return
	}

	if req.Operation == "" {
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_INPUT", "operation is required")
		return
	}

	s.executeCalculation(w, calculator.Operation(req.Operation), req.A.number, req.B.number)
}

func (s *Server) handleOperationByName(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeMethodNotAllowed(w, s.logger, "POST")
		return
	}

	var req operationRequest
	if !s.decodeJSONBody(w, r, &req) {
		return
	}

	op := calculator.Operation(r.PathValue("operation"))
	s.executeCalculation(w, op, req.A.number, req.B.number)
}

func (s *Server) handleFallback(w http.ResponseWriter, r *http.Request) {
	reqPath := r.URL.Path
	if s.static == nil || isReservedAPIRoute(reqPath) {
		writeError(w, s.logger, http.StatusNotFound, "NOT_FOUND", "resource not found")
		return
	}

	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeMethodNotAllowed(w, s.logger, "GET, HEAD")
		return
	}

	s.serveStatic(w, r)
}

func (s *Server) serveStatic(w http.ResponseWriter, r *http.Request) {
	cleanPath := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if cleanPath == "" {
		cleanPath = "index.html"
	}

	info, err := fs.Stat(s.static, cleanPath)
	if err != nil || info.IsDir() {
		if strings.HasPrefix(cleanPath, "assets/") {
			writeError(w, s.logger, http.StatusNotFound, "NOT_FOUND", "asset not found")
			return
		}
		cleanPath = "index.html"
		info, err = fs.Stat(s.static, cleanPath)
		if err != nil || info.IsDir() {
			writeError(w, s.logger, http.StatusNotFound, "NOT_FOUND", "resource not found")
			return
		}
	}

	f, err := s.static.Open(cleanPath)
	if err != nil {
		writeError(w, s.logger, http.StatusNotFound, "NOT_FOUND", "resource not found")
		return
	}
	defer func() {
		if closeErr := f.Close(); closeErr != nil {
			s.logger.Warn("failed to close static file", "path", cleanPath, "err", closeErr)
		}
	}()

	rs, ok := f.(io.ReadSeeker)
	if !ok {
		writeError(w, s.logger, http.StatusInternalServerError, "INTERNAL_ERROR", "internal server error")
		return
	}

	if cleanPath == "index.html" {
		w.Header().Set("Cache-Control", "no-cache")
	} else if strings.HasPrefix(cleanPath, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}

	http.ServeContent(w, r, path.Base(cleanPath), info.ModTime(), rs)
}

func (s *Server) decodeJSONBody(w http.ResponseWriter, r *http.Request, dst any) bool {
	ct := r.Header.Get("Content-Type")
	mediaType, _, err := mime.ParseMediaType(ct)
	if err != nil || mediaType != "application/json" {
		writeError(w, s.logger, http.StatusUnsupportedMediaType, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json")
		return false
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)

	var raw json.RawMessage
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&raw); err != nil {
		s.handleDecodeError(w, err)
		return false
	}

	var trailing any
	if err := dec.Decode(&trailing); !errors.Is(err, io.EOF) {
		var maxBytesErr *http.MaxBytesError
		if err != nil && errors.As(err, &maxBytesErr) {
			writeError(w, s.logger, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "request body exceeds 4096 bytes")
			return false
		}
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", "request body must contain a single JSON object")
		return false
	}

	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", "request body must be a JSON object")
		return false
	}

	inner := json.NewDecoder(bytes.NewReader(trimmed))
	inner.DisallowUnknownFields()
	if err := inner.Decode(dst); err != nil {
		s.handleDecodeError(w, err)
		return false
	}

	return true
}

func (s *Server) handleDecodeError(w http.ResponseWriter, err error) {
	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		writeError(w, s.logger, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "request body exceeds 4096 bytes")
		return
	}
	if errors.Is(err, io.EOF) {
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", "request body must not be empty")
		return
	}
	if errors.Is(err, calculator.ErrInvalidNumber) {
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", "operands must be finite JSON numbers")
		return
	}
	var syntaxErr *json.SyntaxError
	if errors.As(err, &syntaxErr) {
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", "malformed JSON request body")
		return
	}
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", fmt.Sprintf("invalid type for field %q", typeErr.Field))
		return
	}
	writeError(w, s.logger, http.StatusBadRequest, "INVALID_REQUEST", err.Error())
}

func (s *Server) executeCalculation(w http.ResponseWriter, op calculator.Operation, a, b *calculator.Number) {
	res, err := calculator.Calculate(op, a, b)
	if err != nil {
		status, code := mapCalculatorError(err)
		writeError(w, s.logger, status, code, err.Error())
		return
	}
	writeJSON(w, s.logger, http.StatusOK, res)
}

func mapCalculatorError(err error) (int, string) {
	switch {
	case errors.Is(err, calculator.ErrUnsupportedOperation):
		return http.StatusBadRequest, "UNSUPPORTED_OPERATION"
	case errors.Is(err, calculator.ErrInvalidInput):
		return http.StatusBadRequest, "INVALID_INPUT"
	case errors.Is(err, calculator.ErrInvalidNumber):
		return http.StatusBadRequest, "INVALID_REQUEST"
	case errors.Is(err, calculator.ErrDivisionByZero):
		return http.StatusUnprocessableEntity, "DIVISION_BY_ZERO"
	case errors.Is(err, calculator.ErrDomainError):
		return http.StatusUnprocessableEntity, "DOMAIN_ERROR"
	case errors.Is(err, calculator.ErrOverflow):
		return http.StatusUnprocessableEntity, "OVERFLOW"
	default:
		return http.StatusInternalServerError, "INTERNAL_ERROR"
	}
}

func isReservedAPIRoute(reqPath string) bool {
	return reqPath == "/api" ||
		strings.HasPrefix(reqPath, "/api/") ||
		reqPath == "/health" ||
		strings.HasPrefix(reqPath, "/health/")
}

func writeMethodNotAllowed(w http.ResponseWriter, logger *slog.Logger, allow string) {
	w.Header().Set("Allow", allow)
	writeError(w, logger, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED", "method not allowed")
}

func writeError(w http.ResponseWriter, logger *slog.Logger, status int, code, message string) {
	writeJSON(w, logger, status, errorEnvelope{
		Error: errorDetail{
			Code:    code,
			Message: message,
		},
	})
}

func writeJSON(w http.ResponseWriter, logger *slog.Logger, status int, payload any) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(payload); err != nil {
		logger.Error("failed to encode json response", "err", err)
		http.Error(w, `{"error":{"code":"INTERNAL_ERROR","message":"internal server error"}}`, http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if _, err := w.Write(buf.Bytes()); err != nil && !errors.Is(err, http.ErrBodyNotAllowed) {
		logger.Warn("failed to write json response", "err", err)
	}
}
