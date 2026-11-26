package main

import (
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"mentrily/proctoring-ws/internal/hub"
)

func buildUpgrader() websocket.Upgrader {
	rawAllowed := os.Getenv("ALLOWED_WS_ORIGINS")
	allowed := map[string]bool{}
	for _, o := range strings.Split(rawAllowed, ",") {
		if trimmed := strings.TrimSpace(o); trimmed != "" {
			allowed[trimmed] = true
		}
	}
	return websocket.Upgrader{
		CheckOrigin: func(r *http.Request) bool {
			return hub.IsOriginAllowed(r.Header.Get("Origin"), allowed)
		},
	}
}

func extractToken(r *http.Request) string {
	auth := r.Header.Get("Authorization")
	if strings.HasPrefix(auth, "Bearer ") {
		return strings.TrimPrefix(auth, "Bearer ")
	}
	return r.URL.Query().Get("token")
}

func main() {
	port := os.Getenv("PROCTORING_WS_PORT")
	if port == "" {
		port = "4100"
	}
	secret := os.Getenv("PROCTORING_JWT_SECRET")
	if secret == "" {
		if os.Getenv("PROCTORING_DEV_MODE") == "true" {
			secret = "dev-proctoring-secret-change-me"
		} else {
			log.Fatal("PROCTORING_JWT_SECRET must be set unless PROCTORING_DEV_MODE=true")
		}
	}

	upgrader := buildUpgrader()
	limiter := hub.NewRateLimiter(300, time.Minute)
	var roomsMu sync.RWMutex
	rooms := make(map[string]map[*hub.SafePeer]struct{})

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", hub.HealthHandler)
	mux.HandleFunc("/proctoring", func(w http.ResponseWriter, r *http.Request) {
		claims, err := hub.VerifyHS256Token(extractToken(r), secret, time.Now())
		if err != nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		conn.SetReadLimit(64 * 1024)
		_ = conn.SetReadDeadline(time.Now().Add(90 * time.Second))
		conn.SetPongHandler(func(string) error {
			return conn.SetReadDeadline(time.Now().Add(90 * time.Second))
		})

		peer := hub.NewSafePeer(conn)
		go peer.RunWriter()
		defer peer.Close()

		roomsMu.Lock()
		if rooms[claims.SessionID] == nil {
			rooms[claims.SessionID] = make(map[*hub.SafePeer]struct{})
		}
		rooms[claims.SessionID][peer] = struct{}{}
		roomsMu.Unlock()

		defer func() {
			roomsMu.Lock()
			delete(rooms[claims.SessionID], peer)
			if len(rooms[claims.SessionID]) == 0 {
				delete(rooms, claims.SessionID)
			}
			roomsMu.Unlock()
		}()

		for {
			msgType, data, err := conn.ReadMessage()
			if err != nil {
				break
			}
			_ = conn.SetReadDeadline(time.Now().Add(90 * time.Second))
			if !limiter.Allow(claims.Sub+":"+claims.SessionID, time.Now()) {
				peer.SendJSON(map[string]string{"error": "rate_limit_exceeded"})
				continue
			}

			roomsMu.RLock()
			targets := make([]*hub.SafePeer, 0, len(rooms[claims.SessionID]))
			for candidate := range rooms[claims.SessionID] {
				if candidate != peer {
					targets = append(targets, candidate)
				}
			}
			roomsMu.RUnlock()

			for _, target := range targets {
				target.Send(msgType, data)
			}
		}
	})

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("proctoring-ws listening on :%s", port)
	log.Fatal(srv.ListenAndServe())
}
