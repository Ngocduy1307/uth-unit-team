package vn.unit.affordability.financial.engine;

import java.math.RoundingMode;

/**
 * Approved VND integer display rounding conventions (KAN-89 v1.0).
 * Used ONLY for displayVnd; never used for threshold classification.
 */
public enum VndRoundingMode {
    HALF_UP(RoundingMode.HALF_UP),
    HALF_EVEN(RoundingMode.HALF_EVEN);

    private final RoundingMode javaRoundingMode;

    VndRoundingMode(RoundingMode javaRoundingMode) {
        this.javaRoundingMode = javaRoundingMode;
    }

    public RoundingMode toJavaRoundingMode() {
        return javaRoundingMode;
    }
}
