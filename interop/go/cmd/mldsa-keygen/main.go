package main

import (
	"flag"
	"fmt"
	"os"

	fnote "github.com/transparency-dev/formats/note"
)

var name = flag.String("name", "", "Name of the ML-DSA-44 cosigner.")

func main() {
	flag.Parse()
	skey, vkey, err := fnote.GenerateMLDSAKey(*name)
	if err != nil {
		fmt.Fprintln(os.Stderr, "mldsa-keygen:", err)
		os.Exit(1)
	}
	fmt.Println(skey)
	fmt.Println(vkey)
}
