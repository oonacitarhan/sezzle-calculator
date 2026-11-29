// Package calculator implements exact decimal and IEEE-754 arithmetic operations.
package calculator

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"math/big"
	"strconv"
	"strings"
)

// Operation identifies a supported arithmetic operation.
type Operation string

// Supported arithmetic operations.
const (
	OpAdd        Operation = "add"
	OpSubtract   Operation = "subtract"
	OpMultiply   Operation = "multiply"
	OpDivide     Operation = "divide"
	OpPower      Operation = "power"
	OpSqrt       Operation = "sqrt"
	OpPercentage Operation = "percentage"
)

// Arity describes how many operands an operation accepts.
type Arity string

// Operation arity values.
const (
	ArityBinary        Arity = "binary"
	ArityUnary         Arity = "unary"
	ArityUnaryOrBinary Arity = "unary_or_binary"
)

const (
	maxRationalTokenLen = 64
	maxRationalExponent = 30
)

// Sentinel errors returned by calculator validation and evaluation.
var (
	ErrInvalidNumber        = errors.New("invalid number")
	ErrInvalidInput         = errors.New("invalid input")
	ErrUnsupportedOperation = errors.New("unsupported operation")
	ErrDivisionByZero       = errors.New("cannot divide by zero")
	ErrDomainError          = errors.New("domain error")
	ErrOverflow             = errors.New("calculation result exceeds representable numeric range")
)

type calcError struct {
	sentinel error
	message  string
}

func (e *calcError) Error() string {
	return e.message
}

func (e *calcError) Unwrap() error {
	return e.sentinel
}

// OperationInfo describes a calculator operation for API discovery.
type OperationInfo struct {
	Name        Operation `json:"name"`
	Symbol      string    `json:"symbol"`
	Arity       Arity     `json:"arity"`
	Description string    `json:"description"`
}

var operationCatalog = []OperationInfo{
	{
		Name:        OpAdd,
		Symbol:      "+",
		Arity:       ArityBinary,
		Description: "Adds two numbers (a + b)",
	},
	{
		Name:        OpSubtract,
		Symbol:      "−",
		Arity:       ArityBinary,
		Description: "Subtracts b from a (a - b)",
	},
	{
		Name:        OpMultiply,
		Symbol:      "×",
		Arity:       ArityBinary,
		Description: "Multiplies two numbers (a * b)",
	},
	{
		Name:        OpDivide,
		Symbol:      "÷",
		Arity:       ArityBinary,
		Description: "Divides a by b (a / b)",
	},
	{
		Name:        OpPower,
		Symbol:      "^",
		Arity:       ArityBinary,
		Description: "Raises a to the power of b (a ^ b)",
	},
	{
		Name:        OpSqrt,
		Symbol:      "√",
		Arity:       ArityUnary,
		Description: "Computes the non-negative square root of a",
	},
	{
		Name:        OpPercentage,
		Symbol:      "%",
		Arity:       ArityUnaryOrBinary,
		Description: "Computes a / 100 when b is omitted, or (a / 100) * b when b is provided",
	},
}

// Number represents a strictly validated JSON numeric operand that retains
// its original decimal token for bounded exact rational arithmetic.
type Number struct {
	value float64
	raw   string
}

// Result holds the evaluated output and formatted expression of a calculation.
type Result struct {
	Operation  Operation `json:"operation"`
	A          float64   `json:"a"`
	B          *float64  `json:"b,omitempty"`
	Result     float64   `json:"result"`
	Expression string    `json:"expression"`
}

// NewNumber constructs a Number from a finite float64 value.
func NewNumber(v float64) (Number, error) {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return Number{}, ErrInvalidNumber
	}
	v = normalizeZero(v)
	return Number{
		value: v,
		raw:   strconv.FormatFloat(v, 'g', -1, 64),
	}, nil
}

// ParseNumber parses a strict JSON number literal into a finite Number.
func ParseNumber(raw string) (Number, error) {
	if !isValidJSONNumber(raw) {
		return Number{}, ErrInvalidNumber
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return Number{}, ErrInvalidNumber
	}
	return Number{
		value: normalizeZero(v),
		raw:   raw,
	}, nil
}

// Float64 returns the IEEE-754 float64 value of n.
func (n Number) Float64() float64 {
	return normalizeZero(n.value)
}

// Raw returns the original numeric token used to construct n.
func (n Number) Raw() string {
	if n.raw == "" {
		return strconv.FormatFloat(normalizeZero(n.value), 'g', -1, 64)
	}
	return n.raw
}

