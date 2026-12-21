package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.IncomeRuleFlag;
import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;
import java.util.Set;

/**
 * Deterministic 6-month income ledger result (RFP INC 06..08, KAN-88, KAN-89).
 */
@Value
@Builder
public class IncomeLedgerResult {

    List<YearMonth> sixMonthWindow;
    List<MonthlyIncomeLedgerEntry> monthlyEntries;

    /**
     * Boundary credits received in the analysis month on or before analysisDate,
     * stored separately outside the 6 complete historical months (INC 06, KAN-88 p. 2).
     */
    List<IncomeCreditInput> boundaryCredits;

    /**
     * Policy LOWEST_6 projected monthly income = min(N_1..N_6) when all 6 months are COMPLETE;
     * null when any month is MISSING_UNKNOWN or NEEDS_REVIEW (no averaging positive months).
     */
    BigDecimal projectedLowestSixIncome;

    boolean ledgerReady;
    Set<IncomeRuleFlag> flags;
    List<String> blockingReasons;
}
