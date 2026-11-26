package hub

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func signTestJWT(t *testing.T, claims SessionClaims, secret string) string {
	t.Helper()
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	payloadBytes, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	payload := base64.RawURLEncoding.EncodeToString(payloadBytes)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(header + "." + payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return header + "." + payload + "." + sig
}

func TestVerifyHS256Token(t *testing.T) {
	now := time.Unix(1700000000, 0)
	secret := "test-secret"
	tok := signTestJWT(t, SessionClaims{
		Sub:       "user-1",
		SessionID: "sess-1",
		Role:      "member",
		Exp:       now.Add(5 * time.Minute).Unix(),
	}, secret)

	claims, err := VerifyHS256Token(tok, secret, now)
	if err != nil {
		t.Fatalf("expected valid token, got error: %v", err)
	}
	if claims.SessionID != "sess-1" {
		t.Fatalf("unexpected session: %s", claims.SessionID)
	}

	if _, err := VerifyHS256Token(tok, "wrong-secret", now); err == nil {
		t.Fatal("expected error for invalid signature")
	}
	if _, err := VerifyHS256Token(tok, secret, now.Add(10*time.Minute)); err == nil {
		t.Fatal("expected error for expired token")
	}

	noneAlgHdr := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none","typ":"JWT"}`))
	nonePayload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"user-1","session_id":"sess-1","exp":9999999999}`))
	if _, err := VerifyHS256Token(noneAlgHdr+"."+nonePayload+".", secret, now); err == nil {
		t.Fatal("expected error for alg=none")
	}

	zeroExpTok := signTestJWT(t, SessionClaims{Sub: "user-1", SessionID: "sess-1", Role: "member", Exp: 0}, secret)
	if _, err := VerifyHS256Token(zeroExpTok, secret, now); err == nil {
		t.Fatal("expected error for zero exp claim")
	}
}

func TestIsOriginAllowed(t *testing.T) {
	if !IsOriginAllowed("http://localhost:3000", nil) || !IsOriginAllowed("http://localhost", nil) {
		t.Fatal("expected localhost dev origins to pass")
	}
	if IsOriginAllowed("http://localhost:80.evil.com", nil) || IsOriginAllowed("http://127.0.0.1:@evil.com", nil) {
		t.Fatal("expected spoofed origin hostname to fail")
	}
	if !IsOriginAllowed("https://app.mentrily.com", map[string]bool{"https://app.mentrily.com": true}) {
		t.Fatal("expected allowlisted origin to pass")
	}
	if IsOriginAllowed("https://evil.com", map[string]bool{"https://app.mentrily.com": true}) {
		t.Fatal("expected non-allowlisted origin to fail")
	}
}

func TestRateLimiter(t *testing.T) {
	rl := NewRateLimiter(2, time.Minute)
	base := time.Unix(1700000000, 0)

	if !rl.Allow("sock-1:heartbeat", base) || !rl.Allow("sock-1:heartbeat", base.Add(time.Second)) {
		t.Fatal("expected first two requests to pass")
	}
	if rl.Allow("sock-1:heartbeat", base.Add(2*time.Second)) {
		t.Fatal("expected third request within minute to be throttled")
	}
	if !rl.Allow("sock-1:heartbeat", base.Add(61*time.Second)) {
		t.Fatal("expected budget to replenish after window")
	}
}

func TestHealthHandler(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	HealthHandler(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
}
