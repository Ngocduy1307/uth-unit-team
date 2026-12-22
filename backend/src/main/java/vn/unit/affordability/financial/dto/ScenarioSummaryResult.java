package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.enums.RuleHitCode;
import vn.unit.affordability.financial.enums.ScenarioType;
import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;
import java.util.Set;

/**
 * Worst-month summary and full monthly breakdown for one scenario (BASELINE, STRESS_1, STRESS_2).
 */
@Value
@Builder
public class ScenarioSummaryResult {

    ScenarioType scenarioType;
    List<MonthlyScenarioResult> monthlyResults;

    /**
     * Worst (minimum) exact residual across all forecast months.
     */
    BigDecimal minResidual;

    /**
     * Integer VND display value of minResidual.
     */
    BigDecimal displayMinResidualVnd;

    /**
     * All months tied for minResidual.
     */
    List<YearMonth> minResidualMonths;

    /**
     * Worst (maximum) exact ratio across all months with defined Q; null if all months are undefined.
     */
    ExactRatio maxRatio;

    /**
     * All months tied for maxRatio; empty if all months are undefined.
     */
    List<YearMonth> maxRatioMonths;

    /**
     * All months where I_adj <= 0 and Q is UNDEFINED.
     */
    List<YearMonth> undefinedRatioMonths;

    Set<RuleHitCode> ruleHits;
    PolicyOutcome scenarioOutcome;
}
