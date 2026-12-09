//go:build js && wasm

package main

import (
	"syscall/js"

	"golang.org/x/crypto/ssh"
)

func toJS(b []byte) js.Value {
	u := js.Global().Get("Uint8Array").New(len(b))
	js.CopyBytesToJS(u, b)
	return u
}

func fromJS(v js.Value) []byte {
	if !v.InstanceOf(js.Global().Get("Uint8Array")) {
		return nil
	}
	b := make([]byte, v.Get("length").Int())
	js.CopyBytesToGo(b, v)
	return b
}

// await waits for a promise (or a plain value) of the page.
func await(v js.Value) (js.Value, bool) {
	type result struct {
		v  js.Value
		ok bool
	}
	ch := make(chan result, 1)
	then := js.FuncOf(func(_ js.Value, args []js.Value) any {
		r := js.Undefined()
		if len(args) > 0 {
			r = args[0]
		}
		ch <- result{r, true}
		return nil
	})
	catch := js.FuncOf(func(js.Value, []js.Value) any {
		ch <- result{js.Undefined(), false}
		return nil
	})
	js.Global().Get("Promise").Call("resolve", v).Call("then", then, catch)
	r := <-ch
	then.Release()
	catch.Release()
	return r.v, r.ok
}

// jsHost is the page object passed to start.
type jsHost struct{ v js.Value }

func (h jsHost) Send(b []byte) { h.v.Call("send", toJS(b)) }

func (h jsHost) HostKey(key ssh.PublicKey) bool {
	r, ok := await(h.v.Call("hostKey", key.Type(), toJS(key.Marshal())))
	return ok && r.Type() == js.TypeBoolean && r.Bool()
}

func (h jsHost) Password() (string, bool) {
	r, ok := await(h.v.Call("password"))
	if !ok || r.Type() != js.TypeString {
		return "", false
	}
	return r.String(), true
}

func (h jsHost) Interactive(name, instruction string, questions []string, echos []bool) ([]string, bool) {
	qs := make([]any, len(questions))
	es := make([]any, len(echos))
	for i, q := range questions {
		qs[i] = q
	}
	for i, e := range echos {
		es[i] = e
	}
	r, ok := await(h.v.Call("interactive", name, instruction, js.ValueOf(qs), js.ValueOf(es)))
	if !ok || !r.InstanceOf(js.Global().Get("Array")) || r.Length() != len(questions) {
		return nil, false
	}
	answers := make([]string, r.Length())
	for i := range answers {
		a := r.Index(i)
		if a.Type() != js.TypeString {
			return nil, false
		}
		answers[i] = a.String()
	}
	return answers, true
}

func (h jsHost) Banner(text string)      { h.v.Call("banner", text) }
func (h jsHost) Output(b []byte)         { h.v.Call("output", toJS(b)) }
func (h jsHost) Ready()                  { h.v.Call("ready") }
func (h jsHost) End(kind, detail string) { h.v.Call("end", kind, detail) }

func stringsOf(v js.Value) []string {
	if !v.InstanceOf(js.Global().Get("Array")) {
		return nil
	}
	out := make([]string, 0, v.Length())
	for i := 0; i < v.Length(); i++ {
		if s := v.Index(i); s.Type() == js.TypeString {
			out = append(out, s.String())
		}
	}
	return out
}

func intOf(v js.Value, fallback int) int {
	if v.Type() != js.TypeNumber {
		return fallback
	}
	return v.Int()
}

func stringOf(v js.Value) string {
	if v.Type() != js.TypeString {
		return ""
	}
	return v.String()
}

// start(options, host) begins a session and returns its controls. One
// session per worker: the worker ends with the session.
func start(_ js.Value, args []js.Value) any {
	if len(args) < 2 {
		return js.Null()
	}
	o := args[0]
	s := Start(Options{
		User:              stringOf(o.Get("user")),
		Cols:              intOf(o.Get("cols"), 80),
		Rows:              intOf(o.Get("rows"), 24),
		Command:           stringOf(o.Get("command")),
		HostKeyAlgorithms: stringsOf(o.Get("hostKeyAlgorithms")),
	}, jsHost{args[1]})
	return js.ValueOf(map[string]any{
		"feed": js.FuncOf(func(_ js.Value, a []js.Value) any {
			if len(a) > 0 {
				s.Feed(fromJS(a[0]))
			}
			return nil
		}),
		"eof": js.FuncOf(func(js.Value, []js.Value) any {
			s.EOF()
			return nil
		}),
		"input": js.FuncOf(func(_ js.Value, a []js.Value) any {
			if len(a) > 0 {
				s.Input(fromJS(a[0]))
			}
			return nil
		}),
		"resize": js.FuncOf(func(_ js.Value, a []js.Value) any {
			if len(a) > 1 {
				s.Resize(intOf(a[0], 80), intOf(a[1], 24))
			}
			return nil
		}),
		"close": js.FuncOf(func(js.Value, []js.Value) any {
			s.Close()
			return nil
		}),
	})
}

func main() {
	js.Global().Set("keemanSsh", js.ValueOf(map[string]any{
		"start": js.FuncOf(start),
	}))
	select {}
}
