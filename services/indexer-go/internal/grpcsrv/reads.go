package grpcsrv

import (
	"context"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/radcrew/do-not-stop/services/indexer-go/internal/combat"
	"github.com/radcrew/do-not-stop/services/indexer-go/internal/indexer"
	"github.com/radcrew/do-not-stop/services/indexer-go/pb"
)

// readable gates the read RPCs: the cache must exist (promotion) and be warm.
func (s *Server) readable() error {
	if s.roster == nil {
		return status.Error(codes.Unavailable, "roster cache disabled (pre-promotion)")
	}
	if !s.roster.Warm() {
		return status.Error(codes.Unavailable, "roster cache warming up")
	}
	return nil
}

func (s *Server) GetPetState(_ context.Context, req *pb.PetRequest) (*pb.PetResponse, error) {
	if err := s.readable(); err != nil {
		return nil, err
	}
	pet, ok := s.roster.Get(req.GetChain(), req.GetPetId())
	if !ok {
		return nil, status.Errorf(codes.NotFound, "pet %s/%s", req.GetChain(), req.GetPetId())
	}
	return petToProto(pet), nil
}

// EstimateWin runs the combat sim over many seeds and returns pet_id1's win
// probability against pet_id2, both read from the warm roster cache.
func (s *Server) EstimateWin(_ context.Context, req *pb.WinRequest) (*pb.WinResponse, error) {
	if err := s.readable(); err != nil {
		return nil, err
	}
	p1, ok := s.roster.Get(req.GetChain(), req.GetPetId1())
	if !ok {
		return nil, status.Errorf(codes.NotFound, "pet %s/%s", req.GetChain(), req.GetPetId1())
	}
	p2, ok := s.roster.Get(req.GetChain(), req.GetPetId2())
	if !ok {
		return nil, status.Errorf(codes.NotFound, "pet %s/%s", req.GetChain(), req.GetPetId2())
	}

	dna1, rarity1, level1, err := petCombatParams(p1)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "pet %s: %v", p1.PetID, err)
	}
	dna2, rarity2, level2, err := petCombatParams(p2)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "pet %s: %v", p2.PetID, err)
	}

	samples := int(req.GetSamples())
	if samples <= 0 {
		samples = combat.DefaultWinSamples
	}
	// Skill archetypes derive from species pools, which are not live on-chain
	// yet (v2.1 Phase B); pass NoSkill until they land, matching the chain.
	p := combat.EstimateWin(
		dna1, rarity1, level1, combat.NoSkill,
		dna2, rarity2, level2, combat.NoSkill,
		samples, combat.DefaultSkillConfig(),
	)
	return &pb.WinResponse{WinProbability: p, Samples: uint32(samples)}, nil
}

// petCombatParams projects a roster row onto the combat sim's inputs. DNA is up to 24
// decimal digits (PetCore 3.0 writes 24, which does not fit a uint64); rarity/level fit
// their narrow ranges.
//
// The estimate runs today's duel rules on the roster's chain fields. A 3.0 pet's trained
// points and Bond live in the backend, not the roster, so its estimate leaves them out.
func petCombatParams(u indexer.RosterUpdate) (dna combat.DNA, rarity uint8, level uint16, err error) {
	dna, err = combat.ParseDNA(u.DNA)
	if err != nil {
		return combat.DNA{}, 0, 0, err
	}
	return dna, uint8(u.Rarity), uint16(u.Level), nil
}