// UnmarshalJSON implements json.Unmarshaler with strict RFC 8259 numeric validation.
func (n *Number) UnmarshalJSON(data []byte) error {
	trimmed := string(bytes.TrimSpace(data))
	parsed, err := ParseNumber(trimmed)
	if err != nil {
		return err
	}
	*n = parsed
	return nil
}

// MarshalJSON implements json.Marshaler.
func (n Number) MarshalJSON() ([]byte, error) {
	v := normalizeZero(n.value)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return nil, ErrInvalidNumber
	}
	return []byte(strconv.FormatFloat(v, 'g', -1, 64)), nil
}

// Operations returns metadata for all supported calculator operations.
func Operations() []OperationInfo {
	out := make([]OperationInfo, len(operationCatalog))
	copy(out, operationCatalog)
	return out
}

// LookupOperation returns metadata for op and reports whether it is supported.
func LookupOperation(op Operation) (OperationInfo, bool) {
	for _, info := range operationCatalog {
		if info.Name == op {
			return info, true
		}
	}
	return OperationInfo{}, false
}

// Calculate validates the operation and operands, evaluates the result using
// exact rational arithmetic when operands have bounded decimal representation,
// and returns the formatted calculation Result.
func Calculate(op Operation, a *Number, b *Number) (Result, error) {
	info, ok := LookupOperation(op)
	if !ok {
		return Result{}, &calcError{
			sentinel: ErrUnsupportedOperation,
			message:  fmt.Sprintf("unsupported operation %q", op),
		}
	}

	if a == nil {
		return Result{}, &calcError{
			sentinel: ErrInvalidInput,
			message:  "operand a is required",
		}
	}

	switch info.Arity {
	case ArityBinary:
		if b == nil {
			return Result{}, &calcError{
				sentinel: ErrInvalidInput,
				message:  fmt.Sprintf("operand b is required for %s", op),
			}
		}
	case ArityUnary:
		if b != nil {
			return Result{}, &calcError{
				sentinel: ErrInvalidInput,
				message:  fmt.Sprintf("operand b is not allowed for %s", op),
			}
		}
	case ArityUnaryOrBinary:
		// Both unary and binary forms are valid.
	}

	resVal, err := evaluate(op, *a, b)
	if err != nil {
		return Result{}, err
	}
	if math.IsNaN(resVal) || math.IsInf(resVal, 0) {
		return Result{}, ErrOverflow
	}
	resVal = normalizeZero(resVal)

	aVal := a.Float64()
	var bPtr *float64
	if b != nil {
		bVal := b.Float64()
		bPtr = &bVal
	}

	return Result{
		Operation:  op,
		A:          aVal,
		B:          bPtr,
		Result:     resVal,
		Expression: formatExpression(info, aVal, bPtr),
	}, nil
}

func evaluate(op Operation, a Number, b *Number) (float64, error) {
	switch op {
	case OpAdd:
		return evalAdd(a, *b), nil
	case OpSubtract:
		return evalSubtract(a, *b), nil
	case OpMultiply:
		return evalMultiply(a, *b), nil
	case OpDivide:
		return evalDivide(a, *b)
	case OpPower:
		return evalPower(a, *b)
	case OpSqrt:
		return evalSqrt(a)
	case OpPercentage:
		return evalPercentage(a, b), nil
	default:
		return 0, &calcError{
			sentinel: ErrUnsupportedOperation,
			message:  fmt.Sprintf("unsupported operation %q", op),
		}
	}
}

func evalAdd(a, b Number) float64 {
	if ra, rb, ok := boundedPair(a, b); ok {
		return ratToFloat64(new(big.Rat).Add(ra, rb))
	}
	return a.Float64() + b.Float64()
}

func evalSubtract(a, b Number) float64 {
	if ra, rb, ok := boundedPair(a, b); ok {
		return ratToFloat64(new(big.Rat).Sub(ra, rb))
	}
	return a.Float64() - b.Float64()
}

func evalMultiply(a, b Number) float64 {
	if ra, rb, ok := boundedPair(a, b); ok {
		return ratToFloat64(new(big.Rat).Mul(ra, rb))
	}
	return a.Float64() * b.Float64()
}

func evalDivide(a, b Number) (float64, error) {
	if b.Float64() == 0 {
		return 0, ErrDivisionByZero
	}
	if ra, rb, ok := boundedPair(a, b); ok && rb.Sign() != 0 {
		return ratToFloat64(new(big.Rat).Quo(ra, rb)), nil
	}
	return a.Float64() / b.Float64(), nil
}

