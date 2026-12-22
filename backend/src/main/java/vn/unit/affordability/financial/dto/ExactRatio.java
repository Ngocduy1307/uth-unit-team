package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.util.StrictDecimalParser;
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.Objects;

/**
 * Exact rational representation of Debt Service Ratio Q = (D + P) / I when I > 0.
 * Preserves non-terminating quotients (e.g., 8M / 24M = 1/3) so threshold checks
 * and worst-month Q_max comparisons never suffer from rounding drift (RFP AFF 09, KAN-89).
 */
public final class ExactRatio implements Comparable<ExactRatio> {

    public static final MathContext INTERMEDIATE_MC = new MathContext(96, RoundingMode.HALF_UP);

    private final BigDecimal numerator;
    private final BigDecimal denominator;

    private ExactRatio(BigDecimal numerator, BigDecimal denominator) {
        if (numerator == null || denominator == null) {
            throw new IllegalArgumentException("Numerator and denominator must not be null");
        }
        if (denominator.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Denominator must be strictly positive for ExactRatio");
        }
        this.numerator = numerator;
        this.denominator = denominator;
    }

    public static ExactRatio of(BigDecimal numerator, BigDecimal denominator) {
        return new ExactRatio(numerator, denominator);
    }

    public BigDecimal getNumerator() {
        return numerator;
    }

    public BigDecimal getDenominator() {
        return denominator;
    }

    /**
     * Exact comparison Q <= maxRatio via cross-multiplication: (D + P) <= maxRatio * I.
     */
    public boolean isLessThanOrEqualTo(BigDecimal maxRatio) {
        Objects.requireNonNull(maxRatio, "maxRatio must not be null");
        BigDecimal thresholdNumerator = maxRatio.multiply(denominator, INTERMEDIATE_MC);
        return numerator.compareTo(thresholdNumerator) <= 0;
    }

    /**
     * Exact comparison Q > maxRatio via cross-multiplication: (D + P) > maxRatio * I.
     */
    public boolean isGreaterThan(BigDecimal maxRatio) {
        return !isLessThanOrEqualTo(maxRatio);
    }

    /**
     * Exact comparison between two positive-denominator ratios: n1/d1 vs n2/d2 <=> n1*d2 vs n2*d1.
     */
    @Override
    public int compareTo(ExactRatio other) {
        Objects.requireNonNull(other, "other must not be null");
        BigDecimal left = this.numerator.multiply(other.denominator, INTERMEDIATE_MC);
        BigDecimal right = other.numerator.multiply(this.denominator, INTERMEDIATE_MC);
        return left.compareTo(right);
    }

    /**
     * Display helper ONLY. Never use this value for policy threshold decisions.
     */
    public BigDecimal toDecimal(int scale, RoundingMode roundingMode) {
        return numerator.divide(denominator, scale, roundingMode);
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof ExactRatio that)) {
            return false;
        }
        return this.compareTo(that) == 0;
    }

    @Override
    public int hashCode() {
        return numerator.divide(denominator, 12, RoundingMode.HALF_UP).stripTrailingZeros().hashCode();
    }

    @Override
    public String toString() {
        return StrictDecimalParser.formatNormalized(numerator)
                + "/"
                + StrictDecimalParser.formatNormalized(denominator);
    }
}
