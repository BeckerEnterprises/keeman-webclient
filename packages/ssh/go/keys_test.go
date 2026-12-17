package main

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"strings"
	"testing"

	"golang.org/x/crypto/ssh"
)

func pemOf(t *testing.T, block *pem.Block, err error) string {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
	return string(pem.EncodeToMemory(block))
}

func publicOf(t *testing.T, text string) ssh.PublicKey {
	t.Helper()
	s, err := ssh.ParsePrivateKey([]byte(text))
	if err != nil {
		t.Fatal(err)
	}
	return s.PublicKey()
}

func TestGenerateEd25519(t *testing.T) {
	info, err := GenerateEd25519("keeman 2026-12-17")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(info.PrivateKey, "-----BEGIN OPENSSH PRIVATE KEY-----\n") {
		t.Fatalf("format: %q", info.PrivateKey[:40])
	}
	pub := publicOf(t, info.PrivateKey)
	want := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(pub))) + " keeman 2026-12-17"
	if info.Line != want || info.Type != ssh.KeyAlgoED25519 {
		t.Fatalf("line %q type %q", info.Line, info.Type)
	}
	if info.Fingerprint != ssh.FingerprintSHA256(pub) || !strings.HasPrefix(info.Fingerprint, "SHA256:") {
		t.Fatalf("fingerprint %q", info.Fingerprint)
	}
	other, _ := GenerateEd25519("")
	if other.PrivateKey == info.PrivateKey || strings.HasSuffix(other.Line, " ") {
		t.Fatal("keys repeat or the line ends with a space")
	}
}

func TestInspectKeyNormalisesToOpenSSH(t *testing.T) {
	ec, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	der, _ := x509.MarshalPKCS8PrivateKey(ec)
	pkcs8 := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	info, reason := InspectKey("\n  "+pkcs8+"\n", "", "imported")
	if reason != "" {
		t.Fatalf("reason %q", reason)
	}
	if !strings.HasPrefix(info.PrivateKey, "-----BEGIN OPENSSH PRIVATE KEY-----") || info.Type != "ecdsa-sha2-nistp384" {
		t.Fatalf("%q %q", info.PrivateKey[:36], info.Type)
	}
	if !strings.HasSuffix(info.Line, " imported") {
		t.Fatalf("line %q", info.Line)
	}

	rsaKey, _ := rsa.GenerateKey(rand.Reader, 2048)
	pkcs1 := string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(rsaKey)}))
	if info, reason := InspectKey(pkcs1, "", ""); reason != "" || info.Type != ssh.KeyAlgoRSA {
		t.Fatalf("rsa: %q %q", reason, info.Type)
	}
}

func TestInspectKeyWithPassphrase(t *testing.T) {
	_, key, _ := ed25519.GenerateKey(rand.Reader)
	block, err := ssh.MarshalPrivateKeyWithPassphrase(key, "alt", []byte("Seepferdchen"))
	encrypted := pemOf(t, block, err)
	if _, reason := InspectKey(encrypted, "", ""); reason != KeyPassphrase {
		t.Fatalf("missing: %q", reason)
	}
	if _, reason := InspectKey(encrypted, "falsch", ""); reason != KeyPassphrase {
		t.Fatalf("wrong: %q", reason)
	}
	info, reason := InspectKey(encrypted, "Seepferdchen", "neu")
	if reason != "" {
		t.Fatalf("right: %q", reason)
	}
	// Stored decrypted: it opens without a passphrase.
	if _, err := ssh.ParseRawPrivateKey([]byte(info.PrivateKey)); err != nil {
		t.Fatalf("still encrypted: %v", err)
	}
	if ssh.FingerprintSHA256(publicOf(t, info.PrivateKey)) != info.Fingerprint {
		t.Fatal("fingerprint differs")
	}
}

