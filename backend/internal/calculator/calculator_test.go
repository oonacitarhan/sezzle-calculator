package calculator_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"

	"sezzle-calculator/backend/internal/calculator"
)

func mustParseNumber(t *testing.T, raw string) *calculator.Number {
	t.Helper()
	n, err := calculator.ParseNumber(raw)
	if err != nil {
		t.Fatalf("ParseNumber(%q) unexpected error: %v", raw, err)
	}
	return &n
}

func TestOperationsCatalog(t *testing.T) {
	ops := calculator.Operations()
	if got, want := len(ops), 7; got != want {
		t.Fatalf("len(Operations()) = %d, want %d", got, want)
	}

	want := []calculator.OperationInfo{
		{Name: calculator.OpAdd, Symbol: "+", Arity: calculator.ArityBinary, Description: "Adds two numbers (a + b)"},
		{Name: calculator.OpSubtract, Symbol: "−", Arity: calculator.ArityBinary, Description: "Subtracts b from a (a - b)"},
		{Name: calculator.OpMultiply, Symbol: "×", Arity: calculator.ArityBinary, Description: "Multiplies two numbers (a * b)"},
		{Name: calculator.OpDivide, Symbol: "÷", Arity: calculator.ArityBinary, Description: "Divides a by b (a / b)"},
		{Name: calculator.OpPower, Symbol: "^", Arity: calculator.ArityBinary, Description: "Raises a to the power of b (a ^ b)"},
		{Name: calculator.OpSqrt, Symbol: "√", Arity: calculator.ArityUnary, Description: "Computes the non-negative square root of a"},
		{Name: calculator.OpPercentage, Symbol: "%", Arity: calculator.ArityUnaryOrBinary, Description: "Computes a / 100 when b is omitted, or (a / 100) * b when b is provided"},
	}

	for i := range want {
		if ops[i] != want[i] {
			t.Errorf("Operations()[%d] = %+v, want %+v", i, ops[i], want[i])
		}
	}

	// Verify returned slice is a defensive copy.
	ops[0].Symbol = "mutated"
	fresh := calculator.Operations()
	if got, wantSym := fresh[0].Symbol, "+"; got != wantSym {
		t.Errorf("Operations() mutated internal catalog: got %q, want %q", got, wantSym)
	}
}

func TestParseNumberAndJSONStrictness(t *testing.T) {
	validCases := []struct {
		raw  string
		want float64
	}{
		{raw: "0", want: 0},
		{raw: "-0", want: 0},
		{raw: "42", want: 42},
		{raw: "-3.14", want: -3.14},
		{raw: "0.1", want: 0.1},
		{raw: "1e5", want: 1e5},
		{raw: "1.5E-2", want: 0.015},
		{raw: "1e+10", want: 1e10},
	}

	for _, tc := range validCases {
		t.Run("valid_"+tc.raw, func(t *testing.T) {
			var n calculator.Number
			if err := json.Unmarshal([]byte(tc.raw), &n); err != nil {
				t.Fatalf("json.Unmarshal(%q) unexpected error: %v", tc.raw, err)
			}
			if got := n.Float64(); got != tc.want || (got == 0 && math.Signbit(got)) {
				t.Errorf("Number(%q).Float64() = %v (signbit=%v), want %v", tc.raw, got, math.Signbit(got), tc.want)
			}
			if got := n.Raw(); got != tc.raw {
				t.Errorf("Number(%q).Raw() = %q, want %q", tc.raw, got, tc.raw)
			}
			b, err := json.Marshal(n)
			if err != nil {
				t.Fatalf("json.Marshal(%v) unexpected error: %v", n, err)
			}
			if len(b) == 0 {
				t.Errorf("json.Marshal(%v) produced empty bytes", n)
			}
		})
	}

	invalidTokens := []string{
		`""`,
		`"123"`,
		`true`,
		`false`,
		`null`,
		`[]`,
		`[1]`,
		`{}`,
		`{"a":1}`,
		`NaN`,
		`Inf`,
		`+Inf`,
		`-Inf`,
		`Infinity`,
		`1e500`,
		`-1e500`,
		`+5`,
		`.5`,
		`5.`,
		`01`,
		`-01`,
		`1e`,
		`1e+`,
		`-`,
		``,
	}

	for _, raw := range invalidTokens {
		t.Run("invalid_"+raw, func(t *testing.T) {
			var n calculator.Number
			err := n.UnmarshalJSON([]byte(raw))
			if !errors.Is(err, calculator.ErrInvalidNumber) {
				t.Errorf("UnmarshalJSON(%q) error = %v, want errors.Is(_, ErrInvalidNumber)", raw, err)
			}
		})
	}

	if _, err := calculator.NewNumber(math.NaN()); !errors.Is(err, calculator.ErrInvalidNumber) {
		t.Errorf("NewNumber(NaN) error = %v, want ErrInvalidNumber", err)
	}
	if _, err := calculator.NewNumber(math.Inf(1)); !errors.Is(err, calculator.ErrInvalidNumber) {
		t.Errorf("NewNumber(+Inf) error = %v, want ErrInvalidNumber", err)
	}
	zeroNeg, err := calculator.NewNumber(math.Copysign(0, -1))
	if err != nil {
		t.Fatalf("NewNumber(-0) unexpected error: %v", err)
	}
	if math.Signbit(zeroNeg.Float64()) {
		t.Errorf("NewNumber(-0) preserved negative zero sign bit")
	}
}

