package vn.unit.affordability.financial.engine;

import java.math.BigDecimal;
import java.util.regex.Pattern;

/**
 * Strict decimal input parser per KAN-89 v1.0 contract:
 * - Plain dot-decimal string only
 * - Up to 18 integer digits and up to 6 fractional digits
 * - Rejects float artifacts, thousand separators, NaN, Infinity, scientific notation, and whitespace
 */
public final class StrictDecimalParser {

    private static final Pattern STRICT_DECIMAL_PATTERN = Pattern.compile("^-?\\d{1,18}(\\.\\d{1,6})?$");

    private StrictDecimalParser() {
    }

    public static BigDecimal parse(String rawValue) {
        if (rawValue == null || rawValue.isEmpty()) {
            throw new IllegalArgumentException("Decimal value must not be null or empty");
        }
        if (!STRICT_DECIMAL_PATTERN.matcher(rawValue).matches()) {
            throw new IllegalArgumentException("Invalid strict decimal format: " + rawValue);
        }
        return new BigDecimal(rawValue);
    }

    public static BigDecimal parseNonNegative(String rawValue) {
        BigDecimal value = parse(rawValue);
        if (value.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("Decimal value must be non-negative: " + rawValue);
        }
        return value;
    }

    public static String formatNormalized(BigDecimal value) {
        if (value == null) {
            return null;
        }
        BigDecimal stripped = value.stripTrailingZeros();
        if (stripped.compareTo(BigDecimal.ZERO) == 0) {
            return "0";
        }
        return stripped.toPlainString();
    }
}
