package main

import (
	"context"
	"encoding/base64"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"

	"filippo.io/torchwood"
	"github.com/transparency-dev/formats/note"
	witnessclient "github.com/transparency-dev/witness/client/http"
	"github.com/transparency-dev/witness/persistence/inmemory"
	"github.com/transparency-dev/witness/witness"
	sumdbnote "golang.org/x/mod/sumdb/note"
	"golang.org/x/mod/sumdb/tlog"
)

func main() {
	mode := flag.String("mode", "", "ask or serve")
	witnessURL := flag.String("witness_url", "", "the witness's submission prefix (ask)")
	logSkey := flag.String("log_skey", "", "the log's signer key (ask)")
	logVkey := flag.String("log_vkey", "", "the log's verifier key (serve)")
	witnessKey := flag.String("witness_key", "", "the witness's ML-DSA-44 verifier key (ask) or signer key (serve)")
	size := flag.Int64("size", -1, "the checkpoint's size (ask, required)")
	start := flag.Int64("start", -1, "the subtree's start (ask, required)")
	end := flag.Int64("end", -1, "the subtree's end (ask, required)")
	flag.Parse()
	ctx := context.Background()
	switch *mode {
	case "ask":
		if *size < 0 || *start < 0 || *end < 0 {
			log.Fatal("--size, --start and --end are required")
		}
		ask(ctx, *witnessURL, *logSkey, *witnessKey, *size, *start, *end)
	case "serve":
		serve(ctx, *logVkey, *witnessKey)
	default:
		log.Fatalf("unknown --mode %q", *mode)
	}
}

func buildTree(n int64) tlog.HashReader {
	var stored []tlog.Hash
	r := tlog.HashReaderFunc(func(indexes []int64) ([]tlog.Hash, error) {
		out := make([]tlog.Hash, 0, len(indexes))
		for _, j := range indexes {
			out = append(out, stored[j])
		}
		return out, nil
	})
	for i := int64(0); i < n; i++ {
		hashes, err := tlog.StoredHashes(i, []byte(fmt.Sprintf("leaf %d", i)), r)
		if err != nil {
			log.Fatal(err)
		}
		stored = append(stored, hashes...)
	}
	return r
}

func ask(ctx context.Context, witnessURL, logSkey, witnessVkey string, size, start, end int64) {
	logSigner, err := sumdbnote.NewSigner(logSkey)
	if err != nil {
		log.Fatal(err)
	}
	tree := buildTree(size)
	root, err := tlog.TreeHash(size, tree)
	if err != nil {
		log.Fatal(err)
	}
	text := fmt.Sprintf("%s\n%d\n%s\n", logSigner.Name(), size, base64.StdEncoding.EncodeToString(root[:]))
	signed, err := sumdbnote.Sign(&sumdbnote.Note{Text: text}, logSigner)
	if err != nil {
		log.Fatal(err)
	}
	u, err := url.Parse(witnessURL)
	if err != nil {
		log.Fatal(err)
	}
	client := witnessclient.NewWitness(u, http.DefaultClient)
	cosignature, _, err := client.Update(ctx, 0, signed, nil)
	if err != nil {
		log.Fatalf("add-checkpoint: %v", err)
	}
	witnessed := []byte(text + "\n" + string(cosignature))
	subRoot, err := torchwood.SubtreeHash(start, end, tree)
	if err != nil {
		log.Fatal(err)
	}
	proof, err := torchwood.ProveSubtree(size, start, end, tree)
	if err != nil {
		log.Fatal(err)
	}
	proofBytes := make([][]byte, 0, len(proof))
	for _, h := range proof {
		proofBytes = append(proofBytes, h[:])
	}
	sig, err := client.SignSubtree(ctx, uint64(start), uint64(end), subRoot[:], proofBytes, witnessed)
	if err != nil {
		log.Fatalf("sign-subtree: %v", err)
	}
	verifier, err := note.NewMLDSAVerifier(witnessVkey)
	if err != nil {
		log.Fatal(err)
	}
	if !verifier.VerifySubtree(logSigner.Name(), uint64(start), uint64(end), subRoot[:], sig) {
		log.Fatal("formats/note did not verify the subtree cosignature")
	}
	fmt.Printf("transparency-dev/witness's client got a subtree cosignature for [%d, %d), and formats/note verified it\n", start, end)
}

func serve(ctx context.Context, logVkey, witnessSkey string) {
	logVerifier, err := sumdbnote.NewVerifier(logVkey)
	if err != nil {
		log.Fatal(err)
	}
	signer, err := note.NewMLDSASigner(witnessSkey)
	if err != nil {
		log.Fatal(err)
	}
	w, err := witness.New(ctx, witness.Opts{
		Persistence: inmemory.New(),
		Signers:     []sumdbnote.Signer{signer},
		VerifierForLog: func(_ context.Context, origin string) (sumdbnote.Verifier, bool, error) {
			return logVerifier, origin == logVerifier.Name(), nil
		},
		EnableSubtreeSigning: true,
	})
	if err != nil {
		log.Fatal(err)
	}
	h := witness.NewHTTPHandler(w)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /submit/add-checkpoint", h.AddCheckpoint)
	mux.HandleFunc("POST /submit/sign-subtree", h.SignSubtree)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("listening http://%s/submit\n", listener.Addr())
	log.Fatal(http.Serve(listener, mux))
}
