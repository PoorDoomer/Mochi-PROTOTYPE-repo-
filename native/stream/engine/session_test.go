// SPDX-License-Identifier: MIT
package engine

import (
	"context"
	"github.com/anacrolix/torrent/metainfo"
	"net"
	"net/http/httptest"
	"strconv"
	"testing"
)

func TestListenPortBindsTCPAndUDP(t *testing.T) {
	port, err := freeListenPort()
	if err != nil {
		t.Fatal(err)
	}
	addr := ":" + strconv.Itoa(port)
	l, err := net.Listen("tcp4", addr)
	if err != nil {
		t.Fatalf("tcp4 %d: %v", port, err)
	}
	_ = l.Close()
	pc, err := net.ListenPacket("udp4", addr)
	if err != nil {
		t.Fatalf("udp4 %d: %v", port, err)
	}
	_ = pc.Close()
}

func TestEvictionNotifiesBeforeAReadButCloseDoesNot(t *testing.T) {
	cache := newMemStorage(256)
	info := syntheticInfo(256, 2)
	torrent, err := cache.OpenTorrent(context.Background(), info, metainfo.Hash{1})
	if err != nil {
		t.Fatal(err)
	}
	notifications := 0
	cache.onEvict = func(hash metainfo.Hash, piece int) {
		notifications++
		if hash[0] != 1 || piece != 0 {
			t.Fatal("wrong eviction identity")
		}
	}
	for i := 0; i < 2; i++ {
		p := torrent.Piece(info.Piece(i))
		if _, err = p.WriteAt(fillPattern(i, 256), 0); err != nil {
			t.Fatal(err)
		}
		if err = p.MarkComplete(); err != nil {
			t.Fatal(err)
		}
	}
	if notifications != 1 {
		t.Fatal("completion bitmap was not notified at eviction")
	}
	_ = torrent.Close()
	_ = cache.Close()
	if notifications != 1 {
		t.Fatal("teardown should not schedule verifier work")
	}
}

func TestPrivateHTTPBoundaryAndMetadataOnlyHead(t *testing.T) {
	s := &Session{Ready: Ready{URL: "http://127.0.0.1:9999", Token: "secret", Files: []File{{Index: 3, Name: "episode.mkv", Size: 4096}}}, streams: make(chan struct{}, 4)}
	for _, tc := range []struct {
		method, url, token, origin string
		status                     int
	}{
		{"HEAD", "http://127.0.0.1:9999/?index=3", "secret", "", 200},
		{"GET", "http://127.0.0.1:9999/?index=3", "wrong", "", 403},
		{"HEAD", "http://attacker.test:9999/?index=3", "secret", "", 403},
		{"HEAD", "http://127.0.0.1:9999/?index=3", "secret", "https://attacker.test", 403},
		{"HEAD", "http://127.0.0.1:9999/", "secret", "", 404},
		{"POST", "http://127.0.0.1:9999/?index=3", "secret", "", 405},
		{"HEAD", "http://127.0.0.1:9999/?index=0", "secret", "", 404},
		{"HEAD", "http://127.0.0.1:9999/?index=3&token=secret", "", "", 200},
	} {
		r := httptest.NewRequest(tc.method, tc.url, nil)
		r.Header.Set("x-mochi-native-token", tc.token)
		r.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatalf("%s: got %d want %d", tc.url, w.Code, tc.status)
		}
	}
}

func TestRangeSemantics(t *testing.T) {
	for _, tc := range []struct {
		value      string
		start, end int64
		bad        bool
	}{
		{"", 0, 99, false}, {"bytes=0-9", 0, 9, false}, {"bytes=99-", 99, 99, false}, {"bytes=-10", 90, 99, false}, {"bytes=-200", 0, 99, false}, {"bytes=2-999", 2, 99, false},
		{"bytes=1-2,4-5", 0, 0, true}, {"bytes=-0", 0, 0, true}, {"bytes=100-", 0, 0, true}, {"bytes=8-7", 0, 0, true}, {"bytes=99999999999999999999-", 0, 0, true}, {"bytes=-", 0, 0, true},
	} {
		t.Run(tc.value, func(t *testing.T) {
			start, end, err := parseRange(tc.value, 100)
			if (err != nil) != tc.bad || !tc.bad && (start != tc.start || end != tc.end) {
				t.Fatalf("got %d %d %v", start, end, err)
			}
		})
	}
}
func TestPublicPeerBoundary(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "::1", "::ffff:127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "198.18.0.1", "fe80::1", "fc00::1", "224.0.0.1"} {
		if _, blocked := (privatePeers{}).Lookup(net.ParseIP(ip)); !blocked {
			t.Fatal("accepted private peer", ip)
		}
	}
	for _, ip := range []string{"8.8.8.8", "2606:4700:4700::1111"} {
		if _, blocked := (privatePeers{}).Lookup(net.ParseIP(ip)); blocked {
			t.Fatal("blocked public peer", ip)
		}
	}
}
func TestInputValidationBeforeNetworking(t *testing.T) {
	for _, tc := range []struct {
		hash string
		opts Options
	}{{"bad", Options{}}, {"aabb", Options{}}, {"0123456789abcdef0123456789abcdef01234567", Options{CacheBytes: 1}}, {"0123456789abcdef0123456789abcdef01234567", Options{TestPeer: "10.0.0.1:80"}}} {
		if s, err := Open(context.Background(), tc.hash, tc.opts); err == nil {
			s.Close()
			t.Fatal("accepted malformed input")
		}
	}
}
func TestUnsafePaths(t *testing.T) {
	for _, p := range []string{"../a.mp4", "/a.mp4", "C:/a.mp4", "a\\b.mp4", "a/./b.mp4", "a\x00.mp4"} {
		if !unsafePath(p) {
			t.Fatal("accepted path", p)
		}
	}
	if unsafePath("Series/Season 1/episode.mkv") {
		t.Fatal("valid episode path rejected")
	}
}
