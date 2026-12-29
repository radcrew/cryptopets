package combat

import (
	"math/rand/v2"
	"strconv"
	"testing"
)

// dnaFromPairs builds a DNA from its twelve digit pairs, pair 0 first.
func dnaFromPairs(pairs [12]uint64) DNA {
	var d DNA
	mul := uint64(1)
	for i := range 6 {
		d.Lo += pairs[i] * mul
		d.Hi += pairs[i+6] * mul
		mul *= 100
	}
	return d
}

func TestParseDNAReadsTwentyFourDigits(t *testing.T) {
	d, err := ParseDNA("398173550000187130456207")
	if err != nil {
		t.Fatal(err)
	}
	want := [12]uint64{7, 62, 45, 30, 71, 18, 0, 0, 55, 73, 81, 39}
	for i, w := range want {
		if got := d.Pair(uint32(i)); got != w {
			t.Errorf("pair %d = %d, want %d", i, got, w)
		}
	}
	if d.Pair(12) != 0 {
		t.Errorf("pair 12 = %d, want 0", d.Pair(12))
	}
	if got := d.String(); got != "398173550000187130456207" {
		t.Errorf("String() = %s", got)
	}
	if d != dnaFromPairs(want) {
		t.Errorf("ParseDNA = %+v, built from pairs = %+v", d, dnaFromPairs(want))
	}
}

func TestParseDNARefusesWhatNoSnapshotHolds(t *testing.T) {
	for _, s := range []string{"", "-1", "+1", " 1", "1 ", "12a", "0x10", "1234567890123456789012345", "1.5"} {
		if _, err := ParseDNA(s); err == nil {
			t.Errorf("ParseDNA(%q) accepted", s)
		}
	}
	for _, s := range []string{"0", "7", "000000000000000000000001", "999999999999999999999999"} {
		if _, err := ParseDNA(s); err != nil {
			t.Errorf("ParseDNA(%q): %v", s, err)
		}
	}
}

// Every DNA before PetCore 3.0 fits a uint64, and must read exactly as it did when DNA was
// one: the old digitPair divided the whole number by 100^pairIdx.
func TestSixteenDigitDNAReadsAsBefore(t *testing.T) {
	old := func(dna uint64, pairIdx uint32) uint64 {
		div := uint64(1)
		for range pairIdx * 2 {
			div *= 10
		}
		return (dna / div) % 100
	}
	r := rand.New(rand.NewPCG(1, 2))
	for range 2000 {
		v := r.Uint64N(10_000_000_000_000_000) // below 10^16
		d := DNAFromUint64(v)
		parsed, err := ParseDNA(strconv.FormatUint(v, 10))
		if err != nil || parsed != d {
			t.Fatalf("ParseDNA(%d) = %+v, %v; DNAFromUint64 = %+v", v, parsed, err, d)
		}
		if d.String() != strconv.FormatUint(v, 10) {
			t.Fatalf("String() = %s, want %d", d.String(), v)
		}
		for i := range uint32(8) {
			if got, want := d.Pair(i), old(v, i); got != want {
				t.Fatalf("dna %d pair %d = %d, want %d", v, i, got, want)
			}
		}
	}
}
