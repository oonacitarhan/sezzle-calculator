package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"testing"
	"time"
)

func mapLookup(env map[string]string) func(string) (string, bool) {
	return func(key string) (string, bool) {
		val, ok := env[key]
		return val, ok
	}
}

func TestLoadConfig(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		want    config
		wantErr bool
	}{
		{
			name: "defaults when env unset",
			env:  map[string]string{},
			want: config{
				Port:               "8080",
				CORSAllowedOrigins: []string{"http://localhost:5173", "http://127.0.0.1:5173"},
				StaticDir:          "",
			},
		},
		{
			name: "custom port origins and static dir",
			env: map[string]string{
				"PORT":                 "9090",
				"CORS_ALLOWED_ORIGINS": "https://calc.example.com, https://app.example.com",
				"STATIC_DIR":           "/app/static",
			},
			want: config{
				Port:               "9090",
				CORSAllowedOrigins: []string{"https://calc.example.com", "https://app.example.com"},
				StaticDir:          "/app/static",
			},
		},
		{
			name: "explicitly empty origins disables allowlist",
			env: map[string]string{
				"CORS_ALLOWED_ORIGINS": "",
			},
			want: config{
				Port:               "8080",
				CORSAllowedOrigins: nil,
				StaticDir:          "",
			},
		},
		{
			name:    "non-numeric port rejected",
			env:     map[string]string{"PORT": "notaport"},
			wantErr: true,
		},
		{
			name:    "zero port rejected",
			env:     map[string]string{"PORT": "0"},
			wantErr: true,
		},
		{
			name:    "out of range port rejected",
			env:     map[string]string{"PORT": "70000"},
			wantErr: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := loadConfig(mapLookup(tc.env))
			if tc.wantErr {
				if err == nil {
					t.Fatalf("loadConfig() expected error, got nil")
				}
				return
			}
			if err != nil {
				t.Fatalf("loadConfig() unexpected error: %v", err)
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Errorf("loadConfig() = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestCheckHealth(t *testing.T) {
	t.Run("returns nil on 200 OK", func(t *testing.T) {
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/health" {
				http.NotFound(w, r)
				return
			}
			w.WriteHeader(http.StatusOK)
		}))
		defer ts.Close()

		if err := checkHealth(context.Background(), ts.Client(), ts.URL+"/health"); err != nil {
			t.Errorf("checkHealth() unexpected error: %v", err)
		}
	})

	t.Run("returns error on non-200 status", func(t *testing.T) {
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusServiceUnavailable)
		}))
		defer ts.Close()

		if err := checkHealth(context.Background(), ts.Client(), ts.URL+"/health"); err == nil {
			t.Errorf("checkHealth() expected error on 503, got nil")
		}
	})

	t.Run("run -healthcheck flag returns 0 on healthy server", func(t *testing.T) {
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/health" {
				w.WriteHeader(http.StatusOK)
				return
			}
			w.WriteHeader(http.StatusNotFound)
		}))
		defer ts.Close()

		parsed, err := url.Parse(ts.URL)
		if err != nil {
			t.Fatalf("url.Parse(%q) error: %v", ts.URL, err)
		}

		var out, errOut bytes.Buffer
		code := run(
			[]string{"-healthcheck"},
			mapLookup(map[string]string{"PORT": parsed.Port()}),
			&out,
			&errOut,
		)
		if got, want := code, 0; got != want {
			t.Errorf("run(-healthcheck) exit code = %d, want %d; stderr=%s", got, want, errOut.String())
		}
	})

	t.Run("run -healthcheck flag returns 1 when server unreachable", func(t *testing.T) {
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		parsed, err := url.Parse(ts.URL)
		if err != nil {
			t.Fatalf("url.Parse(%q) error: %v", ts.URL, err)
		}
		ts.Close()

		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = ctx

		var out, errOut bytes.Buffer
		code := run(
			[]string{"-healthcheck"},
			mapLookup(map[string]string{"PORT": parsed.Port()}),
			&out,
			&errOut,
		)
		if got, want := code, 1; got != want {
			t.Errorf("run(-healthcheck) exit code = %d, want %d", got, want)
		}
	})
}
