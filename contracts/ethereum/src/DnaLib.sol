// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title DnaLib
 * @dev Canonical DNA → attribute derivation (plan §3.1).  All functions are internal so the
 *      library is inlined into each consumer rather than deployed as a linked library.
 *
 *      Digit-pair layout (pair index, digits, LSB-first). DNA has 24 digits, so 12 pairs:
 *        0        element gene  → element = pair0 % 6
 *        1        hpGene        (0-99)
 *        2        atkGene       (0-99)
 *        3        defGene       (0-99)
 *        4        intGene       (0-99; magic and crits)
 *        5        mdefGene      (0-99)
 *        6-7      look          (appearance and pose; unused by combat)
 *        8        speedGene     (0-99; the sixth battle stat, which sets turn order)
 *        9        rangeGene     (0-99; Melee, Reach or Ranged on the team map)
 *        10       potentialGene (0-99; growth per level)
 *        11       temperamentGene (0-99; temperament = pair11 % 5)
 *
 *      Tier (rarity) comes from the gene total: the sum of the six stat genes, pairs 1 to 5
 *      and pair 8, from 0 to 594. GameConfig holds the six totals where the tiers above
 *      Common start, so a pet's tier is 1 (Common) to 7 (Fable).
 *
 *      The extract() below predates the six-stat layout and has no on-chain caller: battles
 *      are worked out by the backend's engines, not here. It is left as it was.
 *
 *      Effective stats (integer math, must be bit-identical cross-chain, plan §3.1):
 *        HP   = 100 + 4*hpGene  + 6*level
 *        ATK  = 10  + atkGene   + 2*level
 *        DEF  = 10  + defGene   + 2*level
 *        INT  = 10  + intGene   + 2*level   (initiative + magic + crits)
 *        MDEF = 10  + mdefGene  + 2*level
 *      All multiplied by rarity bonus ×(100 + 5*(rarity−1)) / 100.
 *
 *      Element wheel (plan §3.2): 0→1→2→3→4→5→0.
 *      Striking the *next* element in the cycle: ×115/100.
 *      Striking the *previous*: ×85/100.  All other matchups: ×100/100.
 */
library DnaLib {
    uint256 internal constant DNA_MODULUS = 10 ** 24;
    /// @dev The highest possible gene total: six stat genes of 99 each.
    uint256 internal constant GENE_TOTAL_MAX = 594;
    /// @dev Tiers run from 1 (Common) to 7 (Fable).
    uint8 internal constant TIER_COUNT = 7;

    struct Attrs {
        uint16 hp;
        uint16 atk;
        uint16 def;
        uint16 intl;   // INT: magic attack + initiative + crits
        uint16 mdef;
        uint8  element; // 0-5
    }

    function digitPair(uint256 dna, uint256 pairIdx) internal pure returns (uint256) {
        return (dna / (10 ** (pairIdx * 2))) % 100;
    }

    // extract returns level-scaled, rarity-multiplied battle attributes.
    function extract(uint256 dna, uint8 rarity, uint32 level) internal pure returns (Attrs memory a) {
        uint256 elem = digitPair(dna, 0) % 6;
        uint256 hpG  = digitPair(dna, 1);
        uint256 atkG = digitPair(dna, 2);
        uint256 defG = digitPair(dna, 3);
        uint256 intG = digitPair(dna, 4);
        uint256 mdG  = digitPair(dna, 5);

        uint256 mul = 100 + (uint256(rarity > 0 ? rarity : 1) - 1) * 5;
        uint256 lv  = uint256(level);

        a.hp      = uint16((100 + 4 * hpG  + 6 * lv) * mul / 100);
        a.atk     = uint16((10  +     atkG + 2 * lv) * mul / 100);
        a.def     = uint16((10  +     defG + 2 * lv) * mul / 100);
        a.intl    = uint16((10  +     intG + 2 * lv) * mul / 100);
        a.mdef    = uint16((10  +     mdG  + 2 * lv) * mul / 100);
        a.element = uint8(elem);
    }

    /// @dev The sum of the six stat genes: HP, ATK, DEF, INT and MDEF (pairs 1 to 5) and
    ///      Speed (pair 8). From 0 to GENE_TOTAL_MAX.
    function geneTotal(uint256 dna) internal pure returns (uint256) {
        return digitPair(dna, 1) + digitPair(dna, 2) + digitPair(dna, 3) +
            digitPair(dna, 4) + digitPair(dna, 5) + digitPair(dna, 8);
    }

    /// @dev The tier a gene total falls in. cuts[i] is the lowest total of tier i + 2, so
    ///      cuts[0] is where Uncommon starts and cuts[5] where Fable starts. A total below
    ///      cuts[0] is Common (1). Cuts must be ascending, which GameConfig enforces.
    function tierFor(uint256 total, uint16[6] memory cuts) internal pure returns (uint8 tier) {
        tier = 1;
        for (uint256 i = 0; i < 6; i++) {
            if (total < cuts[i]) break;
            tier = uint8(i + 2);
        }
    }

    // Element advantage for a strike (attacker element vs defender element).
    // Returns 115 (advantage), 85 (disadvantage), or 100 (neutral/same).
    function elementMod(uint8 attacker, uint8 defender) internal pure returns (uint256) {
        if (attacker == defender) return 100;
        if (defender == (attacker + 1) % 6) return 115; // attacker hits its next → advantage
        if (attacker == (defender + 1) % 6) return 85;  // defender is attacker's next → disadvantage
        return 100; // non-adjacent in the 6-cycle → neutral
    }
}
