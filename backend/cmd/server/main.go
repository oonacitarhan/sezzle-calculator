// Command server runs the Sezzle calculator HTTP API server.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"sezzle-calculator/backend/internal/httpapi"
)

const (
	defaultPort               = "8080"
	defaultCORSAllowedOrigins = "http://localhost:5173,http://127.0.0.1:5173"
	healthcheckTimeout        = 2 * time.Second
	shutdownTimeout           = 10 * time.Second
)

type config struct {
	Port               string
	CORSAllowedOrigins []string
	StaticDir          string
}

func main() {
	os.Exit(run(os.Args[1:], os.LookupEnv, os.Stdout, os.Stderr))
}

func run(
	args []string,
	lookupEnv func(string) (string, bool),
	stdout io.Writer,
	stderr io.Writer,
) int {
	fs := flag.NewFlagSet("server", flag.ContinueOnError)
	fs.SetOutput(stderr)
	healthcheck := fs.Bool("healthcheck", false, "probe local /health endpoint and exit")
	if err := fs.Parse(args); err != nil {
		return 2
	}

	cfg, err := loadConfig(lookupEnv)
	if err != nil {
		slog.New(slog.NewJSONHandler(stderr, nil)).Error("invalid configuration", "err", err)
		return 1
	}

	if *healthcheck {
		ctx, cancel := context.WithTimeout(context.Background(), healthcheckTimeout)
		defer cancel()
		client := &http.Client{Timeout: healthcheckTimeout}
		healthURL := fmt.Sprintf("http://127.0.0.1:%s/health", cfg.Port)
		if err := checkHealth(ctx, client, healthURL); err != nil {
			return 1
		}
		return 0
	}

	logger := slog.New(slog.NewJSONHandler(stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))
	slog.SetDefault(logger)

	apiSrv, err := httpapi.NewServer(httpapi.Config{
		CORSAllowedOrigins: cfg.CORSAllowedOrigins,
		StaticDir:          cfg.StaticDir,
		Logger:             logger,
	})
	if err != nil {
		logger.Error("failed to initialize server", "err", err)
		return 1
	}

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           apiSrv,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	return serveUntilSignal(sigCtx, httpSrv, logger)
}

func serveUntilSignal(ctx context.Context, httpSrv *http.Server, logger *slog.Logger) int {
	errCh := make(chan error, 1)
	go func() {
		errCh <- httpSrv.ListenAndServe()
	}()

	logger.Info("server listening", "addr", httpSrv.Addr)

	select {
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server exited with error", "err", err)
			return 1
		}
		return 0
	case <-ctx.Done():
		logger.Info("shutdown signal received")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
		if err := httpSrv.Shutdown(shutdownCtx); err != nil {
			logger.Error("graceful shutdown failed", "err", err)
			if srvErr := <-errCh; srvErr != nil && !errors.Is(srvErr, http.ErrServerClosed) {
				logger.Error("server exited with error during failed shutdown", "err", srvErr)
			}
			return 1
		}
		if err := <-errCh; err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server exited with error after shutdown", "err", err)
			return 1
		}
		logger.Info("server stopped")
		return 0
	}
}

func loadConfig(lookupEnv func(string) (string, bool)) (config, error) {
	port := defaultPort
	if rawPort, ok := lookupEnv("PORT"); ok && strings.TrimSpace(rawPort) != "" {
		port = strings.TrimSpace(rawPort)
	}
	portNum, err := strconv.Atoi(port)
	if err != nil || portNum < 1 || portNum > 65535 {
		return config{}, fmt.Errorf("invalid PORT %q: must be between 1 and 65535", port)
	}

	rawOrigins := defaultCORSAllowedOrigins
	if envOrigins, ok := lookupEnv("CORS_ALLOWED_ORIGINS"); ok {
		rawOrigins = envOrigins
	}

	var staticDir string
	if envStatic, ok := lookupEnv("STATIC_DIR"); ok {
		staticDir = strings.TrimSpace(envStatic)
	}

	return config{
		Port:               port,
		CORSAllowedOrigins: httpapi.ParseAllowedOrigins(rawOrigins),
		StaticDir:          staticDir,
	}, nil
}

func checkHealth(ctx context.Context, client *http.Client, healthURL string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, healthURL, nil)
	if err != nil {
		return fmt.Errorf("build healthcheck request: %w", err)
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("healthcheck request failed: %w", err)
	}
	defer func() {
		_ = resp.Body.Close()
	}()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("healthcheck returned status %d", resp.StatusCode)
	}
	return nil
}
