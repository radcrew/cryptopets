/**
 * A coin amount as a player reads it: whole coins in full, and below one coin four significant
 * digits, rounded half up, with no trailing zeros. A price made of a fee and an oracle's charge
 * came out as "0.000519200000000001" to the last wei; it reads "0.0005192". From one coin up the
 * fraction keeps four places ("1.2346"). The exact figure is the wallet's to show when it asks
 * for the signature.
 */
export function formatCoinAmount(value: bigint, decimals: number, significant = 4): string {
    if (value < 0n) return `-${formatCoinAmount(-value, decimals, significant)}`;
    if (value === 0n) return '0';
    const unit = 10n ** BigInt(decimals);
    // Below one coin, the places run past the fraction's leading zeros to `significant` digits.
    const leadingZeros = value < unit ? decimals - value.toString().length : 0;
    const places = Math.min(decimals, leadingZeros + significant);
    const step = 10n ** BigInt(decimals - places);
    const rounded = (value + step / 2n) / step;
    const digits = rounded.toString().padStart(places + 1, '0');
    const whole = digits.slice(0, digits.length - places);
    const fraction = digits.slice(digits.length - places).replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : whole;
}
