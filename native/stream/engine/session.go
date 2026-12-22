// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mochi contributors
package engine

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/iplist"
	"github.com/anacrolix/torrent/metainfo"
	"golang.org/x/time/rate"
)

var hashPattern = regexp.MustCompile(`^[a-fA-F0-9]{40}$`)
var rangePattern = regexp.MustCompile(`^bytes=(\d*)-(\d*)$`)

type Options struct {
	CacheBytes int64
	TestPeer   string
}
type File struct {
	Index int    `json:"index"`
	Name  string `json:"name"`
	Path  string `json:"path"`
	Size  int64  `json:"size"`
}
type Ready struct {
	URL    string `json:"url"`
	Token  string `json:"token"`
	Files  []File `json:"files"`
	Engine string `json:"engine"`
}

// Session owns one swarm. The host closes it on source change or app exit.
// No settings/proxy/control routes are exposed to web content.
type Session struct {
	Ready         Ready
	client        *torrent.Client
	torrent       *torrent.Torrent
	cache         *memStorage
	server        *http.Server
	streams       chan struct{}
	once          sync.Once
	refetchMu     sync.Mutex
	refetching    map[int]chan struct{}
	lifecycle     sync.RWMutex
	closed        atomic.Bool
	lifeCtx       context.Context
	cancel        context.CancelFunc
	statsMu       sync.Mutex
	lastStatsAt   time.Time
	lastReadData  int64
	lastWriteData int64
	downBps       int64
	upBps         int64
}

// privatePeers blocks peer-discovery attempts toward local/metadata addresses.
// A loopback fixture peer is allowed only through the explicit native test option.
type privatePeers struct{}

func (privatePeers) NumRanges() int { return 1 }
func (privatePeers) Lookup(ip net.IP) (iplist.Range, bool) {
	blocked := ip == nil || !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast()
	if v4 := ip.To4(); v4 != nil {
		blocked = blocked || v4[0] == 0 || (v4[0] == 100 && v4[1] >= 64 && v4[1] <= 127) || (v4[0] == 198 && (v4[1] == 18 || v4[1] == 19))
	}
	return iplist.Range{First: ip, Last: ip, Description: "non-public peer"}, blocked
}

// freeListenPort returns a port that accepts BitTorrent listeners on TCP and
// UDP for both address families, so every socket anacrolix opens for the
// client can bind on that number. Windows reserves port blocks for
// Hyper-V/WinNAT that refuse binds (netsh interface ipv4 show excludedportrange
// protocol=udp); a port can be free for TCP and refused for UDP with
// WSAEACCES. anacrolix's own port-0 listen picks a TCP ephemeral port and then
// reuses that number for uTP, which fails with "subsequent listen" and only
// retries through the same OS allocator until it gives up.
func freeListenPort() (int, error) {
	var lastErr error
	var b [2]byte
	for attempt := 0; attempt < 64; attempt++ {
		if _, err := rand.Read(b[:]); err != nil {
			return 0, err
		}
		port := 49152 + int(binary.BigEndian.Uint16(b[:])%16384)
		addr := ":" + strconv.Itoa(port)
		var sockets []io.Closer
		ok := true
		for _, network := range []string{"tcp4", "udp4", "tcp6", "udp6"} {
			var conn io.Closer
			var err error
			if strings.HasPrefix(network, "tcp") {
				var l net.Listener
				l, err = net.Listen(network, addr)
				if err == nil {
					conn = l
				}
			} else {
				var pc net.PacketConn
				pc, err = net.ListenPacket(network, addr)
				if err == nil {
					conn = pc
				}
			}
			if err != nil {
				if strings.HasSuffix(network, "6") && ipv6Unavailable(err) {
					continue
				}
				ok, lastErr = false, err
				break
			}
			sockets = append(sockets, conn)
		}
		for _, s := range sockets {
			_ = s.Close()
		}
		if ok {
			return port, nil
		}
	}
	if lastErr == nil {
		lastErr = errors.New("no bindable TCP/UDP port found")
	}
	return 0, lastErr
}

// ipv6Unavailable reports whether a failed IPv6 bind only means the host has
// no usable IPv6 stack; anacrolix skips such networks the same way.
func ipv6Unavailable(err error) bool {
	return errors.Is(err, syscall.EAFNOSUPPORT) ||
		errors.Is(err, syscall.EPROTONOSUPPORT) ||
		errors.Is(err, syscall.EADDRNOTAVAIL)
}

