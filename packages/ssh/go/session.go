// Command ssh is the SSH core of the KeeMan web client: one SSH session per
// web worker, built to WebAssembly. The page owns the relay connection, the
// host key decision and the credentials; this package only speaks SSH.
package main

import (
	"crypto/rsa"
	"errors"
	"io"
	"net"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"

	"golang.org/x/crypto/ssh"
)

// Host is the page side of a session. Calls may block while the user decides;
// they never run on the JavaScript event loop.
type Host interface {
	// Send passes bytes to the relay.
	Send(b []byte)
	// HostKey asks whether to trust the host key. Nothing is sent to the host
	// for authentication before it returns true.
	HostKey(key ssh.PublicKey) bool
	// Password returns the password; false stops the session.
	Password() (string, bool)
	// PrivateKey returns the stored private key (OpenSSH text); false or
	// empty: none. Asked only after the host key check.
	PrivateKey() (string, bool)
	// Passphrase returns the passphrase of an encrypted private key; retry
	// after a wrong one. False: go on without the key.
	Passphrase(retry bool) (string, bool)
	// Interactive answers keyboard-interactive questions; false stops.
	Interactive(name, instruction string, questions []string, echos []bool) ([]string, bool)
	// Banner shows the host's banner before the login.
	Banner(text string)
	// Output shows terminal output.
	Output(b []byte)
	// Ready reports that the shell or command runs.
	Ready()
	// End reports the end of the session, once.
	End(kind, detail string)
}

// Options of a session.
type Options struct {
	User              string
	Cols, Rows        int
	Command           string
	HostKeyAlgorithms []string
	// UseKey: try the entry's private key first (publickey).
	UseKey bool
}

// Ways a session ends, as passed to Host.End.
const (
	EndClosed       = "closed"
	EndHostKey      = "host_key_rejected"
	EndAuth         = "auth_failed"
	EndCancelled    = "cancelled"
	EndDisconnected = "disconnected"
	EndError        = "error"
)

// allowedHostKeyAlgos are the host key algorithms offered, in preference
// order. No certificates, no SHA-1.
var allowedHostKeyAlgos = []string{
	ssh.KeyAlgoED25519,
	ssh.KeyAlgoECDSA256,
	ssh.KeyAlgoECDSA384,
	ssh.KeyAlgoECDSA521,
	ssh.KeyAlgoRSASHA512,
	ssh.KeyAlgoRSASHA256,
}

const minRSABits = 2048

var (
	errHostKeyRejected = errors.New("host key rejected")
	errWeakHostKey     = errors.New("host key too weak")
	errCancelled       = errors.New("cancelled")
	errNoHostKeyAlgos  = errors.New("no usable host key algorithm")
)

// hostKeyAlgorithms keeps the requested algorithms that are allowed, in the
// requested order; none requested means all allowed ones.
func hostKeyAlgorithms(requested []string) ([]string, error) {
	if len(requested) == 0 {
		return slices.Clone(allowedHostKeyAlgos), nil
	}
	var algos []string
	for _, a := range requested {
		if slices.Contains(allowedHostKeyAlgos, a) && !slices.Contains(algos, a) {
			algos = append(algos, a)
		}
	}
	if len(algos) == 0 {
		return nil, errNoHostKeyAlgos
	}
	return algos, nil
}

func checkHostKey(key ssh.PublicKey) error {
	if c, ok := key.(ssh.CryptoPublicKey); ok {
		if k, ok := c.CryptoPublicKey().(*rsa.PublicKey); ok && k.N.BitLen() < minRSABits {
			return errWeakHostKey
		}
	}
	return nil
}

// clientConfig builds the configuration: secure algorithms of x/crypto
// without SHA-1; the methods in the order given (key, password,
// keyboard-interactive).
func clientConfig(user string, algos []string, auth []ssh.AuthMethod, hostKey ssh.HostKeyCallback, banner ssh.BannerCallback) *ssh.ClientConfig {
	supported := ssh.SupportedAlgorithms()
	cfg := &ssh.ClientConfig{
		User:              user,
		Auth:              auth,
		HostKeyCallback:   hostKey,
		BannerCallback:    banner,
		HostKeyAlgorithms: algos,
	}
	cfg.KeyExchanges = supported.KeyExchanges
	cfg.Ciphers = supported.Ciphers
	cfg.MACs = slices.DeleteFunc(supported.MACs, func(m string) bool { return m == ssh.HMACSHA1 })
	return cfg
}

func clamp(v, lo, hi int) int {
	return max(lo, min(v, hi))
}

type action struct {
	input      []byte
	resize     bool
	cols, rows int
}

// Session is one SSH session over the relay.
type Session struct {
	opts Options
	host Host
	conn *relayConn

	mu     sync.Mutex
	queue  []action
	closed bool
	wake   chan struct{}
}

// Start begins a session; the result arrives through host.
func Start(opts Options, host Host) *Session {
	s := &Session{opts: opts, host: host, wake: make(chan struct{}, 1)}
	s.conn = newRelayConn(host.Send)
	go s.run()
	return s
}

// Feed passes bytes from the relay.
func (s *Session) Feed(b []byte) { s.conn.push(b) }

// EOF reports that the relay connection ended.
func (s *Session) EOF() { s.conn.end() }

// Input passes keystrokes to the remote shell.
func (s *Session) Input(b []byte) {
	s.enqueue(action{input: append([]byte(nil), b...)})
}

