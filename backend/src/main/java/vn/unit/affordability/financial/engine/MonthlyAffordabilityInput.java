package vn.unit.affordability.financial.engine;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

/**
 * Reviewed monthly input vector for one calendar month t (RFP AFF 01..05, KAN-89).
 */
@Value
@Builder
public class MonthlyAffordabilityInput {

    YearMonth month;

    /**
     * Eligible monthly net income I_t (after tax & non-debt mandatory deductions, before debt service).
     */
    BigDecimal eligibleNetIncome;

    /**
     * Bank-reviewed ordinary living expense allocated to applicant before applying floor.
     */
    BigDecimal reviewedLivingExpense;

    /**
     * Existing monthly debt service D_t due in month t from consolidated obligation register.
     */
    BigDecimal existingDebtService;

    /**
     * Bank-supplied proposed loan installment P_t (principal + interest + mandatory charges) due in month t.
     */
    BigDecimal proposedLoanPayment;

    /**
     * True if any material input for this month is still unknown/unresolved upstream.
     */
    @Builder.Default
    boolean hasUnknownMaterialInput = false;

    @Builder.Default
    List<String> unknownInputReasons = List.of();
}
