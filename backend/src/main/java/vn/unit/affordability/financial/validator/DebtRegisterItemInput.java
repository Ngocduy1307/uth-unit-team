package vn.unit.affordability.financial.validator;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Consolidated obligation register entry for validation (RFP AFF 03, AFF 04, KAN-275).
 */
@Value
@Builder
public class DebtRegisterItemInput {

    String debtId;
    String institutionName;
    String accountOrContractRef;
    ObligationCategory obligationCategory;
    List<String> sourceRefs;
    BigDecimal monthlyPayment;
    BigDecimal outstandingBalance;
    LocalDate maturityDate;
    Integer dueDayOfMonth;
    String currency;

    @Builder.Default
    DeduplicationStatus deduplicationStatus = DeduplicationStatus.CONSOLIDATED;

    @Builder.Default
    PreDisbursementStatus preDisbursementStatus = PreDisbursementStatus.NOT_APPLICABLE;

    boolean preDisbursementObligation;
    boolean payrollDeducted;
    boolean cardSettlementForTrackedExpense;
    boolean unknownMaterialAmount;
    LocalDate evidenceDate;
}
