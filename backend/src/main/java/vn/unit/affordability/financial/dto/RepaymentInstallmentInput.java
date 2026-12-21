package vn.unit.affordability.financial.dto;

import lombok.Builder;
import lombok.Value;
import lombok.extern.jackson.Jacksonized;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Single installment row j from bank-supplied proposed repayment schedule (RFP AFF 05, KAN-89).
 */
@Value
@Jacksonized
@Builder
public class RepaymentInstallmentInput {

    int installmentNumber;
    LocalDate dueDate;
    BigDecimal principal;
    BigDecimal interest;
    BigDecimal mandatoryFee;

    /**
     * Optional insurance fee stored separately; must NOT be silently bundled into mandatory payment P_j.
     */
    BigDecimal optionalInsuranceFee;

    /**
     * Total declared for installment row j by the bank schedule: must equal principal + interest + mandatoryFee.
     */
    BigDecimal declaredRowTotal;

    /**
     * True if optional insurance was mistakenly included inside declaredRowTotal.
     */
    boolean optionalInsuranceIncludedInRowTotal;
}
