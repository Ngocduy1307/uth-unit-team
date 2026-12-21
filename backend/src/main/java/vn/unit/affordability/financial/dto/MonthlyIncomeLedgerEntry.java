package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.IncomeMonthStatus;
import vn.unit.affordability.financial.enums.IncomeRuleFlag;
import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;
import java.util.Set;

/**
 * One monthly row in the six-month income ledger (RFP INC 07, KAN-88 p. 2, KAN-89 p. 1).
 */
@Value
@Builder
public class MonthlyIncomeLedgerEntry {

    YearMonth month;

    /**
     * Total observed credits in this month before exclusions.
     */
    BigDecimal observedTotal;

    /**
     * Accepted recurring net salary A_h paid into verified applicant accounts.
     */
    BigDecimal acceptedSalary;

    /**
     * Verified payroll loan deductions B_h restored before debt service (AFF 04, KAN-89).
     */
    BigDecimal verifiedPayrollLoanDeduction;

    /**
     * Pre-debt eligible net income N_h = A_h + B_h (null when month is MISSING_UNKNOWN).
     */
    BigDecimal preDebtNetIncome;

    /**
     * Total excluded credits (internal transfers, borrowing, reversals, default-excluded bonus/variable pay).
     */
    BigDecimal excludedTotal;

    List<String> exclusionReasons;
    List<MatchedEarningGroup> matchedGroups;
    IncomeMonthStatus status;
    Set<IncomeRuleFlag> flags;
}
