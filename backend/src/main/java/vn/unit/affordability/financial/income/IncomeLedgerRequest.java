package vn.unit.affordability.financial.income;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Input contract for 6-month Income Reconciliation and Ledger construction (RFP INC 03..08, KAN-188).
 */
@Value
@Builder
public class IncomeLedgerRequest {

    String dossierId;
    LocalDate analysisDate;
    List<IncomeCreditInput> credits;
    List<PayrollSlipInput> payrollSlips;

    /**
     * Minimum extraction confidence threshold below which unverified values stay unresolved (default 0.85).
     */
    @Builder.Default
    BigDecimal minConfidenceThreshold = new BigDecimal("0.85");

    /**
     * Maximum allowed absolute difference (in VND) when matching split salary credits to payroll net pay (default 0).
     */
    @Builder.Default
    BigDecimal matchToleranceVnd = BigDecimal.ZERO;
}
