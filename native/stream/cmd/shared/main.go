// SPDX-License-Identifier: MIT
package main

/*
#include <stdlib.h>
*/
import "C"
import (
	"context"
	"encoding/json"
	"org.mochi/stream/engine"
	"sync"
	"sync/atomic"
	"unsafe"
)

var state struct {
	sync.Mutex
	generation uint64
	cancel     context.CancelFunc
	session    *engine.Session
}
var requestCounter atomic.Uint64

//export MochiNextRequest
func MochiNextRequest() C.ulonglong { return C.ulonglong(requestCounter.Add(1)) }

//export MochiStart
func MochiStart(hash *C.char) *C.char {
	return MochiStartRequest(hash, MochiNextRequest())
}

//export MochiStartRequest
func MochiStartRequest(hash *C.char, request C.ulonglong) *C.char {
	state.Lock()
	if uint64(request) <= state.generation {
		state.Unlock()
		return encoded(map[string]string{"error": "Torrent startup superseded."})
	}
	state.generation = uint64(request)
	generation := state.generation
	if state.cancel != nil {
		state.cancel()
	}
	previous := state.session
	state.session = nil
	ctx, cancel := context.WithCancel(context.Background())
	state.cancel = cancel
	state.Unlock()
	if previous != nil {
		previous.Close()
	}
	session, err := engine.Open(ctx, C.GoString(hash), engine.Options{CacheBytes: 64 << 20})
	state.Lock()
	if generation != state.generation {
		state.Unlock()
		if session != nil {
			session.Close()
		}
		return encoded(map[string]string{"error": "Torrent startup superseded."})
	}
	if err != nil {
		state.Unlock()
		cancel()
		return encoded(map[string]string{"error": err.Error()})
	}
	state.session = session
	state.Unlock()
	return encoded(session.Ready)
}
func encoded(value any) *C.char {
	bytes, err := json.Marshal(value)
	if err != nil {
		return C.CString(`{"error":"Native engine serialization failed."}`)
	}
	return C.CString(string(bytes))
}

//export MochiStop
func MochiStop() {
	MochiStopRequest(MochiNextRequest())
}

//export MochiStopRequest
func MochiStopRequest(request C.ulonglong) {
	state.Lock()
	if uint64(request) <= state.generation {
		state.Unlock()
		return
	}
	state.generation = uint64(request)
	if state.cancel != nil {
		state.cancel()
		state.cancel = nil
	}
	session := state.session
	state.session = nil
	state.Unlock()
	if session != nil {
		session.Close()
	}
}

//export MochiFree
func MochiFree(p *C.char) { C.free(unsafe.Pointer(p)) }
func main()               {}
