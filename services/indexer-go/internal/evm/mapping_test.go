package evm

import (
	"net/http"
	"testing"
)

// A PetCore 3.0.0 pet carries a 24-digit DNA, a birth tier up to 7 and a species id set at
// birth (skill + 8 x animal, up to 119). None of those fit the old assumptions of a 16-digit
// DNA, five tiers or a species below 8, so the mapping must carry all three through as given.
func TestToUpdateKeepsAThreePointZeroPetIntact(t *testing.T) {
	ix := newTestIndexer(t, http.NotFoundHandler(), 10)

	const dna24 = "987654321098765432109876" // above 2^64, so it only survives as text
	raw := subgraphPet{
		ID: "42", Owner: "0xABCDEF", Name: "Raja", DNA: dna24,
		Level: 3, Rarity: 7, SpeciesID: 119,
		ReadyAt: "1770000000", UpdatedAt: "1770000100",
	}

	u, err := ix.toUpdate(raw)
	if err != nil {
		t.Fatalf("toUpdate: %v", err)
	}
	if u.DNA != dna24 {
		t.Errorf("DNA = %q, want %q", u.DNA, dna24)
	}
	if u.Rarity != 7 {
		t.Errorf("Rarity = %d, want 7 (Fable)", u.Rarity)
	}
	if u.SpeciesID != 119 {
		t.Errorf("SpeciesID = %d, want 119", u.SpeciesID)
	}
	if u.Owner != "0xabcdef" {
		t.Errorf("Owner = %q, want it lowercased", u.Owner)
	}
}