func TestCalculateSuccess(t *testing.T) {
	tests := []struct {
		name     string
		op       calculator.Operation
		a        string
		b        string
		hasB     bool
		wantRes  float64
		wantExpr string
	}{
		{
			name:     "exact decimal addition 0.1 + 0.2",
			op:       calculator.OpAdd,
			a:        "0.1",
			b:        "0.2",
			hasB:     true,
			wantRes:  0.3,
			wantExpr: "0.1 + 0.2",
		},
		{
			name:     "exact decimal subtraction 0.3 - 0.1",
			op:       calculator.OpSubtract,
			a:        "0.3",
			b:        "0.1",
			hasB:     true,
			wantRes:  0.2,
			wantExpr: "0.3 − 0.1",
		},
		{
			name:     "exact decimal multiplication 1.1 * 3",
			op:       calculator.OpMultiply,
			a:        "1.1",
			b:        "3",
			hasB:     true,
			wantRes:  3.3,
			wantExpr: "1.1 × 3",
		},
		{
			name:     "division with decimal result",
			op:       calculator.OpDivide,
			a:        "10",
			b:        "4",
			hasB:     true,
			wantRes:  2.5,
			wantExpr: "10 ÷ 4",
		},
		{
			name:     "addition with b=0",
			op:       calculator.OpAdd,
			a:        "5",
			b:        "0",
			hasB:     true,
			wantRes:  5,
			wantExpr: "5 + 0",
		},
		{
			name:     "negative zero normalized on multiply",
			op:       calculator.OpMultiply,
			a:        "-5",
			b:        "0",
			hasB:     true,
			wantRes:  0,
			wantExpr: "-5 × 0",
		},
		{
			name:     "power positive",
			op:       calculator.OpPower,
			a:        "2",
			b:        "10",
			hasB:     true,
			wantRes:  1024,
			wantExpr: "2 ^ 10",
		},
		{
			name:     "power zero to zero equals one",
			op:       calculator.OpPower,
			a:        "0",
			b:        "0",
			hasB:     true,
			wantRes:  1,
			wantExpr: "0 ^ 0",
		},
		{
			name:     "power negative base integer exponent",
			op:       calculator.OpPower,
			a:        "-2",
			b:        "3",
			hasB:     true,
			wantRes:  -8,
			wantExpr: "-2 ^ 3",
		},
		{
			name:     "power negative base negative integer exponent",
			op:       calculator.OpPower,
			a:        "-2",
			b:        "-2",
			hasB:     true,
			wantRes:  0.25,
			wantExpr: "-2 ^ -2",
		},
		{
			name:     "sqrt zero",
			op:       calculator.OpSqrt,
			a:        "0",
			hasB:     false,
			wantRes:  0,
			wantExpr: "√0",
		},
		{
			name:     "sqrt perfect square",
			op:       calculator.OpSqrt,
			a:        "9",
			hasB:     false,
			wantRes:  3,
			wantExpr: "√9",
		},
		{
			name:     "unary percentage",
			op:       calculator.OpPercentage,
			a:        "50",
			hasB:     false,
			wantRes:  0.5,
			wantExpr: "50%",
		},
		{
			name:     "binary percentage exact decimal",
			op:       calculator.OpPercentage,
			a:        "19.99",
			b:        "15",
			hasB:     true,
			wantRes:  2.9985,
			wantExpr: "15% of 19.99",
		},
		{
			name:     "binary percentage contextual 200 at 15%",
			op:       calculator.OpPercentage,
			a:        "200",
			b:        "15",
			hasB:     true,
			wantRes:  30,
			wantExpr: "15% of 200",
		},
		{
			name:     "binary percentage with zero percent",
			op:       calculator.OpPercentage,
			a:        "200",
			b:        "0",
			hasB:     true,
			wantRes:  0,
			wantExpr: "0% of 200",
		},
		{
			name:     "scientific exponent beyond rational bound falls back cleanly",
			op:       calculator.OpAdd,
			a:        "1e40",
			b:        "2e40",
			hasB:     true,
			wantRes:  3e40,
			wantExpr: "1e40 + 2e40",
		},
		{
			name:     "long decimal token beyond 64 chars falls back cleanly",
			op:       calculator.OpMultiply,
			a:        "1." + strings.Repeat("0", 65) + "5",
			b:        "2",
			hasB:     true,
			wantRes:  2,
			wantExpr: "1." + strings.Repeat("0", 65) + "5 × 2",
		},
		{
			name:     "extreme exponent unary percentage fallback",
			op:       calculator.OpPercentage,
			a:        "1e40",
			hasB:     false,
			wantRes:  1e38,
			wantExpr: "1e40%",
		},
		{
			name:     "extreme exponent binary percentage fallback",
			op:       calculator.OpPercentage,
			a:        "1e40",
			b:        "50",
			hasB:     true,
			wantRes:  5e39,
			wantExpr: "50% of 1e40",
		},
		{
			name:     "extreme exponent subtract fallback",
			op:       calculator.OpSubtract,
			a:        "4e40",
			b:        "2e40",
			hasB:     true,
			wantRes:  2e40,
			wantExpr: "4e40 − 2e40",
		},
		{
			name:     "extreme exponent divide fallback",
			op:       calculator.OpDivide,
			a:        "6e40",
			b:        "2e40",
			hasB:     true,
			wantRes:  3,
			wantExpr: "6e40 ÷ 2e40",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			a := mustParseNumber(t, tc.a)
			var b *calculator.Number
			if tc.hasB {
				b = mustParseNumber(t, tc.b)
			}

			got, err := calculator.Calculate(tc.op, a, b)
			if err != nil {
				t.Fatalf("Calculate(%s, %s, %v) unexpected error: %v", tc.op, tc.a, tc.b, err)
			}
			if got.Operation != tc.op {
				t.Errorf("Operation = %q, want %q", got.Operation, tc.op)
			}
			if got.Result != tc.wantRes {
				t.Errorf("Result = %v, want %v", got.Result, tc.wantRes)
			}
			if got.Result == 0 && math.Signbit(got.Result) {
				t.Errorf("Result %v has negative zero sign bit", got.Result)
			}
			if got.Expression != tc.wantExpr {
				t.Errorf("Expression = %q, want %q", got.Expression, tc.wantExpr)
			}
			if tc.hasB && got.B == nil {
				t.Errorf("B = nil, want non-nil for operation %s", tc.op)
			}
			if !tc.hasB && got.B != nil {
				t.Errorf("B = %v, want nil for unary operation %s", *got.B, tc.op)
			}
		})
	}
}

