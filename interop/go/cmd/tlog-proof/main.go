package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"filippo.io/torchwood"
	fnote "github.com/transparency-dev/formats/note"
	"github.com/transparency-dev/formats/proof"
	"github.com/transparency-dev/tessera/client"
	"golang.org/x/mod/sumdb/note"
	"golang.org/x/mod/sumdb/tlog"
)

var (
	mode        = flag.String("mode", "", "verify: check a proof with formats/proof and torchwood; make: write a proof for a log on disk.")
	storageDir  = flag.String("storage_dir", "", "Root directory of the log (make).")
	vkey        = flag.String("vkey", "", "Verifier key of the log.")
	origin      = flag.String("origin", "", "Origin of the log.")
	witnessVkey = flag.String("witness_vkey", "", "Cosignature verifier key of a witness that must have cosigned (verify).")
	index       = flag.Uint64("index", 0, "Index of the entry (make).")
	entryFile   = flag.String("entry", "", "File holding the entry (verify).")
	proofFile   = flag.String("proof", "", "Proof file to read (verify) or write (make).")
)

func main() {
	flag.Parse()
	var err error
	switch *mode {
	case "verify":
		err = verify()
	case "make":
		err = make_(context.Background())
	default:
		err = fmt.Errorf("unknown mode %q", *mode)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "tlog-proof:", err)
		os.Exit(1)
	}
}

func verify() error {
	raw, err := os.ReadFile(*proofFile)
	if err != nil {
		return err
	}
	var parsed proof.TLogProof
	if err := parsed.Unmarshal(raw); err != nil {
		return fmt.Errorf("formats/proof refused the proof: %w", err)
	}
	logVerifier, err := note.NewVerifier(*vkey)
	if err != nil {
		return fmt.Errorf("parse log verifier key: %w", err)
	}
	policies := []torchwood.Policy{torchwood.OriginPolicy(*origin), torchwood.SingleVerifierPolicy(logVerifier)}
	if *witnessVkey != "" {
		witness, err := fnote.NewVerifierForCosignatureV1(*witnessVkey)
		if err != nil {
			return fmt.Errorf("parse witness verifier key: %w", err)
		}
		policies = append(policies, torchwood.SingleVerifierPolicy(witness))
	}
	entry, err := os.ReadFile(*entryFile)
	if err != nil {
		return err
	}
	policy := torchwood.ThresholdPolicy(len(policies), policies...)
	if err := torchwood.VerifyProof(policy, tlog.RecordHash(entry), raw); err != nil {
		return fmt.Errorf("torchwood refused the proof: %w", err)
	}
	witnessed := ""
	if *witnessVkey != "" {
		witnessed = " and its witness"
	}
	fmt.Printf("formats/proof parsed, and torchwood verified, tessellog's proof for entry %d against the log%s\n", parsed.Index, witnessed)
	return nil
}

func make_(ctx context.Context) error {
	logVerifier, err := note.NewVerifier(*vkey)
	if err != nil {
		return fmt.Errorf("parse log verifier key: %w", err)
	}
	fetcher := client.FileFetcher{Root: *storageDir}
	latest, _, _, err := client.FetchCheckpoint(ctx, fetcher.ReadCheckpoint, logVerifier, *origin)
	if err != nil {
		return fmt.Errorf("open latest checkpoint: %w", err)
	}
	signed, err := os.ReadFile(filepath.Join(*storageDir, "checkpoint"))
	if err != nil {
		return err
	}
	builder, err := client.NewProofBuilder(ctx, latest.Size, fetcher.ReadTile)
	if err != nil {
		return fmt.Errorf("create proof builder: %w", err)
	}
	inclusion, err := builder.InclusionProof(ctx, *index)
	if err != nil {
		return fmt.Errorf("build inclusion proof: %w", err)
	}
	record := make(tlog.RecordProof, len(inclusion))
	for i, h := range inclusion {
		copy(record[i][:], h)
	}
	return os.WriteFile(*proofFile, torchwood.FormatProof(int64(*index), record, signed), 0o644)
}
