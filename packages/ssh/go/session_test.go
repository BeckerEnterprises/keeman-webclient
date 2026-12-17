package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"encoding/binary"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
)

// fakeHost records what the session asks and shows.
type fakeHost struct {
	t        *testing.T
	session  *Session
	toServer net.Conn

	trust       bool
	password    string
	hasPassword bool
	answers     []string
	privateKey  string
	passphrases []string

	mu         sync.Mutex
	hostKeys   []string
	keyAsks    int
	retries    []bool
	passwords  int
	questions  [][]string
	out        bytes.Buffer
	banner     string
	ready      chan struct{}
	ended      chan [2]string
	readyClose sync.Once
}

func (h *fakeHost) Send(b []byte) { _, _ = h.toServer.Write(b) }

func (h *fakeHost) HostKey(key ssh.PublicKey) bool {
	h.mu.Lock()
	h.hostKeys = append(h.hostKeys, key.Type())
	h.mu.Unlock()
	return h.trust
}

func (h *fakeHost) Password() (string, bool) {
	h.mu.Lock()
	h.passwords++
	h.mu.Unlock()
	return h.password, h.hasPassword
}

func (h *fakeHost) PrivateKey() (string, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.keyAsks++
	return h.privateKey, h.privateKey != ""
}

func (h *fakeHost) Passphrase(retry bool) (string, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.retries = append(h.retries, retry)
	if len(h.passphrases) == 0 {
		return "", false
	}
	p := h.passphrases[0]
	h.passphrases = h.passphrases[1:]
	return p, true
}

func (h *fakeHost) Interactive(_, _ string, questions []string, _ []bool) ([]string, bool) {
	h.mu.Lock()
	h.questions = append(h.questions, questions)
	h.mu.Unlock()
	if len(questions) == 0 {
		return []string{}, true
	}
	if h.answers == nil {
		return nil, false
	}
	return h.answers, true
}

func (h *fakeHost) Banner(text string) {
	h.mu.Lock()
	h.banner = text
	h.mu.Unlock()
}

func (h *fakeHost) Output(b []byte) {
	h.mu.Lock()
	h.out.Write(b)
	h.mu.Unlock()
}

func (h *fakeHost) Ready() { h.readyClose.Do(func() { close(h.ready) }) }

func (h *fakeHost) End(kind, detail string) { h.ended <- [2]string{kind, detail} }

func (h *fakeHost) output() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.out.String()
}

// server is an SSH server on one side of a pipe.
type server struct {
	config     *ssh.ServerConfig
	authorized []ssh.PublicKey
	keyLogins  int
	passwords  []string
	mu         sync.Mutex
	pty        string
	command    string
	sizes      [][2]uint32
	input      bytes.Buffer
	inputSeen  chan struct{}
}

func (s *server) record(f func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f()
}

func newServer(t *testing.T, keys ...ssh.Signer) *server {
	t.Helper()
	s := &server{inputSeen: make(chan struct{}, 16)}
	s.config = &ssh.ServerConfig{
		PasswordCallback: func(_ ssh.ConnMetadata, pw []byte) (*ssh.Permissions, error) {
			s.record(func() { s.passwords = append(s.passwords, string(pw)) })
			if string(pw) == "Seepferdchen 7!" {
				return nil, nil
			}
			return nil, errHostKeyRejected
		},
		PublicKeyCallback: func(_ ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
			s.mu.Lock()
			defer s.mu.Unlock()
			for _, k := range s.authorized {
				if bytes.Equal(k.Marshal(), key.Marshal()) {
					s.keyLogins++
					return nil, nil
				}
			}
			return nil, errHostKeyRejected
		},
		BannerCallback: func(ssh.ConnMetadata) string { return "Welcome to the test host\n" },
	}
	for _, k := range keys {
		s.config.AddHostKey(k)
	}
	return s
}

func (s *server) serve(t *testing.T, conn net.Conn) {
	sc, chans, reqs, err := ssh.NewServerConn(conn, s.config)
	if err != nil {
		return
	}
	defer sc.Close()
	go ssh.DiscardRequests(reqs)
	for nc := range chans {
		if nc.ChannelType() != "session" {
			_ = nc.Reject(ssh.UnknownChannelType, "no")
			continue
		}
		ch, creqs, err := nc.Accept()
		if err != nil {
			return
		}
		go func() {
			buf := make([]byte, 1024)
			for {
				n, err := ch.Read(buf)
				if n > 0 {
					s.record(func() { s.input.Write(buf[:n]) })
					s.inputSeen <- struct{}{}
				}
				if err != nil {
					return
				}
			}
		}()
		for req := range creqs {
			switch req.Type {
			case "pty-req":
				term := string(req.Payload[4 : 4+binary.BigEndian.Uint32(req.Payload)])
				s.record(func() { s.pty = term })
				_ = req.Reply(true, nil)
			case "window-change":
				cols := binary.BigEndian.Uint32(req.Payload)
				rows := binary.BigEndian.Uint32(req.Payload[4:])
				s.record(func() { s.sizes = append(s.sizes, [2]uint32{cols, rows}) })
			case "shell", "exec":
				if req.Type == "exec" {
					cmd := string(req.Payload[4:])
					s.record(func() { s.command = cmd })
				}
				_ = req.Reply(true, nil)
				_, _ = ch.Write([]byte("hello from the host\r\n"))
			case "keeman-exit":
			default:
				_ = req.Reply(false, nil)
			}
		}
	}
}

