package vn.unit.affordability.financial.validator;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;

/**
 * Payroll loan deduction record for AFF 04 no-double-counting validation (KAN-276).
 */
@Value
@Builder
public class PayrollDeductionInput {

    String deductionId;
    String linkedDebtId;
    YearMonth period;
    BigDecimal deductedAmount;
    boolean verifiedByPayslip;

    /**
     * Per AFF 04 & KAN-89: verified payroll loan deductions must be restored to net salary
     * (N_h = A_h + B_h) before income adjustments, then counted once in D.
     */
    boolean restoredToIncomeBeforeAdjustments;
    boolean countedInDebtRegister;
}