func TestCalculateErrors(t *testing.T) {
	n0 := mustParseNumber(t, "0")
	nNeg0 := mustParseNumber(t, "-0")
	nNeg4 := mustParseNumber(t, "-4")
	nHalf := mustParseNumber(t, "0.5")
	nNeg2 := mustParseNumber(t, "-2")
	n2 := mustParseNumber(t, "2")
	n10 := mustParseNumber(t, "10")
	nHuge := mustParseNumber(t, "1e308")
	n1000 := mustParseNumber(t, "1000")

	tests := []struct {
		name    string
		op      calculator.Operation
		a       *calculator.Number
		b       *calculator.Number
		wantErr error
		wantMsg string
	}{
		{
			name:    "unsupported operation",
			op:      calculator.Operation("modulo"),
			a:       n10,
			b:       n2,
			wantErr: calculator.ErrUnsupportedOperation,
		},
		{
			name:    "missing operand a",
			op:      calculator.OpAdd,
			a:       nil,
			b:       n2,
			wantErr: calculator.ErrInvalidInput,
		},
		{
			name:    "missing operand b for binary operation",
			op:      calculator.OpAdd,
			a:       n10,
			b:       nil,
			wantErr: calculator.ErrInvalidInput,
		},
		{
			name:    "unexpected operand b for sqrt",
			op:      calculator.OpSqrt,
			a:       n10,
			b:       n2,
			wantErr: calculator.ErrInvalidInput,
		},
		{
			name:    "divide by zero",
			op:      calculator.OpDivide,
			a:       n10,
			b:       n0,
			wantErr: calculator.ErrDivisionByZero,
			wantMsg: "cannot divide by zero",
		},
		{
			name:    "divide by negative zero",
			op:      calculator.OpDivide,
			a:       n10,
			b:       nNeg0,
			wantErr: calculator.ErrDivisionByZero,
			wantMsg: "cannot divide by zero",
		},
		{
			name:    "sqrt negative number",
			op:      calculator.OpSqrt,
			a:       nNeg4,
			b:       nil,
			wantErr: calculator.ErrDomainError,
			wantMsg: "cannot take square root of a negative number",
		},
		{
			name:    "power zero to negative exponent",
			op:      calculator.OpPower,
			a:       n0,
			b:       nNeg2,
			wantErr: calculator.ErrDomainError,
			wantMsg: "cannot raise zero to a negative power",
		},
		{
			name:    "power negative base non-integer exponent",
			op:      calculator.OpPower,
			a:       nNeg4,
			b:       nHalf,
			wantErr: calculator.ErrDomainError,
			wantMsg: "cannot raise a negative number to a non-integer exponent",
		},
		{
			name:    "overflow on multiply",
			op:      calculator.OpMultiply,
			a:       nHuge,
			b:       n10,
			wantErr: calculator.ErrOverflow,
			wantMsg: "calculation result exceeds representable numeric range",
		},
		{
			name:    "overflow on power",
			op:      calculator.OpPower,
			a:       n10,
			b:       n1000,
			wantErr: calculator.ErrOverflow,
			wantMsg: "calculation result exceeds representable numeric range",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := calculator.Calculate(tc.op, tc.a, tc.b)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("Calculate(%s) error = %v, want errors.Is(_, %v)", tc.op, err, tc.wantErr)
			}
			if tc.wantMsg != "" && err.Error() != tc.wantMsg {
				t.Errorf("Calculate(%s) error.Error() = %q, want %q", tc.op, err.Error(), tc.wantMsg)
			}
		})
	}
}

