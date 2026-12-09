package main

import (
	"io"
	"net"
	"sync"
	"time"
)

// relayConn is the transport of the SSH connection: bytes from the relay are
// pushed in by the host page, bytes for the relay go out through send. Push
// never blocks, because it is called from the JavaScript event loop; the SSH
// flow control windows bound what can pile up.
type relayConn struct {
	send func([]byte)

	mu     sync.Mutex
	buf    []byte
	eof    bool
	closed bool
	wake   chan struct{}
}

func newRelayConn(send func([]byte)) *relayConn {
	return &relayConn{send: send, wake: make(chan struct{}, 1)}
}

func (c *relayConn) signal() {
	select {
	case c.wake <- struct{}{}:
	default:
	}
}

// push appends bytes from the relay.
func (c *relayConn) push(b []byte) {
	c.mu.Lock()
	if !c.closed && !c.eof {
		c.buf = append(c.buf, b...)
	}
	c.mu.Unlock()
	c.signal()
}

// end marks the end of the relay stream.
func (c *relayConn) end() {
	c.mu.Lock()
	c.eof = true
	c.mu.Unlock()
	c.signal()
}

// ended reports whether the relay stream ended.
func (c *relayConn) ended() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.eof
}

func (c *relayConn) Read(p []byte) (int, error) {
	for {
		c.mu.Lock()
		if c.closed {
			c.mu.Unlock()
			return 0, net.ErrClosed
		}
		if len(c.buf) > 0 {
			n := copy(p, c.buf)
			c.buf = c.buf[n:]
			if len(c.buf) == 0 {
				c.buf = nil
			}
			c.mu.Unlock()
			return n, nil
		}
		if c.eof {
			c.mu.Unlock()
			return 0, io.EOF
		}
		c.mu.Unlock()
		<-c.wake
	}
}

func (c *relayConn) Write(p []byte) (int, error) {
	c.mu.Lock()
	closed := c.closed
	c.mu.Unlock()
	if closed {
		return 0, net.ErrClosed
	}
	c.send(append([]byte(nil), p...))
	return len(p), nil
}

func (c *relayConn) Close() error {
	c.mu.Lock()
	c.closed = true
	c.buf = nil
	c.mu.Unlock()
	c.signal()
	return nil
}

type relayAddr struct{}

func (relayAddr) Network() string { return "relay" }
func (relayAddr) String() string  { return "relay" }

func (c *relayConn) LocalAddr() net.Addr              { return relayAddr{} }
func (c *relayConn) RemoteAddr() net.Addr             { return relayAddr{} }
func (c *relayConn) SetDeadline(time.Time) error      { return nil }
func (c *relayConn) SetReadDeadline(time.Time) error  { return nil }
func (c *relayConn) SetWriteDeadline(time.Time) error { return nil }
