package vn.unit.affordability.financial.validator;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Bank-supplied proposed loan repayment schedule P for validation (RFP AFF 05, KAN-276).
 */
@Value
@Builder
public class RepaymentScheduleInput {

    String scheduleId;
    String productVersion;
    String currency;
    LocalDate disbursementDate;
    Integer proposedTermMonths;
    BigDecimal declaredTotalScheduleAmount;
    List<RepaymentInstallmentInput> installments;
}
