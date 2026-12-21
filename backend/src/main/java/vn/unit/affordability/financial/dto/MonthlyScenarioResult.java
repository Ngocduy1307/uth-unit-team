package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.RuleHitCode;
import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

/**
 * Exact and display calculation outputs for a single calendar month under one scenario.
 */
@Value
@Builder
public class MonthlyScenarioResult {

    YearMonth month;
    BigDecimal adjustedIncome;
    BigDecimal effectiveExpense;
    BigDecimal existingDebtService;
    BigDecimal proposedLoanPayment;
    BigDecimal totalDebtService;

    /**
     * Exact unrounded monthly residual R_t = I_adj - E_adj - D_t - P_t.
     */
    BigDecimal exactResidual;

    /**
     * Integer VND rounded display value of R_t per policy vndRoundingMode.
     */
    BigDecimal displayResidualVnd;

    /**
     * Exact rational ratio Q_t = (D_t + P_t) / I_adj when I_adj > 0; null when I_adj <= 0.
     */
    ExactRatio exactRatio;

    /**
     * True when I_adj <= 0 (ratio is UNDEFINED and must route to MANUAL_REVIEW).
     */
    boolean ratioUndefined;

    List<RuleHitCode> ruleHits;
}