func signer(t *testing.T, kind string) ssh.Signer {
	t.Helper()
	var key any
	var err error
	switch kind {
	case "ed25519":
		_, key, err = ed25519.GenerateKey(rand.Reader)
	case "ecdsa":
		key, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	case "rsa1024":
		key, err = rsa.GenerateKey(rand.Reader, 1024)
	}
	if err != nil {
		t.Fatal(err)
	}
	s, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// connect starts a session against srv through a pipe that stands for the
// relay.
func connect(t *testing.T, srv *server, opts Options, h *fakeHost) *Session {
	t.Helper()
	clientEnd, serverEnd := net.Pipe()
	h.t = t
	h.toServer = clientEnd
	h.ready = make(chan struct{})
	h.ended = make(chan [2]string, 1)
	go srv.serve(t, serverEnd)
	s := Start(opts, h)
	h.session = s
	go func() {
		buf := make([]byte, 32*1024)
		for {
			n, err := clientEnd.Read(buf)
			if n > 0 {
				s.Feed(append([]byte(nil), buf[:n]...))
			}
			if err != nil {
				s.EOF()
				return
			}
		}
	}()
	t.Cleanup(func() {
		s.Close()
		_ = clientEnd.Close()
		_ = serverEnd.Close()
	})
	return s
}

func waitEnd(t *testing.T, h *fakeHost) [2]string {
	t.Helper()
	select {
	case e := <-h.ended:
		return e
	case <-time.After(10 * time.Second):
		t.Fatal("session did not end")
	}
	return [2]string{}
}

func waitReady(t *testing.T, h *fakeHost) {
	t.Helper()
	select {
	case <-h.ready:
	case e := <-h.ended:
		t.Fatalf("ended before ready: %v", e)
	case <-time.After(10 * time.Second):
		t.Fatal("session not ready")
	}
}

func TestRejectedHostKeyStopsBeforeThePassword(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	h := &fakeHost{trust: false, password: "Seepferdchen 7!", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24}, h)
	if e := waitEnd(t, h); e[0] != EndHostKey {
		t.Fatalf("end = %v", e)
	}
	if h.passwords != 0 || len(srv.passwords) != 0 {
		t.Fatalf("password asked %d times, server saw %d", h.passwords, len(srv.passwords))
	}
	if len(h.hostKeys) != 1 || h.hostKeys[0] != ssh.KeyAlgoED25519 {
		t.Fatalf("host keys = %v", h.hostKeys)
	}
}

func TestWeakRSAHostKeyIsRejectedWithoutAsking(t *testing.T) {
	srv := newServer(t, signer(t, "rsa1024"))
	h := &fakeHost{trust: true, password: "Seepferdchen 7!", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24}, h)
	if e := waitEnd(t, h); e[0] != EndHostKey {
		t.Fatalf("end = %v", e)
	}
	if len(h.hostKeys) != 0 || h.passwords != 0 {
		t.Fatalf("asked: keys %v, passwords %d", h.hostKeys, h.passwords)
	}
}

func TestShellWithPty(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	h := &fakeHost{trust: true, password: "Seepferdchen 7!", hasPassword: true}
	s := connect(t, srv, Options{User: "deploy", Cols: 100, Rows: 30}, h)
	waitReady(t, h)
	s.Input([]byte("ls\r"))
	select {
	case <-srv.inputSeen:
	case <-time.After(5 * time.Second):
		t.Fatal("no input at the server")
	}
	s.Resize(120, 40)
	deadline := time.Now().Add(5 * time.Second)
	for {
		srv.mu.Lock()
		n := len(srv.sizes)
		srv.mu.Unlock()
		if n > 0 || time.Now().After(deadline) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	for !strings.Contains(h.output(), "hello from the host") && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	srv.mu.Lock()
	defer srv.mu.Unlock()
	if srv.pty != "xterm-256color" || srv.input.String() != "ls\r" || srv.command != "" {
		t.Fatalf("pty %q, input %q, command %q", srv.pty, srv.input.String(), srv.command)
	}
	if len(srv.sizes) != 1 || srv.sizes[0] != [2]uint32{120, 40} {
		t.Fatalf("sizes = %v", srv.sizes)
	}
	if srv.passwords[0] != "Seepferdchen 7!" || !strings.Contains(h.output(), "hello from the host") {
		t.Fatalf("passwords %v, output %q", srv.passwords, h.output())
	}
	if h.banner != "Welcome to the test host\n" {
		t.Fatalf("banner = %q", h.banner)
	}
}

func TestCommandForTheDirectory(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	h := &fakeHost{trust: true, password: "Seepferdchen 7!", hasPassword: true}
	cmd := `cd -- /var/www; exec "$SHELL" -l`
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, Command: cmd}, h)
	waitReady(t, h)
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		srv.mu.Lock()
		got := srv.command
		srv.mu.Unlock()
		if got != "" {
			if got != cmd {
				t.Fatalf("command = %q", got)
			}
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("no exec")
}