func evalPower(a, b Number) (float64, error) {
	av := a.Float64()
	bv := b.Float64()
	if av == 0 && bv < 0 {
		return 0, &calcError{
			sentinel: ErrDomainError,
			message:  "cannot raise zero to a negative power",
		}
	}
	if av < 0 && math.Trunc(bv) != bv {
		return 0, &calcError{
			sentinel: ErrDomainError,
			message:  "cannot raise a negative number to a non-integer exponent",
		}
	}
	return math.Pow(av, bv), nil
}

func evalSqrt(a Number) (float64, error) {
	av := a.Float64()
	if av < 0 {
		return 0, &calcError{
			sentinel: ErrDomainError,
			message:  "cannot take square root of a negative number",
		}
	}
	return math.Sqrt(av), nil
}

func evalPercentage(a Number, b *Number) float64 {
	hundred := big.NewRat(100, 1)
	if b == nil {
		if ra, ok := toBoundedRat(a); ok {
			return ratToFloat64(new(big.Rat).Quo(ra, hundred))
		}
		return a.Float64() / 100
	}
	if ra, rb, ok := boundedPair(a, *b); ok {
		resRat := new(big.Rat).Quo(ra, hundred)
		resRat.Mul(resRat, rb)
		return ratToFloat64(resRat)
	}
	return (a.Float64() / 100) * b.Float64()
}

func ratToFloat64(r *big.Rat) float64 {
	v, exact := r.Float64()
	_ = exact
	return v
}

func boundedPair(a, b Number) (*big.Rat, *big.Rat, bool) {
	ra, ok := toBoundedRat(a)
	if !ok {
		return nil, nil, false
	}
	rb, ok := toBoundedRat(b)
	if !ok {
		return nil, nil, false
	}
	return ra, rb, true
}

func toBoundedRat(n Number) (*big.Rat, bool) {
	raw := n.Raw()
	if len(raw) > maxRationalTokenLen {
		return nil, false
	}
	if expIdx := strings.IndexAny(raw, "eE"); expIdx >= 0 {
		exp, err := strconv.Atoi(raw[expIdx+1:])
		if err != nil || exp < -maxRationalExponent || exp > maxRationalExponent {
			return nil, false
		}
	}
	r, ok := new(big.Rat).SetString(raw)
	if !ok {
		return nil, false
	}
	return r, true
}

func formatExpression(info OperationInfo, a float64, b *float64) string {
	aStr := formatNumber(a)
	switch info.Name {
	case OpSqrt:
		return fmt.Sprintf("%s%s", info.Symbol, aStr)
	case OpPercentage:
		if b == nil {
			return fmt.Sprintf("%s%%", aStr)
		}
		return fmt.Sprintf("%s%% of %s", formatNumber(*b), aStr)
	default:
		return fmt.Sprintf("%s %s %s", aStr, info.Symbol, formatNumber(*b))
	}
}

func formatNumber(v float64) string {
	v = normalizeZero(v)
	abs := math.Abs(v)
	if v == 0 || (abs >= 1e-6 && abs < 1e12) {
		return strconv.FormatFloat(v, 'f', -1, 64)
	}
	return strconv.FormatFloat(v, 'g', -1, 64)
}

func normalizeZero(v float64) float64 {
	if v == 0 {
		return 0
	}
	return v
}

// isValidJSONNumber validates s against RFC 8259 number grammar:
// -? (0 | [1-9][0-9]*) (\.[0-9]+)? ([eE][+-]?[0-9]+)?
func isValidJSONNumber(s string) bool {
	if s == "" {
		return false
	}
	i := 0
	if s[i] == '-' {
		i++
		if i == len(s) {
			return false
		}
	}

	if s[i] == '0' {
		i++
	} else if s[i] >= '1' && s[i] <= '9' {
		i++
		for i < len(s) && s[i] >= '0' && s[i] <= '9' {
			i++
		}
	} else {
		return false
	}

	if i < len(s) && s[i] == '.' {
		i++
		if i == len(s) || s[i] < '0' || s[i] > '9' {
			return false
		}
		for i < len(s) && s[i] >= '0' && s[i] <= '9' {
			i++
		}
	}

	if i < len(s) && (s[i] == 'e' || s[i] == 'E') {
		i++
		if i < len(s) && (s[i] == '+' || s[i] == '-') {
			i++
		}
		if i == len(s) || s[i] < '0' || s[i] > '9' {
			return false
		}
		for i < len(s) && s[i] >= '0' && s[i] <= '9' {
			i++
		}
	}

	return i == len(s)
}