func TestInspectKeyRefuses(t *testing.T) {
	weak, _ := rsa.GenerateKey(rand.Reader, 1024)
	pkcs1 := string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(weak)}))
	ec, _ := ecdsa.GenerateKey(elliptic.P224(), rand.Reader)
	der, _ := x509.MarshalPKCS8PrivateKey(ec)
	p224 := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	info, _ := GenerateEd25519("")
	cases := map[string]string{
		pkcs1:                      KeyUnsupported,
		p224:                       KeyUnsupported,
		info.Line:                  KeyInvalid,
		"":                         KeyInvalid,
		"nonsense":                 KeyInvalid,
		strings.Repeat("A", 17000): KeyInvalid,
	}
	for text, want := range cases {
		if _, reason := InspectKey(text, "", ""); reason != want {
			t.Errorf("%.30q: %q, want %q", text, reason, want)
		}
	}
}

func authorized(t *testing.T, srv *server, text string) {
	t.Helper()
	srv.authorized = append(srv.authorized, publicOf(t, text))
}

func TestKeyLoginComesFirst(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	key, _ := GenerateEd25519("")
	authorized(t, srv, key.PrivateKey)
	h := &fakeHost{trust: true, privateKey: key.PrivateKey, password: "Seepferdchen 7!", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, UseKey: true}, h)
	waitReady(t, h)
	if h.passwords != 0 || srv.keyLogins != 1 || h.keyAsks != 1 {
		t.Fatalf("passwords %d key logins %d asks %d", h.passwords, srv.keyLogins, h.keyAsks)
	}
}

func TestEncryptedKeyAsksForThePassphrase(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	_, key, _ := ed25519.GenerateKey(rand.Reader)
	block, err := ssh.MarshalPrivateKeyWithPassphrase(key, "", []byte("Seepferdchen"))
	text := pemOf(t, block, err)
	pub, _ := ssh.NewPublicKey(key.Public())
	srv.authorized = append(srv.authorized, pub)
	h := &fakeHost{trust: true, privateKey: text, passphrases: []string{"falsch", "Seepferdchen"}}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, UseKey: true}, h)
	waitReady(t, h)
	if len(h.retries) != 2 || h.retries[0] || !h.retries[1] || h.passwords != 0 {
		t.Fatalf("retries %v passwords %d", h.retries, h.passwords)
	}
}

func TestWithoutThePassphraseThePasswordFollows(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	_, key, _ := ed25519.GenerateKey(rand.Reader)
	block, err := ssh.MarshalPrivateKeyWithPassphrase(key, "", []byte("Seepferdchen"))
	h := &fakeHost{trust: true, privateKey: pemOf(t, block, err), password: "Seepferdchen 7!", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, UseKey: true}, h)
	waitReady(t, h)
	if len(h.retries) != 1 || h.passwords != 1 {
		t.Fatalf("retries %v passwords %d", h.retries, h.passwords)
	}
}

func TestARefusedKeyFallsBackToThePassword(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	key, _ := GenerateEd25519("")
	h := &fakeHost{trust: true, privateKey: key.PrivateKey, password: "Seepferdchen 7!", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, UseKey: true}, h)
	waitReady(t, h)
	if h.passwords != 1 || srv.keyLogins != 0 {
		t.Fatalf("passwords %d key logins %d", h.passwords, srv.keyLogins)
	}
}

func TestInstallingSkipsTheKey(t *testing.T) {
	srv := newServer(t, signer(t, "ed25519"))
	key, _ := GenerateEd25519("")
	authorized(t, srv, key.PrivateKey)
	h := &fakeHost{trust: true, privateKey: key.PrivateKey, password: "Seepferdchen 7!", hasPassword: true}
	connect(t, srv, Options{User: "deploy", Cols: 80, Rows: 24, Command: "umask 077", UseKey: false}, h)
	waitReady(t, h)
	srv.mu.Lock()
	command := srv.command
	srv.mu.Unlock()
	if h.keyAsks != 0 || h.passwords != 1 || command != "umask 077" {
		t.Fatalf("asks %d passwords %d command %q", h.keyAsks, h.passwords, command)
	}
}
