package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.ScenarioType;
import vn.unit.affordability.financial.enums.VndRoundingMode;
import lombok.Builder;
import lombok.Value;
import lombok.extern.jackson.Jacksonized;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.Set;

/**
 * Versioned bank policy parameters for affordability calculation (RFP AFF 07, AFF 08, AFF 09, KAN-89).
 */
@Value
@Jacksonized
@Builder
public class PolicyParameters {

    String policyVersion;
    String productVersion;
    LocalDate effectiveFrom;
    LocalDate effectiveTo;

    /**
     * Minimum required monthly residual buffer in VND (inclusive: R >= minResidual).
     */
    BigDecimal minResidual;

    /**
     * Maximum allowed debt service ratio as a decimal (e.g., 0.40 for 40%, inclusive: Q <= maxRatio).
     */
    BigDecimal maxRatio;

    /**
     * Stress 1 & 2 income reduction percentage a (0 <= a <= 1, e.g., 0.20 for 20% reduction).
     */
    BigDecimal stressIncomeReductionRate;

    /**
     * Stress 2 living expense increase percentage b (b >= 0, e.g., 0.10 for 10% increase).
     */
    BigDecimal stressExpenseIncreaseRate;

    /**
     * Approved minimum monthly living expense floor in VND (E_t = max(reviewedExpense_t, floorLivingExpense)).
     */
    BigDecimal floorLivingExpense;

    /**
     * Rounding mode for integer VND display values only.
     */
    @Builder.Default
    VndRoundingMode vndRoundingMode = VndRoundingMode.HALF_UP;

    /**
     * Scenarios that bind the overall policy outcome label.
     */
    @Builder.Default
    Set<ScenarioType> requiredScenarios = EnumSet.allOf(ScenarioType.class);

    public Set<ScenarioType> effectiveRequiredScenarios() {
        if (requiredScenarios == null || requiredScenarios.isEmpty()) {
            return EnumSet.allOf(ScenarioType.class);
        }
        return EnumSet.copyOf(requiredScenarios);
    }
}
