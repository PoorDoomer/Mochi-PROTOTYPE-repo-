// SPDX-License-Identifier: MIT
//go:build cgo

package main

import (
	"context"
	"org.mochi/stream/engine"
	"testing"
)

func TestOutOfOrderNativeRequestsCannotStopNewSession(t *testing.T) {
	older, newer := MochiNextRequest(), MochiNextRequest()
	result := MochiStartRequest(nil, newer)
	MochiFree(result) // invalid hash: no networking
	state.Lock()
	ctx, cancel := context.WithCancel(context.Background())
	session := &engine.Session{}
	state.session = session
	state.cancel = cancel
	state.Unlock()
	MochiStopRequest(older)
	state.Lock()
	same := state.session == session && state.generation == uint64(newer)
	state.Unlock()
	if !same || ctx.Err() != nil {
		t.Fatal("obsolete stop invalidated the newer session")
	}
	result = MochiStartRequest(nil, older)
	MochiFree(result)
	state.Lock()
	same = state.session == session
	state.Unlock()
	if !same {
		t.Fatal("late startup replaced the newer session")
	}
	MochiStopRequest(MochiNextRequest())
	if ctx.Err() == nil {
		t.Fatal("current stop did not cancel context")
	}
}