// Resize passes a new terminal size.
func (s *Session) Resize(cols, rows int) {
	s.enqueue(action{resize: true, cols: cols, rows: rows})
}

// Close ends the session.
func (s *Session) Close() {
	s.mu.Lock()
	s.closed = true
	s.queue = nil
	s.mu.Unlock()
	s.conn.Close()
	s.signal()
}

func (s *Session) isClosed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.closed
}

func (s *Session) signal() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *Session) enqueue(a action) {
	s.mu.Lock()
	if !s.closed {
		s.queue = append(s.queue, a)
	}
	s.mu.Unlock()
	s.signal()
}

func (s *Session) next() (action, bool) {
	for {
		s.mu.Lock()
		if s.closed {
			s.mu.Unlock()
			return action{}, false
		}
		if len(s.queue) > 0 {
			a := s.queue[0]
			s.queue = s.queue[1:]
			s.mu.Unlock()
			return a, true
		}
		s.mu.Unlock()
		<-s.wake
	}
}

func (s *Session) run() {
	kind, detail := s.session()
	s.Close()
	s.host.End(kind, detail)
}

type output struct{ host Host }

func (o output) Write(p []byte) (int, error) {
	o.host.Output(append([]byte(nil), p...))
	return len(p), nil
}

func (s *Session) session() (string, string) {
	algos, err := hostKeyAlgorithms(s.opts.HostKeyAlgorithms)
	if err != nil {
		return EndError, err.Error()
	}
	var rejected, cancelled atomic.Bool
	var auth []ssh.AuthMethod
	if s.opts.UseKey {
		// Read once: the key and its passphrase are asked a single time.
		var once sync.Once
		var signers []ssh.Signer
		auth = append(auth, ssh.PublicKeysCallback(func() ([]ssh.Signer, error) {
			once.Do(func() {
				if signer := loginSigner(s.host); signer != nil {
					signers = []ssh.Signer{signer}
				}
			})
			return signers, nil
		}))
	}
	auth = append(auth,
		ssh.PasswordCallback(func() (string, error) {
			pw, ok := s.host.Password()
			if !ok {
				cancelled.Store(true)
				return "", errCancelled
			}
			return pw, nil
		}),
		ssh.KeyboardInteractive(func(name, instruction string, questions []string, echos []bool) ([]string, error) {
			answers, ok := s.host.Interactive(name, instruction, questions, echos)
			if !ok || len(answers) != len(questions) {
				cancelled.Store(true)
				return nil, errCancelled
			}
			return answers, nil
		}),
	)
	hostKey := func(_ string, _ net.Addr, key ssh.PublicKey) error {
		if err := checkHostKey(key); err != nil {
			rejected.Store(true)
			return err
		}
		if !s.host.HostKey(key) {
			rejected.Store(true)
			return errHostKeyRejected
		}
		return nil
	}
	banner := func(message string) error {
		s.host.Banner(message)
		return nil
	}
	cfg := clientConfig(s.opts.User, algos, auth, hostKey, banner)

	c, chans, reqs, err := ssh.NewClientConn(s.conn, "relay", cfg)
	if err != nil {
		switch {
		case rejected.Load():
			return EndHostKey, ""
		case cancelled.Load():
			return EndCancelled, ""
		case s.isClosed():
			return EndClosed, ""
		case strings.Contains(err.Error(), "unable to authenticate"):
			return EndAuth, ""
		case s.conn.ended():
			return EndDisconnected, ""
		}
		return EndError, err.Error()
	}
	client := ssh.NewClient(c, chans, reqs)
	defer client.Close()

	sess, err := client.NewSession()
	if err != nil {
		return s.failed(err)
	}
	defer sess.Close()
	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.IUTF8:         1,
		ssh.TTY_OP_ISPEED: 38400,
		ssh.TTY_OP_OSPEED: 38400,
	}
	if err := sess.RequestPty("xterm-256color", clamp(s.opts.Rows, 1, 1000), clamp(s.opts.Cols, 1, 1000), modes); err != nil {
		return s.failed(err)
	}
	stdin, err := sess.StdinPipe()
	if err != nil {
		return s.failed(err)
	}
	out := output{s.host}
	sess.Stdout = out
	sess.Stderr = out
	if s.opts.Command != "" {
		err = sess.Start(s.opts.Command)
	} else {
		err = sess.Shell()
	}
	if err != nil {
		return s.failed(err)
	}
	s.host.Ready()
	go s.pump(sess, stdin)

	err = sess.Wait()
	var exit *ssh.ExitError
	switch {
	case err == nil:
		return EndClosed, "0"
	case errors.As(err, &exit):
		return EndClosed, strconv.Itoa(exit.ExitStatus())
	}
	return s.failed(err)
}

func (s *Session) failed(err error) (string, string) {
	switch {
	case s.isClosed():
		return EndClosed, ""
	case s.conn.ended(), errors.Is(err, io.EOF):
		return EndDisconnected, ""
	}
	var missing *ssh.ExitMissingError
	if errors.As(err, &missing) {
		return EndClosed, ""
	}
	return EndError, err.Error()
}

// pump passes keystrokes and size changes to the session in order.
func (s *Session) pump(sess *ssh.Session, stdin io.Writer) {
	for {
		a, ok := s.next()
		if !ok {
			return
		}
		if a.resize {
			_ = sess.WindowChange(clamp(a.rows, 1, 1000), clamp(a.cols, 1, 1000))
			continue
		}
		if _, err := stdin.Write(a.input); err != nil {
			return
		}
	}
}
