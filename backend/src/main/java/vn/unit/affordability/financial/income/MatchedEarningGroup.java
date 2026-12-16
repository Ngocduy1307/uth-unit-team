package vn.unit.affordability.financial.income;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

/**
 * Represents one reconciled earning combining a payroll slip with one or more split salary bank credits
 * (RFP INC 06, DAT 02: no transaction can contribute the same earning twice).
 */
@Value
@Builder
public class MatchedEarningGroup {

    YearMonth earningPeriod;
    String payrollKey;
    List<String> transactionKeys;
    BigDecimal acceptedCreditTotal;
    BigDecimal payrollNetPay;
    BigDecimal verifiedPayrollLoanDeduction;
    boolean reconciled;
    String note;
}