func TestResultJSONSerialization(t *testing.T) {
	a := mustParseNumber(t, "5")
	bZero := mustParseNumber(t, "0")

	// Binary with b=0 must include "b":0.
	resWithZeroB, err := calculator.Calculate(calculator.OpAdd, a, bZero)
	if err != nil {
		t.Fatalf("Calculate unexpected error: %v", err)
	}
	rawWithB, err := json.Marshal(resWithZeroB)
	if err != nil {
		t.Fatalf("json.Marshal unexpected error: %v", err)
	}
	if !strings.Contains(string(rawWithB), `"b":0`) {
		t.Errorf("Marshal(5 + 0) = %s, want to contain %q", rawWithB, `"b":0`)
	}

	// Unary sqrt must omit "b".
	resUnary, err := calculator.Calculate(calculator.OpSqrt, mustParseNumber(t, "9"), nil)
	if err != nil {
		t.Fatalf("Calculate unexpected error: %v", err)
	}
	rawUnary, err := json.Marshal(resUnary)
	if err != nil {
		t.Fatalf("json.Marshal unexpected error: %v", err)
	}
	if strings.Contains(string(rawUnary), `"b"`) {
		t.Errorf("Marshal(sqrt 9) = %s, must omit \"b\"", rawUnary)
	}
}

func ExampleCalculate() {
	a, err := calculator.ParseNumber("0.1")
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	b, err := calculator.ParseNumber("0.2")
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	res, err := calculator.Calculate(calculator.OpAdd, &a, &b)
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	fmt.Printf("%s = %g\n", res.Expression, res.Result)
	// Output: 0.1 + 0.2 = 0.3
}

func ExampleCalculate_percentage() {
	a, err := calculator.ParseNumber("19.99")
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	b, err := calculator.ParseNumber("15")
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	res, err := calculator.Calculate(calculator.OpPercentage, &a, &b)
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	fmt.Printf("%s = %g\n", res.Expression, res.Result)
	// Output: 15% of 19.99 = 2.9985
}