func Open(ctx context.Context, hash string, options Options) (_ *Session, err error) {
	if !hashPattern.MatchString(hash) {
		return nil, errors.New("invalid torrent hash")
	}
	budget := options.CacheBytes
	if budget == 0 {
		budget = 64 << 20
	}
	if budget < 16<<20 || budget > 128<<20 {
		return nil, errors.New("cache budget must be 16–128 MiB")
	}
	s := &Session{cache: newMemStorage(budget), streams: make(chan struct{}, 4), refetching: make(map[int]chan struct{})}
	s.lifeCtx, s.cancel = context.WithCancel(ctx)
	// Upstream's capped reader recursively retries cancelled reads. Readahead
	// and MaxUnverifiedBytes bound requests without that unsafe contract.
	s.cache.capFn = nil
	defer func() {
		if err != nil {
			s.Close()
		}
	}()
	cfg := torrent.NewDefaultClientConfig()
	listenPort, portErr := freeListenPort()
	if portErr != nil {
		return nil, fmt.Errorf("choose torrent listen port: %w", portErr)
	}
	cfg.ListenPort = listenPort
	cfg.DefaultStorage = s.cache
	cfg.NoDefaultPortForwarding = true
	cfg.DisableWebtorrent = true // ordinary BitTorrent TCP/uTP, no WebRTC dependency at runtime
	cfg.DisableWebseeds = true   // untrusted metainfo must not become an HTTP proxy
	cfg.Seed = true
	cfg.IPBlocklist = privatePeers{}
	// Swarms with 100+ known peers (public trackers, DHT) often have most
	// peers dead: dial a full batch concurrently instead of 8 at a time, or a
	// cold stream can spend its whole 30-second first-read deadline finding a
	// live peer. Values follow the anacrolix defaults the rest of the config
	// was trimmed from.
	cfg.EstablishedConnsPerTorrent = 50
	cfg.HalfOpenConnsPerTorrent = 25
	cfg.TorrentPeersHighWater = 500
	cfg.MaxUnverifiedBytes = 8 << 20
	cfg.DownloadRateLimiter = rate.NewLimiter(50<<20, 4<<20)
	cfg.UploadRateLimiter = rate.NewLimiter(1<<20, 1<<20)
	cfg.Slogger = slog.New(slog.NewTextHandler(io.Discard, nil))
	if options.TestPeer != "" {
		host, port, e := net.SplitHostPort(options.TestPeer)
		n, e2 := strconv.Atoi(port)
		if e != nil || e2 != nil || host != "127.0.0.1" || n < 1 || n > 65535 {
			return nil, errors.New("test peer must be loopback")
		}
		cfg.IPBlocklist = nil
		cfg.NoDHT = true
		cfg.DisableTrackers = true
		cfg.DisablePEX = true
		cfg.DisableUTP = true
	}
	s.client, err = torrent.NewClient(cfg)
	if err != nil {
		return nil, fmt.Errorf("start torrent client: %w", err)
	}
	magnet := "magnet:?xt=urn:btih:" + strings.ToLower(hash)
	if options.TestPeer == "" { // pinned discovery, never addon-supplied tracker URLs
		for _, tracker := range []string{
			"udp://tracker.opentrackr.org:1337/announce",
			"udp://open.demonii.com:1337/announce",
			"udp://tracker.torrent.eu.org:451/announce",
			"udp://open.stealth.si:80/announce",
			"udp://explodie.org:6969/announce",
		} {
			magnet += "&tr=" + url.QueryEscape(tracker)
		}
	}
	s.torrent, err = s.client.AddMagnet(magnet)
	if err != nil {
		return nil, err
	}
	s.cache.refetch = func(_ metainfo.Hash, index int) <-chan struct{} {
		if s.closed.Load() {
			return nil
		}
		s.refetchMu.Lock()
		defer s.refetchMu.Unlock()
		if c := s.refetching[index]; c != nil {
			return c
		}
		c := make(chan struct{})
		s.refetching[index] = c
		go func() {
			defer func() { s.refetchMu.Lock(); delete(s.refetching, index); close(c); s.refetchMu.Unlock() }()
			// Never enter the verifier after teardown has closed its client.
			s.lifecycle.RLock()
			defer s.lifecycle.RUnlock()
			if s.closed.Load() {
				return
			}
			verifyCtx, cancel := context.WithTimeout(s.lifeCtx, 2*time.Second)
			defer cancel()
			_ = s.torrent.Piece(index).VerifyDataContext(verifyCtx)
		}()
		return c
	}
	s.cache.onEvict = func(hash metainfo.Hash, index int) { s.cache.refetch(hash, index) }
	if options.TestPeer != "" {
		addr, _ := net.ResolveTCPAddr("tcp", options.TestPeer)
		s.torrent.AddPeers([]torrent.PeerInfo{{Addr: addr}})
	}
	metadataCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	select {
	case <-s.torrent.GotInfo():
	case <-s.cache.limitHit:
		return nil, s.cache.limitErr
	case <-metadataCtx.Done():
		return nil, fmt.Errorf("torrent metadata unavailable: %w", metadataCtx.Err())
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	info := s.torrent.Info()
	if infoExceedsLimits(info) || len(s.torrent.Files()) > maxFiles {
		return nil, metadataLimitError(info)
	}
	for i, f := range s.torrent.Files() {
		name := f.DisplayPath()
		if unsafePath(name) {
			return nil, errors.New("unsafe torrent file path")
		}
		switch strings.ToLower(path.Ext(name)) {
		case ".mp4", ".webm", ".m4v", ".mkv", ".mov", ".avi":
			if f.Length() > 0 {
				s.Ready.Files = append(s.Ready.Files, File{i, path.Base(name), name, f.Length()})
			}
		}
	}
	if len(s.Ready.Files) == 0 {
		return nil, errors.New("no supported video files in torrent")
	}
	secret := make([]byte, 32)
	if _, err = rand.Read(secret); err != nil {
		return nil, err
	}
	s.Ready.Token = hex.EncodeToString(secret)
	s.Ready.Engine = "mochi-anacrolix"
	// Warm the first playable file's container head and tail immediately so
	// the first HTTP range/probe does not wait behind sequential piece order.
	if len(s.Ready.Files) > 0 {
		s.prioritizeFile(s.Ready.Files[0].Index)
	}
	listener, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return nil, e
	}
	s.Ready.URL = "http://" + listener.Addr().String()
	s.server = &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8 << 10}
	go func() { _ = s.server.Serve(listener) }()
	return s, nil
}

