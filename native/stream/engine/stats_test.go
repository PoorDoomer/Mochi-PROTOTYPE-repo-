// SPDX-License-Identifier: MIT
package engine

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestStatsEndpointUsesCapabilityAndReportsEmptySnapshot(t *testing.T) {
	s := &Session{Ready: Ready{URL: "http://127.0.0.1:9999", Token: "secret"}}
	for _, tc := range []struct {
		name, method, url, token string
		status                   int
	}{
		{"get", "GET", "http://127.0.0.1:9999/stats", "secret", 200},
		{"head", "HEAD", "http://127.0.0.1:9999/stats", "secret", 200},
		{"wrong token", "GET", "http://127.0.0.1:9999/stats", "wrong", 403},
		{"post", "POST", "http://127.0.0.1:9999/stats", "secret", 405},
		{"unknown path", "GET", "http://127.0.0.1:9999/nope", "secret", 403},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(tc.method, tc.url, nil)
			r.Header.Set("x-mochi-native-token", tc.token)
			w := httptest.NewRecorder()
			s.ServeHTTP(w, r)
			if w.Code != tc.status {
				t.Fatalf("got %d want %d", w.Code, tc.status)
			}
			if tc.method == "GET" && tc.status == 200 {
				var body map[string]any
				if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				if body["peers"] != float64(0) {
					t.Fatalf("unexpected peers: %v", body["peers"])
				}
				if _, ok := body["bitmap"]; !ok {
					t.Fatal("bitmap missing from telemetry")
				}
			}
		})
	}
}
