// SPDX-License-Identifier: MIT
package main

import (
	"context"
	"encoding/json"
	"io"
	"org.mochi/stream/engine"
	"os"
	"time"
)

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var input struct {
		Hash     string `json:"hash"`
		TestPeer string `json:"testPeer"`
		Trace    bool   `json:"trace"`
	}
	decoder := json.NewDecoder(io.LimitReader(os.Stdin, 4096))
	if decoder.Decode(&input) != nil {
		os.Exit(1)
	}
	// Host closing the pipe cancels metadata lookup and releases an active swarm.
	go func() { _, _ = io.Copy(io.Discard, os.Stdin); cancel() }()
	session, err := engine.Open(ctx, input.Hash, engine.Options{TestPeer: input.TestPeer, CacheBytes: 128 << 20})
	if err != nil {
		_ = json.NewEncoder(os.Stdout).Encode(map[string]string{"error": err.Error()})
		return
	}
	defer session.Close()
	_ = json.NewEncoder(os.Stdout).Encode(session.Ready)
	if input.Trace && input.TestPeer != "" {
		go func() {
			ticker := time.NewTicker(time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					_ = json.NewEncoder(os.Stderr).Encode(session.Snapshot())
				}
			}
		}()
	}
	<-ctx.Done()
}