func TestWrongPasswordFailsTheLogin(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	h := &fakeHost{trust: true, password: "falsch", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24}, h)
	if e := waitEnd(t, h); e[0] != EndAuth {
		t.Fatalf("end = %v", e)
	}
}

func TestCancelledPassword(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	h := &fakeHost{trust: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24}, h)
	if e := waitEnd(t, h); e[0] != EndCancelled {
		t.Fatalf("end = %v", e)
	}
}

func TestKeyboardInteractive(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	srv.config.PasswordCallback = nil
	srv.config.KeyboardInteractiveCallback = func(_ ssh.ConnMetadata, challenge ssh.KeyboardInteractiveChallenge) (*ssh.Permissions, error) {
		answers, err := challenge("", "", []string{"Password: ", "Verification code: "}, []bool{false, true})
		if err != nil || len(answers) != 2 || answers[0] != "Seepferdchen 7!" || answers[1] != "123456" {
			return nil, errHostKeyRejected
		}
		return nil, nil
	}
	h := &fakeHost{trust: true, answers: []string{"Seepferdchen 7!", "123456"}}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24}, h)
	waitReady(t, h)
	if len(h.questions) != 1 || h.questions[0][1] != "Verification code: " {
		t.Fatalf("questions = %v", h.questions)
	}
}

func TestStoredKeyTypesChooseTheHostKey(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"), signer(t, "ecdsa"))
	h := &fakeHost{trust: false}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, HostKeyAlgorithms: []string{"ecdsa-sha2-nistp256", "ssh-rsa"}}, h)
	waitEnd(t, h)
	if len(h.hostKeys) != 1 || h.hostKeys[0] != ssh.KeyAlgoECDSA256 {
		t.Fatalf("host keys = %v", h.hostKeys)
	}
}

func TestHostKeyAlgorithms(t *testing.T) {
	if _, err := hostKeyAlgorithms([]string{"ssh-rsa", "ssh-dss"}); err == nil {
		t.Fatal("SHA-1 and DSA must not be offered")
	}
	got, _ := hostKeyAlgorithms([]string{"rsa-sha2-256", "ssh-ed25519", "rsa-sha2-256"})
	if strings.Join(got, ",") != "rsa-sha2-256,ssh-ed25519" {
		t.Fatalf("got %v", got)
	}
	all, _ := hostKeyAlgorithms(nil)
	if strings.Join(all, ",") != strings.Join(allowedHostKeyAlgos, ",") {
		t.Fatalf("all = %v", all)
	}
}

func TestNoSHA1InTheConfig(t *testing.T) {
	cfg := clientConfig("u", allowedHostKeyAlgos, nil, nil, nil)
	for _, list := range [][]string{cfg.KeyExchanges, cfg.Ciphers, cfg.MACs, cfg.HostKeyAlgorithms} {
		for _, a := range list {
			if strings.Contains(a, "sha1") || strings.Contains(a, "cbc") || a == "ssh-rsa" {
				t.Fatalf("insecure algorithm %q", a)
			}
		}
	}
}

func TestRelayEndBeforeTheLogin(t *testing.T) {
	h := &fakeHost{trust: true}
	clientEnd, serverEnd := net.Pipe()
	h.toServer = clientEnd
	h.ready = make(chan struct{})
	h.ended = make(chan [2]string, 1)
	go func() {
		buf := make([]byte, 1024)
		_, _ = serverEnd.Read(buf)
	}()
	s := Start(Options{User: "u", Cols: 80, Rows: 24}, h)
	s.Feed([]byte("SSH-2.0-OpenSSH_9.9\r\n"))
	s.EOF()
	if e := waitEnd(t, h); e[0] != EndDisconnected {
		t.Fatalf("end = %v", e)
	}
	_ = clientEnd.Close()
	_ = serverEnd.Close()
}
