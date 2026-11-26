package hub

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type jwtHeader struct {
	Alg string `json:"alg"`
	Typ string `json:"typ"`
}

type SessionClaims struct {
	Sub       string `json:"sub"`
	SessionID string `json:"session_id"`
	Role      string `json:"role"`
	Exp       int64  `json:"exp"`
}

type outboundFrame struct {
	msgType int
	data    []byte
}

type SafePeer struct {
	conn      *websocket.Conn
	out       chan outboundFrame
	done      chan struct{}
	closeOnce sync.Once
}

func NewSafePeer(conn *websocket.Conn) *SafePeer {
	return &SafePeer{
		conn: conn,
		out:  make(chan outboundFrame, 64),
		done: make(chan struct{}),
	}
}

func (p *SafePeer) Send(msgType int, data []byte) bool {
	select {
	case <-p.done:
		return false
	default:
	}
	select {
	case p.out <- outboundFrame{msgType: msgType, data: data}:
		return true
	default:
		// Slow/stalled consumer: disconnect rather than head-of-line block room broadcasts.
		p.Close()
		return false
	}
}

func (p *SafePeer) SendJSON(v interface{}) bool {
	encoded, err := json.Marshal(v)
	if err != nil {
		return false
	}
	return p.Send(websocket.TextMessage, encoded)
}

func (p *SafePeer) RunWriter() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	defer p.Close()

	for {
		select {
		case <-p.done:
			return
		case frame := <-p.out:
			_ = p.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := p.conn.WriteMessage(frame.msgType, frame.data); err != nil {
				return
			}
		case <-ticker.C:
			_ = p.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := p.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (p *SafePeer) Close() {
	p.closeOnce.Do(func() {
		close(p.done)
		_ = p.conn.Close()
	})
}

type RateLimiter struct {
	mu      sync.Mutex
	buckets map[string][]time.Time
	limit   int
	window  time.Duration
	ops     uint64
}

func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	return &RateLimiter{
		buckets: make(map[string][]time.Time),
		limit:   limit,
		window:  window,
	}
}

// Allow enforces per-socket sliding-window budgets and periodically evicts stale keys.
func (rl *RateLimiter) Allow(key string, now time.Time) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	cutoff := now.Add(-rl.window)
	rl.ops++
	if rl.ops%64 == 0 {
		for k, times := range rl.buckets {
			if len(times) == 0 || !times[len(times)-1].After(cutoff) {
				delete(rl.buckets, k)
			}
		}
	}

	existing := rl.buckets[key]
	kept := make([]time.Time, 0, len(existing))
	for _, ts := range existing {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= rl.limit {
		rl.buckets[key] = kept
		return false
	}
	rl.buckets[key] = append(kept, now)
	return true
}

// IsOriginAllowed parses Origin as a URL to prevent spoofed prefixes such as http://localhost:80.evil.com.
func IsOriginAllowed(origin string, allowlist map[string]bool) bool {
	if origin == "" {
		return true
	}
	if len(allowlist) > 0 {
		return allowlist[origin]
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.User != nil || parsed.Scheme != "http" {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	return host == "localhost" || host == "127.0.0.1"
}

// VerifyHS256Token validates short-lived exam proctoring JWTs with strict algorithm and expiration enforcement.
func VerifyHS256Token(token, secret string, now time.Time) (*SessionClaims, error) {
	if secret == "" {
		return nil, errors.New("jwt secret not configured")
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("malformed jwt")
	}

	rawHeader, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, errors.New("invalid header encoding")
	}
	var hdr jwtHeader
	if err := json.Unmarshal(rawHeader, &hdr); err != nil || hdr.Alg != "HS256" {
		return nil, errors.New("unsupported jwt algorithm")
	}

	signingInput := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signingInput))
	expectedSig := mac.Sum(nil)

	actualSig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !hmac.Equal(expectedSig, actualSig) {
		return nil, errors.New("invalid signature")
	}

	rawClaims, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("invalid payload encoding")
	}
	var claims SessionClaims
	if err := json.Unmarshal(rawClaims, &claims); err != nil {
		return nil, errors.New("invalid claims json")
	}
	if claims.Exp <= 0 || now.Unix() > claims.Exp {
		return nil, errors.New("token expired or missing exp")
	}
	if claims.Sub == "" || claims.SessionID == "" {
		return nil, errors.New("missing required claims")
	}
	return &claims, nil
}

func HealthHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"ok","namespace":"/proctoring","engine":"go-1.22"}`))
}
