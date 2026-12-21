package vn.unit.affordability.financial.dto;

import lombok.Builder;
import lombok.Value;
import lombok.extern.jackson.Jacksonized;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;

/**
 * Payroll slip record for reconciliation against bank salary credits (RFP INC 06, AFF 04, KAN-88 p. 2).
 */
@Value
@Jacksonized
@Builder
public class PayrollSlipInput {

    /**
     * Durable payroll slip key to prevent duplicate earning admission (INC 06).
     */
    String payrollKey;
    String employerName;
    YearMonth earningPeriod;
    LocalDate payDate;

    /**
     * Net salary paid into bank account (matches sum of split salary credits A_h).
     */
    BigDecimal netPayAmount;

    /**
     * Verified payroll loan deduction B_h (e.g., L01 deducted at source before net pay).
     * Restored when computing pre-debt eligible net income N_h = A_h + B_h (AFF 04, KAN-89).
     */
    @Builder.Default
    BigDecimal verifiedPayrollLoanDeduction = BigDecimal.ZERO;

    String currency;
    boolean verifiedByStaff;
}