func unsafePath(name string) bool {
	if name == "" || len(name) > 2048 || strings.HasPrefix(name, "/") || strings.ContainsAny(name, "\\\x00\r\n:") {
		return true
	}
	for _, p := range strings.Split(name, "/") {
		if p == "." || p == ".." || p == "" {
			return true
		}
	}
	return false
}

func (s *Session) Close() {
	s.once.Do(func() {
		s.closed.Store(true)
		if s.cancel != nil {
			s.cancel()
		}
		if s.server != nil {
			_ = s.server.Close()
		}
		if s.client != nil {
			s.lifecycle.Lock()
			defer s.lifecycle.Unlock()
			s.client.Close()
		}
		if s.cache != nil {
			_ = s.cache.Close()
		}
	})
}

func parseRange(value string, size int64) (start, end int64, err error) {
	start, end = 0, size-1
	if value == "" {
		return
	}
	match := rangePattern.FindStringSubmatch(value)
	if match == nil || match[1] == "" && match[2] == "" {
		return 0, 0, errors.New("invalid range")
	}
	if match[1] == "" {
		n, e := strconv.ParseInt(match[2], 10, 64)
		if e != nil || n <= 0 {
			return 0, 0, errors.New("invalid suffix")
		}
		start = max(0, size-n)
	} else {
		start, err = strconv.ParseInt(match[1], 10, 64)
		if err != nil {
			return
		}
		if match[2] != "" {
			end, err = strconv.ParseInt(match[2], 10, 64)
			if err != nil {
				return
			}
			end = min(end, size-1)
		}
	}
	if start < 0 || start >= size || end < start {
		err = errors.New("unsatisfiable range")
	}
	return
}

var copyBuffers = sync.Pool{New: func() any { b := make([]byte, 256<<10); return &b }}

// Reads are hash-verified; a stall fails in bounded time. The deadline resets
// per read rather than interrupting a long film after an arbitrary total time.
type deadlineReader struct {
	reader  torrent.Reader
	request *http.Request
	writer  http.ResponseWriter
}

