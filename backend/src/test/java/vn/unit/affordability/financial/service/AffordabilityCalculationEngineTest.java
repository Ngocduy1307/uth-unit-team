package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.AffordabilityCalculationRequest;
import vn.unit.affordability.financial.dto.AffordabilityCalculationResult;
import vn.unit.affordability.financial.dto.MonthlyAffordabilityInput;
import vn.unit.affordability.financial.dto.MonthlyScenarioResult;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.dto.PolicyParameters;
import vn.unit.affordability.financial.enums.RuleHitCode;
import vn.unit.affordability.financial.dto.ScenarioSummaryResult;
import vn.unit.affordability.financial.enums.ScenarioType;
import vn.unit.affordability.financial.enums.VndRoundingMode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.EnumSet;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class AffordabilityCalculationEngineTest {

    private AffordabilityCalculationEngine engine;

    @BeforeEach
    void setUp() {
        engine = new AffordabilityCalculationEngine();
    }

    private PolicyParameters defaultPolicy() {
        return PolicyParameters.builder()
                .policyVersion("POL-V1.0")
                .productVersion("UNSECURED-VND-V1")
                .effectiveFrom(LocalDate.of(2026, 1, 1))
                .effectiveTo(LocalDate.of(2026, 12, 31))
                .minResidual(new BigDecimal("1000000"))
                .maxRatio(new BigDecimal("0.40"))
                .stressIncomeReductionRate(new BigDecimal("0.20"))
                .stressExpenseIncreaseRate(new BigDecimal("0.10"))
                .floorLivingExpense(new BigDecimal("8000000"))
                .vndRoundingMode(VndRoundingMode.HALF_UP)
                .requiredScenarios(EnumSet.allOf(ScenarioType.class))
                .build();
    }

    private MonthlyAffordabilityInput monthInput(
            YearMonth ym, String income, String expense, String debt, String proposed) {
        return MonthlyAffordabilityInput.builder()
                .month(ym)
                .eligibleNetIncome(new BigDecimal(income))
                .reviewedLivingExpense(new BigDecimal(expense))
                .existingDebtService(new BigDecimal(debt))
                .proposedLoanPayment(new BigDecimal(proposed))
                .build();
    }

    @Test
    @DisplayName("RFP Annex E (p. 24) & KAN-89 Reference Case: I=25M, E=10M, D=3M, P=5M, a=20%, b=10%")
    void rfpAnnexEReferenceScenario_matchesExactExpectedValues() {
        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-RFP-001")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .currency("VND")
                .proposedTermMonths(12)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2026, 12), "25000000", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);

        assertThat(result.getCodeVersion()).isEqualTo(AffordabilityCalculationEngine.CODE_VERSION);
        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.POLICY_MET);

        // Baseline: I=25M, E=10M, D+P=8M => R=7M, Q=8/25=32%
        ScenarioSummaryResult baseline = result.getScenario(ScenarioType.BASELINE);
        assertThat(baseline.getMinResidual()).isEqualByComparingTo("7000000");
        assertThat(baseline.getDisplayMinResidualVnd()).isEqualByComparingTo("7000000");
        assertThat(baseline.getMaxRatio().toDecimal(4, RoundingMode.HALF_UP)).isEqualByComparingTo("0.3200");
        assertThat(baseline.getScenarioOutcome()).isEqualTo(PolicyOutcome.POLICY_MET);

        // Stress 1 (Income -20%): I=20M, E=10M, D+P=8M => R=2M, Q=8/20=40%
        ScenarioSummaryResult stress1 = result.getScenario(ScenarioType.STRESS_1);
        assertThat(stress1.getMinResidual()).isEqualByComparingTo("2000000");
        assertThat(stress1.getMaxRatio().toDecimal(4, RoundingMode.HALF_UP)).isEqualByComparingTo("0.4000");
        assertThat(stress1.getScenarioOutcome()).isEqualTo(PolicyOutcome.POLICY_MET);

        // Stress 2 (Income -20%, Expense +10%): I=20M, E=11M, D+P=8M => R=1M, Q=8/20=40%
        ScenarioSummaryResult stress2 = result.getScenario(ScenarioType.STRESS_2);
        assertThat(stress2.getMinResidual()).isEqualByComparingTo("1000000");
        assertThat(stress2.getMaxRatio().toDecimal(4, RoundingMode.HALF_UP)).isEqualByComparingTo("0.4000");
        assertThat(stress2.getScenarioOutcome()).isEqualTo(PolicyOutcome.POLICY_MET);
    }

    @Test
    @DisplayName("KAN-89 Boundary Trap #1: R = 6,999,999.6 rounds to 7,000,000 display but MUST trigger BELOW_RESIDUAL_BUFFER")
    void residualNearFloor_displayRoundingMustNotFlipThreshold() {
        PolicyParameters policy = PolicyParameters.builder()
                .policyVersion("POL-V1.0")
                .productVersion("UNSECURED-VND-V1")
                .minResidual(new BigDecimal("7000000"))
                .maxRatio(new BigDecimal("0.50"))
                .stressIncomeReductionRate(new BigDecimal("0.20"))
                .stressExpenseIncreaseRate(new BigDecimal("0.10"))
                .floorLivingExpense(new BigDecimal("8000000"))
                .vndRoundingMode(VndRoundingMode.HALF_UP)
                .requiredScenarios(EnumSet.of(ScenarioType.BASELINE))
                .build();

        // I = 24,999,999.6, E = 10,000,000, D = 3,000,000, P = 5,000,000 => R = 6,999,999.6
        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-TRAP-1")
                .currency("VND")
                .proposedTermMonths(12)
                .policy(policy)
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2026, 12), "24999999.6", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);
        ScenarioSummaryResult baseline = result.getScenario(ScenarioType.BASELINE);
        MonthlyScenarioResult m = baseline.getMonthlyResults().get(0);

        assertThat(m.getExactResidual()).isEqualByComparingTo("6999999.6");
        assertThat(m.getDisplayResidualVnd()).isEqualByComparingTo("7000000");
        assertThat(m.getRuleHits()).contains(RuleHitCode.BELOW_RESIDUAL_BUFFER);
        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.POLICY_EXCEPTION);
    }

    @Test
    @DisplayName("KAN-89 Boundary Trap #2: Q = 8M/24M = 1/3 exceeds maxRatio 0.333333 because 8,000,000 > 7,999,992")
    void nonTerminatingRatio_exactCrossMultiplicationCatchesBreach() {
        PolicyParameters policy = PolicyParameters.builder()
                .policyVersion("POL-V1.0")
                .productVersion("UNSECURED-VND-V1")
                .minResidual(BigDecimal.ZERO)
                .maxRatio(new BigDecimal("0.333333"))
                .stressIncomeReductionRate(new BigDecimal("0.20"))
                .stressExpenseIncreaseRate(new BigDecimal("0.10"))
                .floorLivingExpense(new BigDecimal("5000000"))
                .vndRoundingMode(VndRoundingMode.HALF_UP)
                .requiredScenarios(EnumSet.of(ScenarioType.BASELINE))
                .build();

        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-TRAP-2")
                .currency("VND")
                .proposedTermMonths(12)
                .policy(policy)
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2026, 12), "24000000", "8000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);
        MonthlyScenarioResult m = result.getScenario(ScenarioType.BASELINE).getMonthlyResults().get(0);

        assertThat(m.getExactRatio().getNumerator()).isEqualByComparingTo("8000000");
        assertThat(m.getExactRatio().getDenominator()).isEqualByComparingTo("24000000");
        assertThat(m.getRuleHits()).contains(RuleHitCode.EXCEEDS_MAX_DTI);
        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.POLICY_EXCEPTION);
    }

    @Test
    @DisplayName("KAN-89 Display Rounding: 10,000,000.5 => 10,000,001 (HALF_UP) vs 10,000,000 (HALF_EVEN)")
    void vndDisplayRounding_supportsHalfUpAndHalfEven() {
        MonthlyAffordabilityInput input =
                monthInput(YearMonth.of(2026, 12), "20000000.5", "8000000", "1000000", "1000000");

        PolicyParameters halfUpPolicy = PolicyParameters.builder()
                .policyVersion("POL-V1")
                .productVersion("PROD-V1")
                .minResidual(BigDecimal.ZERO)
                .maxRatio(new BigDecimal("0.50"))
                .stressIncomeReductionRate(new BigDecimal("0.20"))
                .stressExpenseIncreaseRate(new BigDecimal("0.10"))
                .floorLivingExpense(new BigDecimal("5000000"))
                .vndRoundingMode(VndRoundingMode.HALF_UP)
                .build();

        PolicyParameters halfEvenPolicy = PolicyParameters.builder()
                .policyVersion("POL-V1")
                .productVersion("PROD-V1")
                .minResidual(BigDecimal.ZERO)
                .maxRatio(new BigDecimal("0.50"))
                .stressIncomeReductionRate(new BigDecimal("0.20"))
                .stressExpenseIncreaseRate(new BigDecimal("0.10"))
                .floorLivingExpense(new BigDecimal("5000000"))
                .vndRoundingMode(VndRoundingMode.HALF_EVEN)
                .build();

        AffordabilityCalculationResult upResult = engine.calculate(AffordabilityCalculationRequest.builder()
                .dossierId("DOS-RND-1").currency("VND").proposedTermMonths(6)
                .policy(halfUpPolicy).monthlyInputs(List.of(input)).build());
        AffordabilityCalculationResult evenResult = engine.calculate(AffordabilityCalculationRequest.builder()
                .dossierId("DOS-RND-2").currency("VND").proposedTermMonths(6)
                .policy(halfEvenPolicy).monthlyInputs(List.of(input)).build());

        assertThat(upResult.getScenario(ScenarioType.BASELINE).getDisplayMinResidualVnd())
                .isEqualByComparingTo("10000001");
        assertThat(evenResult.getScenario(ScenarioType.BASELINE).getDisplayMinResidualVnd())
                .isEqualByComparingTo("10000000");
    }

    @Test
    @DisplayName("AFF 02 Living Expense Floor: reviewed 7M < floor 8M => E = 8M")
    void livingExpenseBelowFloor_appliesApprovedFloor() {
        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-FLOOR")
                .currency("VND")
                .proposedTermMonths(6)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2026, 12), "25000000", "7000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);
        MonthlyScenarioResult baselineMonth = result.getScenario(ScenarioType.BASELINE).getMonthlyResults().get(0);

        assertThat(baselineMonth.getEffectiveExpense()).isEqualByComparingTo("8000000");
        assertThat(baselineMonth.getExactResidual()).isEqualByComparingTo("9000000");
    }

    @Test
    @DisplayName("AFF 06 Worst-Month & Ties: identifies min R_t and max Q_t across all months including tied months")
    void multiMonthSchedule_reportsWorstMonthsAndAllTies() {
        YearMonth m1 = YearMonth.of(2026, 12); // Disbursement month (P = 0, existing debt D = 3M)
        YearMonth m2 = YearMonth.of(2027, 1);  // Spike month #1 (P = 9M)
        YearMonth m3 = YearMonth.of(2027, 2);  // Normal month (P = 5M)
        YearMonth m4 = YearMonth.of(2027, 3);  // Tied spike month #2 (P = 9M)

        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-TIES")
                .currency("VND")
                .proposedTermMonths(6)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(m1, "25000000", "10000000", "3000000", "0"),
                        monthInput(m2, "25000000", "10000000", "3000000", "9000000"),
                        monthInput(m3, "25000000", "10000000", "3000000", "5000000"),
                        monthInput(m4, "25000000", "10000000", "3000000", "9000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);
        ScenarioSummaryResult baseline = result.getScenario(ScenarioType.BASELINE);

        // Worst months are m2 & m4: R = 25 - 10 - 12 = 3M, Q = 12/25 = 48% > 40%
        assertThat(baseline.getMinResidual()).isEqualByComparingTo("3000000");
        assertThat(baseline.getMinResidualMonths()).containsExactly(m2, m4);
        assertThat(baseline.getMaxRatio().toDecimal(4, RoundingMode.HALF_UP)).isEqualByComparingTo("0.4800");
        assertThat(baseline.getMaxRatioMonths()).containsExactly(m2, m4);
        assertThat(baseline.getScenarioOutcome()).isEqualTo(PolicyOutcome.POLICY_EXCEPTION);
    }

    @Test
    @DisplayName("AFF 06 & KAN-316: I <= 0 keeps negative R, marks Q as UNDEFINED, preserves Qmax of valid months, routes MANUAL_REVIEW")
    void nonPositiveIncomeMonths_marksRatioUndefinedAndRoutesManualReview() {
        YearMonth m1 = YearMonth.of(2026, 12);
        YearMonth m2 = YearMonth.of(2027, 1);
        YearMonth m3 = YearMonth.of(2027, 2);

        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-ZERO-NEG")
                .currency("VND")
                .proposedTermMonths(6)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(m1, "25000000", "10000000", "3000000", "5000000"),
                        monthInput(m2, "0", "10000000", "3000000", "5000000"),
                        monthInput(m3, "-2000000", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);
        ScenarioSummaryResult baseline = result.getScenario(ScenarioType.BASELINE);

        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.MANUAL_REVIEW);
        assertThat(baseline.getScenarioOutcome()).isEqualTo(PolicyOutcome.MANUAL_REVIEW);
        assertThat(baseline.getUndefinedRatioMonths()).containsExactly(m2, m3);

        // m3 has R = -2M - 10M - 8M = -20M
        assertThat(baseline.getMinResidual()).isEqualByComparingTo("-20000000");
        assertThat(baseline.getMinResidualMonths()).containsExactly(m3);

        // Qmax is preserved from valid month m1 (8/25 = 32%)
        assertThat(baseline.getMaxRatio().toDecimal(4, RoundingMode.HALF_UP)).isEqualByComparingTo("0.3200");
        assertThat(baseline.getMaxRatioMonths()).containsExactly(m1);
        assertThat(baseline.getMonthlyResults().get(1).isRatioUndefined()).isTrue();
        assertThat(baseline.getMonthlyResults().get(1).getExactRatio()).isNull();
    }

    @Test
    @DisplayName("KAN-89: When ALL months have I <= 0, maxRatio is null and maxRatioMonths is empty")
    void allMonthsNonPositiveIncome_maxRatioIsNullAndListEmpty() {
        YearMonth m1 = YearMonth.of(2026, 12);
        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-ALL-ZERO")
                .currency("VND")
                .proposedTermMonths(6)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(m1, "0", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);
        ScenarioSummaryResult baseline = result.getScenario(ScenarioType.BASELINE);

        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.MANUAL_REVIEW);
        assertThat(baseline.getMaxRatio()).isNull();
        assertThat(baseline.getMaxRatioMonths()).isEmpty();
        assertThat(baseline.getUndefinedRatioMonths()).containsExactly(m1);
    }

    @Test
    @DisplayName("AFF 01 & AFF 02: Missing living expense must NOT silently become floor — blocks with INSUFFICIENT_EVIDENCE")
    void missingLivingExpense_blocksWithInsufficientEvidence() {
        MonthlyAffordabilityInput missingExpense = MonthlyAffordabilityInput.builder()
                .month(YearMonth.of(2026, 12))
                .eligibleNetIncome(new BigDecimal("25000000"))
                .reviewedLivingExpense(null)
                .existingDebtService(new BigDecimal("3000000"))
                .proposedLoanPayment(new BigDecimal("5000000"))
                .build();

        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-MISSING")
                .currency("VND")
                .proposedTermMonths(12)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(missingExpense))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);

        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.INSUFFICIENT_EVIDENCE);
        assertThat(result.getBlockingRuleHits()).contains(RuleHitCode.MISSING_MATERIAL_INPUT);
        assertThat(result.getScenarios()).isEmpty();
    }

    @Test
    @DisplayName("RFP Scope Boundaries: Term > 36 or non-VND currency returns OUT_OF_SCOPE")
    void outOfScopeTermAndCurrency_returnsOutOfScope() {
        AffordabilityCalculationRequest term48 = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-OOS-TERM")
                .currency("VND")
                .proposedTermMonths(48)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2026, 12), "25000000", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult termResult = engine.calculate(term48);
        assertThat(termResult.getPolicyOutcome()).isEqualTo(PolicyOutcome.OUT_OF_SCOPE);
        assertThat(termResult.getBlockingRuleHits()).contains(RuleHitCode.OUT_OF_SCOPE_TERM);

        AffordabilityCalculationRequest usdRequest = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-OOS-CCY")
                .currency("USD")
                .proposedTermMonths(12)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2026, 12), "25000000", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult ccyResult = engine.calculate(usdRequest);
        assertThat(ccyResult.getPolicyOutcome()).isEqualTo(PolicyOutcome.OUT_OF_SCOPE);
        assertThat(ccyResult.getBlockingRuleHits()).contains(RuleHitCode.OUT_OF_SCOPE_CURRENCY);
    }

    @Test
    @DisplayName("KAN-89 Policy Validity: Expired policy on analysisDate blocks with INVALID_POLICY_CONFIG")
    void expiredPolicy_blocksWithInvalidPolicyConfig() {
        AffordabilityCalculationRequest request = AffordabilityCalculationRequest.builder()
                .dossierId("DOS-EXPIRED-POL")
                .analysisDate(LocalDate.of(2027, 1, 5))
                .currency("VND")
                .proposedTermMonths(12)
                .policy(defaultPolicy())
                .monthlyInputs(List.of(
                        monthInput(YearMonth.of(2027, 2), "25000000", "10000000", "3000000", "5000000")
                ))
                .build();

        AffordabilityCalculationResult result = engine.calculate(request);

        assertThat(result.getPolicyOutcome()).isEqualTo(PolicyOutcome.INSUFFICIENT_EVIDENCE);
        assertThat(result.getBlockingRuleHits()).contains(RuleHitCode.INVALID_POLICY_CONFIG);
    }
}
