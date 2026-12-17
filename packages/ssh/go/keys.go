package main

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"strings"

	"golang.org/x/crypto/ssh"
)

// KeyInfo is a private key in OpenSSH format, unencrypted, with what the
// page shows of it.
type KeyInfo struct {
	PrivateKey  string
	Line        string
	Type        string
	Fingerprint string
}

// Reasons why InspectKey refuses a key.
const (
	KeyInvalid     = "invalid"
	KeyPassphrase  = "passphrase"
	KeyUnsupported = "unsupported"
)

// maxKeyText is the longest key text accepted.
const maxKeyText = 16 * 1024

// GenerateEd25519 creates a key with the CSPRNG (in the browser
// crypto.getRandomValues).
func GenerateEd25519(comment string) (KeyInfo, error) {
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return KeyInfo{}, err
	}
	return describe(key, comment)
}

// InspectKey reads a private key in OpenSSH, PEM or PKCS#8 format,
// decrypted with passphrase if it needs one, and returns it unencrypted in
// OpenSSH format with comment. The reason is empty on success.
func InspectKey(text, passphrase, comment string) (KeyInfo, string) {
	text = strings.TrimSpace(text)
	if text == "" || len(text) > maxKeyText {
		return KeyInfo{}, KeyInvalid
	}
	raw, err := ssh.ParseRawPrivateKey([]byte(text))
	var missing *ssh.PassphraseMissingError
	if errors.As(err, &missing) {
		if passphrase == "" {
			return KeyInfo{}, KeyPassphrase
		}
		raw, err = ssh.ParseRawPrivateKeyWithPassphrase([]byte(text), []byte(passphrase))
		if errors.Is(err, x509.IncorrectPasswordError) {
			return KeyInfo{}, KeyPassphrase
		}
	}
	if err != nil {
		return KeyInfo{}, KeyInvalid
	}
	if !supported(raw) {
		return KeyInfo{}, KeyUnsupported
	}
	info, err := describe(raw, comment)
	if err != nil {
		return KeyInfo{}, KeyInvalid
	}
	return info, ""
}

// supported keys: Ed25519, ECDSA on P-256, P-384 or P-521, RSA from 2048 bits.
func supported(raw any) bool {
	switch k := raw.(type) {
	case ed25519.PrivateKey, *ed25519.PrivateKey:
		return true
	case *ecdsa.PrivateKey:
		switch k.Curve {
		case elliptic.P256(), elliptic.P384(), elliptic.P521():
			return true
		}
	case *rsa.PrivateKey:
		return k.N.BitLen() >= minRSABits
	}
	return false
}

func describe(raw any, comment string) (KeyInfo, error) {
	if k, ok := raw.(*ed25519.PrivateKey); ok {
		raw = *k
	}
	signer, err := ssh.NewSignerFromKey(raw)
	if err != nil {
		return KeyInfo{}, err
	}
	block, err := ssh.MarshalPrivateKey(raw, comment)
	if err != nil {
		return KeyInfo{}, err
	}
	pub := signer.PublicKey()
	return KeyInfo{
		PrivateKey:  string(pem.EncodeToMemory(block)),
		Line:        authorizedLine(pub, comment),
		Type:        pub.Type(),
		Fingerprint: ssh.FingerprintSHA256(pub),
	}, nil
}

// authorizedLine is the line for authorized_keys: type, key and comment.
func authorizedLine(pub ssh.PublicKey, comment string) string {
	line := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(pub)))
	if comment = strings.TrimSpace(comment); comment != "" {
		line += " " + comment
	}
	return line
}

// loginSigner reads the stored key for the login; encrypted keys ask for
// the passphrase until it fits or the page gives up. nil: no usable key.
func loginSigner(host Host) ssh.Signer {
	text, ok := host.PrivateKey()
	if !ok || strings.TrimSpace(text) == "" {
		return nil
	}
	raw, err := ssh.ParseRawPrivateKey([]byte(text))
	var missing *ssh.PassphraseMissingError
	if errors.As(err, &missing) {
		for retry := false; ; retry = true {
			passphrase, ok := host.Passphrase(retry)
			if !ok {
				return nil
			}
			raw, err = ssh.ParseRawPrivateKeyWithPassphrase([]byte(text), []byte(passphrase))
			if !errors.Is(err, x509.IncorrectPasswordError) {
				break
			}
		}
	}
	if err != nil || !supported(raw) {
		return nil
	}
	if k, ok := raw.(*ed25519.PrivateKey); ok {
		raw = *k
	}
	signer, err := ssh.NewSignerFromKey(raw)
	if err != nil {
		return nil
	}
	return signer
}