func (r deadlineReader) Read(p []byte) (int, error) {
	ctx, cancel := context.WithTimeout(r.request.Context(), 30*time.Second)
	defer cancel()
	// Read and write deadlines cover separate operations: a peer timeout must
	// still leave time to deliver the recoverable 503 response to the player.
	_ = http.NewResponseController(r.writer).SetWriteDeadline(time.Time{})
	n, err := r.reader.ReadContext(ctx, p)
	// A paused local decoder applies intentional backpressure. Peer reads
	// retain their timeout; authenticated loopback writes end on disconnect.
	_ = http.NewResponseController(r.writer).SetWriteDeadline(time.Time{})
	return n, err
}

// prioritizeFile marks the first 2 MiB and last 1 MiB of a file's pieces as
// high priority. This lets the player read container headers and seek indexes
// without waiting for a sequential download of the start of the film.
func (s *Session) prioritizeFile(index int) {
	if s == nil || s.torrent == nil {
		return
	}
	info := s.torrent.Info()
	files := s.torrent.Files()
	if info == nil || info.PieceLength <= 0 || index < 0 || index >= len(files) {
		return
	}
	file := files[index]
	begin, end := file.BeginPieceIndex(), file.EndPieceIndex()
	if end <= begin {
		return
	}
	headPieces := int((2 << 20) / info.PieceLength)
	if headPieces < 1 {
		headPieces = 1
	}
	tailPieces := int((1 << 20) / info.PieceLength)
	if tailPieces < 1 {
		tailPieces = 1
	}
	for i := begin; i < end && i < begin+headPieces; i++ {
		s.torrent.Piece(i).SetPriority(torrent.PiecePriorityHigh)
	}
	for i := end - 1; i >= begin && i > end-1-tailPieces; i-- {
		s.torrent.Piece(i).SetPriority(torrent.PiecePriorityHigh)
	}
}

// URL-free diagnostics for the native host's explicit loopback test mode.
func (s *Session) Snapshot() map[string]any {
	if s == nil || s.torrent == nil {
		return map[string]any{
			"peers": 0, "seeders": 0, "pieces": 0, "residentBytes": 0,
			"receivedBytes": 0, "pieceCount": 0, "pieceLength": 0,
			"cacheCapacity": 0, "downBps": 0, "upBps": 0,
			"headTailReady": false, "bitmap": []int{},
		}
	}
	stats := s.torrent.Stats()
	s.cache.mu.Lock()
	resident := s.cache.used
	capacity := s.cache.capacity
	s.cache.mu.Unlock()
	pieces := 0
	pieceLength := int64(0)
	info := s.torrent.Info()
	if info != nil {
		pieces = info.NumPieces()
		pieceLength = info.PieceLength
	}
	now := time.Now()
	readData := stats.BytesReadUsefulData.Int64()
	writeData := stats.BytesWrittenData.Int64()
	s.statsMu.Lock()
	var downBps, upBps int64
	if !s.lastStatsAt.IsZero() {
		elapsed := now.Sub(s.lastStatsAt).Seconds()
		if elapsed > 0.05 {
			downBps = int64(float64(readData-s.lastReadData) / elapsed)
			upBps = int64(float64(writeData-s.lastWriteData) / elapsed)
			if downBps < 0 {
				downBps = 0
			}
			if upBps < 0 {
				upBps = 0
			}
			s.downBps = downBps
			s.upBps = upBps
		}
	}
	s.lastStatsAt = now
	s.lastReadData = readData
	s.lastWriteData = writeData
	downBps, upBps = s.downBps, s.upBps
	s.statsMu.Unlock()
	bitmap := make([]int, 0, 200)
	if pieces > 0 {
		const bins = 200
		for b := 0; b < bins; b++ {
			start := b * pieces / bins
			end := (b + 1) * pieces / bins
			if end <= start {
				end = start + 1
			}
			complete, total := 0, 0
			for i := start; i < end && i < pieces; i++ {
				if s.torrent.PieceState(i).Complete {
					complete++
				}
				total++
			}
			if total > 0 {
				bitmap = append(bitmap, complete*100/total)
			}
		}
	}
	headTailReady := s.headTailReady(info, pieceLength)
	return map[string]any{
		"peers":         int64(stats.ActivePeers),
		"seeders":       int64(stats.ConnectedSeeders),
		"pieces":        int64(stats.PiecesComplete),
		"residentBytes": resident,
		"cacheCapacity": capacity,
		"receivedBytes": stats.BytesReadData.Int64(),
		"downBps":       downBps,
		"upBps":         upBps,
		"pieceCount":    pieces,
		"pieceLength":   pieceLength,
		"headTailReady": headTailReady,
		"bitmap":        bitmap,
	}
}

func (s *Session) headTailReady(info *metainfo.Info, pieceLength int64) bool {
	if info == nil || pieceLength <= 0 {
		return false
	}
	files := s.torrent.Files()
	if len(files) == 0 {
		return false
	}
	begin, end := files[0].BeginPieceIndex(), files[0].EndPieceIndex()
	if end <= begin {
		return false
	}
	head := int((2<<20 + pieceLength - 1) / pieceLength)
	tail := int((1<<20 + pieceLength - 1) / pieceLength)
	if head < 1 {
		head = 1
	}
	if tail < 1 {
		tail = 1
	}
	for i := begin; i < end && i < begin+head; i++ {
		if !s.torrent.PieceState(i).Complete {
			return false
		}
	}
	for i := end - 1; i >= begin && i >= end-tail; i-- {
		if !s.torrent.PieceState(i).Complete {
			return false
		}
	}
	return true
}

func (s *Session) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	capability := r.Header.Get("x-mochi-native-token")
	if capability == "" {
		capability = r.URL.Query().Get("token")
	} // AVFoundation cannot set HTTP headers on all requests.
	if "http://"+r.Host != s.Ready.URL || r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(capability), []byte(s.Ready.Token)) != 1 {
		http.Error(w, "invalid stream capability", 403)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", 405)
		return
	}
	if r.URL.Path == "/stats" {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == "HEAD" {
			w.WriteHeader(200)
			return
		}
		_ = json.NewEncoder(w).Encode(s.Snapshot())
		return
	}
	if r.URL.Path != "/" {
		http.Error(w, "invalid stream capability", 403)
		return
	}
	index, e := strconv.Atoi(r.URL.Query().Get("index"))
	var file *File
	if e == nil {
		for i := range s.Ready.Files {
			if s.Ready.Files[i].Index == index {
				file = &s.Ready.Files[i]
				break
			}
		}
	}
	if file == nil {
		http.Error(w, "unknown video file", 404)
		return
	}
	s.prioritizeFile(file.Index)
	start, end, e := parseRange(r.Header.Get("Range"), file.Size)
	if e != nil {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", file.Size))
		http.Error(w, "unsatisfiable range", 416)
		return
	}
	select {
	case s.streams <- struct{}{}:
		defer func() { <-s.streams }()
	default:
		http.Error(w, "too many stream requests", 429)
		return
	}
	status := 200
	if r.Header.Get("Range") != "" {
		status = 206
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, file.Size))
	}
	mediaType := map[string]string{".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mkv": "video/x-matroska", ".mov": "video/quicktime", ".avi": "video/x-msvideo"}[strings.ToLower(path.Ext(file.Name))]
	w.Header().Set("Content-Type", mediaType)
	w.Header().Set("Accept-Ranges", "bytes")
	if r.Method == "HEAD" {
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(status)
		return
	}
	reader := s.torrent.Files()[index].NewReader()
	defer reader.Close()
	// Readahead grows only after contiguous reads. Seeks immediately reset it.
	// No File.Download(): siblings and unwatched remainder stay unrequested.
	reader.SetReadaheadFunc(func(c torrent.ReadaheadContext) int64 {
		return min(32<<20, max(2<<20, 4*(c.CurrentPos-c.ContiguousReadStartPos)))
	})
	if _, e = reader.Seek(start, io.SeekStart); e != nil {
		http.Error(w, "seek failed", 503)
		return
	}
	source := deadlineReader{reader, r, w}
	buffer := copyBuffers.Get().(*[]byte)
	defer copyBuffers.Put(buffer)
	first, e := source.Read((*buffer)[:min(int64(len(*buffer)), end-start+1)])
	if first == 0 && e != nil {
		w.Header().Del("Content-Range")
		w.Header().Del("Content-Type")
		http.Error(w, "torrent peers did not supply the selected file; retry or change source", 503)
		return
	}
	w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
	w.WriteHeader(status)
	if _, e = w.Write((*buffer)[:first]); e != nil {
		return
	}
	_, _ = io.CopyBuffer(w, io.LimitReader(source, end-start+1-int64(first)), *buffer)
}
