package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.AffordabilityCalculationRequest;
import vn.unit.affordability.financial.dto.AffordabilityCalculationResult;
import vn.unit.affordability.financial.dto.ExactRatio;
import vn.unit.affordability.financial.dto.MonthlyAffordabilityInput;
import vn.unit.affordability.financial.dto.MonthlyScenarioResult;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.dto.PolicyParameters;
import vn.unit.affordability.financial.enums.RuleHitCode;
import vn.unit.affordability.financial.dto.ScenarioSummaryResult;
import vn.unit.affordability.financial.enums.ScenarioType;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic monthly affordability calculation engine implementing:
 * - RFP Section 4 (AFF 01..09), Section 6 (ARC 05), Annex B (B 03), Annex C (DAT 04), Annex E
 * - KAN-88 Business Rules & KAN-89 Formula Specification v1.0
 * - Jira KAN-210 (KAN-313..KAN-317)
 */
@Component
public class AffordabilityCalculationEngine {

    public static final String CODE_VERSION = "CALC-ENGINE-V1";
    public static final String CORE_CURRENCY = "VND";
    public static final int MIN_CORE_TERM_MONTHS = 6;
    public static final int MAX_CORE_TERM_MONTHS = 36;

    private static final MathContext INTERMEDIATE_MC = ExactRatio.INTERMEDIATE_MC;

    public AffordabilityCalculationResult calculate(AffordabilityCalculationRequest request) {
        if (request == null) {
            return blockedResult(null, PolicyOutcome.INSUFFICIENT_EVIDENCE,
                    List.of(RuleHitCode.MISSING_MATERIAL_INPUT),
                    List.of("Calculation request must not be null"));
        }

        PolicyParameters policy = request.getPolicy();
        List<RuleHitCode> blockingHits = new ArrayList<>();
        List<String> blockingReasons = new ArrayList<>();

        // 1. Validate policy configuration (KAN-89 p. 3)
        validatePolicy(policy, request.getAnalysisDate(), blockingHits, blockingReasons);
        if (!blockingHits.isEmpty()) {
            return blockedResult(policy, PolicyOutcome.INSUFFICIENT_EVIDENCE, blockingHits, blockingReasons);
        }

        // 2. Validate scope boundaries: currency VND and term 6..36 months (RFP p. 3, AFF 05, AFF 07)
        PolicyOutcome scopeOutcome = validateScope(request, blockingHits, blockingReasons);
        if (scopeOutcome != null) {
            return blockedResult(policy, scopeOutcome, blockingHits, blockingReasons);
        }

        // 3. Validate input completeness & non-negativity (AFF 01, AFF 02, ARC 05)
        validateMonthlyInputs(request.getMonthlyInputs(), blockingHits, blockingReasons);
        if (!blockingHits.isEmpty()) {
            return blockedResult(policy, PolicyOutcome.INSUFFICIENT_EVIDENCE, blockingHits, blockingReasons);
        }

        // 4. Evaluate all three scenarios on the same fixed bank-supplied schedule (AFF 06, AFF 08, AFF 09)
        Map<ScenarioType, ScenarioSummaryResult> scenarios = new LinkedHashMap<>();
        for (ScenarioType scenarioType : ScenarioType.values()) {
            scenarios.put(scenarioType, evaluateScenario(scenarioType, request.getMonthlyInputs(), policy));
        }

        // 5. Determine overall policy outcome across policy-required scenarios (AFF 07, KAN-89)
        PolicyOutcome overallOutcome = determineOverallOutcome(scenarios, policy.effectiveRequiredScenarios());

        return AffordabilityCalculationResult.builder()
                .codeVersion(CODE_VERSION)
                .policyVersion(policy.getPolicyVersion())
                .productVersion(policy.getProductVersion())
                .policyOutcome(overallOutcome)
                .blockingRuleHits(List.of())
                .blockingReasons(List.of())
                .scenarios(Collections.unmodifiableMap(scenarios))
                .build();
    }

    private void validatePolicy(
            PolicyParameters policy,
            LocalDate analysisDate,
            List<RuleHitCode> hits,
            List<String> reasons) {

        if (policy == null) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy parameters must not be null");
            return;
        }
        if (policy.getPolicyVersion() == null || policy.getPolicyVersion().isBlank()) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy version is required");
        }
        if (policy.getMinResidual() == null) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy minResidual is required");
        }
        if (policy.getMaxRatio() == null || policy.getMaxRatio().compareTo(BigDecimal.ZERO) < 0) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy maxRatio must be non-null and >= 0");
        }
        if (policy.getStressIncomeReductionRate() == null
                || policy.getStressIncomeReductionRate().compareTo(BigDecimal.ZERO) < 0
                || policy.getStressIncomeReductionRate().compareTo(BigDecimal.ONE) > 0) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy stressIncomeReductionRate (a) must be within [0, 1]");
        }
        if (policy.getStressExpenseIncreaseRate() == null
                || policy.getStressExpenseIncreaseRate().compareTo(BigDecimal.ZERO) < 0) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy stressExpenseIncreaseRate (b) must be >= 0");
        }
        if (policy.getFloorLivingExpense() == null
                || policy.getFloorLivingExpense().compareTo(BigDecimal.ZERO) < 0) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy floorLivingExpense must be non-null and >= 0");
        }
        if (policy.getVndRoundingMode() == null) {
            addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
            reasons.add("Policy vndRoundingMode is required");
        }
        if (analysisDate != null) {
            if (policy.getEffectiveFrom() != null && analysisDate.isBefore(policy.getEffectiveFrom())) {
                addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
                reasons.add("Policy is not yet effective on analysisDate " + analysisDate);
            }
            if (policy.getEffectiveTo() != null && analysisDate.isAfter(policy.getEffectiveTo())) {
                addHit(hits, RuleHitCode.INVALID_POLICY_CONFIG);
                reasons.add("Policy has expired before analysisDate " + analysisDate);
            }
        }
    }

    private PolicyOutcome validateScope(
            AffordabilityCalculationRequest request,
            List<RuleHitCode> hits,
            List<String> reasons) {

        boolean hasMissing = false;
        boolean hasOutOfScope = false;

        if (request.getCurrency() == null || request.getCurrency().isBlank()) {
            addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
            reasons.add("Currency is required");
            hasMissing = true;
        } else if (!CORE_CURRENCY.equalsIgnoreCase(request.getCurrency().trim())) {
            addHit(hits, RuleHitCode.OUT_OF_SCOPE_CURRENCY);
            reasons.add("Currency '" + request.getCurrency() + "' is outside core VND scope");
            hasOutOfScope = true;
        }

        if (request.getProposedTermMonths() == null) {
            addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
            reasons.add("Proposed loan term is required");
            hasMissing = true;
        } else if (request.getProposedTermMonths() < MIN_CORE_TERM_MONTHS
                || request.getProposedTermMonths() > MAX_CORE_TERM_MONTHS) {
            addHit(hits, RuleHitCode.OUT_OF_SCOPE_TERM);
            reasons.add("Proposed loan term " + request.getProposedTermMonths()
                    + " months is outside core 6..36 months scope");
            hasOutOfScope = true;
        }

        if (hasOutOfScope) {
            return PolicyOutcome.OUT_OF_SCOPE;
        }
        if (hasMissing) {
            return PolicyOutcome.INSUFFICIENT_EVIDENCE;
        }
        return null;
    }

    private void validateMonthlyInputs(
            List<MonthlyAffordabilityInput> monthlyInputs,
            List<RuleHitCode> hits,
            List<String> reasons) {

        if (monthlyInputs == null || monthlyInputs.isEmpty()) {
            addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
            reasons.add("Monthly input vector must not be empty");
            return;
        }

        Set<YearMonth> seenMonths = new HashSet<>();
        for (int idx = 0; idx < monthlyInputs.size(); idx++) {
            MonthlyAffordabilityInput input = monthlyInputs.get(idx);
            if (input == null) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                reasons.add("Monthly input at index " + idx + " is null");
                continue;
            }
            if (input.getMonth() == null) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                reasons.add("Month identifier is missing at index " + idx);
            } else if (!seenMonths.add(input.getMonth())) {
                addHit(hits, RuleHitCode.INVALID_INPUT_VALUE);
                reasons.add("Duplicate calendar month in input vector: " + input.getMonth());
            }

            String monthLabel = input.getMonth() != null ? input.getMonth().toString() : "index " + idx;
            if (input.isHasUnknownMaterialInput()) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                String detail = (input.getUnknownInputReasons() != null && !input.getUnknownInputReasons().isEmpty())
                        ? String.join("; ", input.getUnknownInputReasons())
                        : "Unknown material input flagged";
                reasons.add("Month " + monthLabel + ": " + detail);
            }
            if (input.getEligibleNetIncome() == null) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                reasons.add("Month " + monthLabel + ": eligibleNetIncome (I) is missing");
            }
            if (input.getReviewedLivingExpense() == null) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                reasons.add("Month " + monthLabel + ": reviewedLivingExpense (E) is missing");
            } else if (input.getReviewedLivingExpense().compareTo(BigDecimal.ZERO) < 0) {
                addHit(hits, RuleHitCode.INVALID_INPUT_VALUE);
                reasons.add("Month " + monthLabel + ": reviewedLivingExpense (E) must not be negative");
            }
            if (input.getExistingDebtService() == null) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                reasons.add("Month " + monthLabel + ": existingDebtService (D) is missing");
            } else if (input.getExistingDebtService().compareTo(BigDecimal.ZERO) < 0) {
                addHit(hits, RuleHitCode.INVALID_INPUT_VALUE);
                reasons.add("Month " + monthLabel + ": existingDebtService (D) must not be negative");
            }
            if (input.getProposedLoanPayment() == null) {
                addHit(hits, RuleHitCode.MISSING_MATERIAL_INPUT);
                reasons.add("Month " + monthLabel + ": proposedLoanPayment (P) is missing");
            } else if (input.getProposedLoanPayment().compareTo(BigDecimal.ZERO) < 0) {
                addHit(hits, RuleHitCode.INVALID_INPUT_VALUE);
                reasons.add("Month " + monthLabel + ": proposedLoanPayment (P) must not be negative");
            }
        }
    }

    private ScenarioSummaryResult evaluateScenario(
            ScenarioType scenarioType,
            List<MonthlyAffordabilityInput> inputs,
            PolicyParameters policy) {

        BigDecimal incomeFactor = BigDecimal.ONE.subtract(policy.getStressIncomeReductionRate(), INTERMEDIATE_MC);
        BigDecimal expenseFactor = BigDecimal.ONE.add(policy.getStressExpenseIncreaseRate(), INTERMEDIATE_MC);
        RoundingMode displayRounding = policy.getVndRoundingMode().toJavaRoundingMode();

        List<MonthlyScenarioResult> monthlyResults = new ArrayList<>(inputs.size());
        Set<RuleHitCode> scenarioHits = EnumSet.noneOf(RuleHitCode.class);

        BigDecimal minResidual = null;
        List<YearMonth> minResidualMonths = new ArrayList<>();

        ExactRatio maxRatio = null;
        List<YearMonth> maxRatioMonths = new ArrayList<>();
        List<YearMonth> undefinedRatioMonths = new ArrayList<>();

        for (MonthlyAffordabilityInput input : inputs) {
            BigDecimal baseExpense = input.getReviewedLivingExpense().max(policy.getFloorLivingExpense());
            BigDecimal adjustedIncome = switch (scenarioType) {
                case BASELINE -> input.getEligibleNetIncome();
                case STRESS_1, STRESS_2 -> input.getEligibleNetIncome().multiply(incomeFactor, INTERMEDIATE_MC);
            };
            BigDecimal effectiveExpense = switch (scenarioType) {
                case BASELINE, STRESS_1 -> baseExpense;
                case STRESS_2 -> baseExpense.multiply(expenseFactor, INTERMEDIATE_MC);
            };

            BigDecimal existingDebt = input.getExistingDebtService();
            BigDecimal proposedPayment = input.getProposedLoanPayment();
            BigDecimal totalDebt = existingDebt.add(proposedPayment, INTERMEDIATE_MC);

            BigDecimal exactResidual = adjustedIncome
                    .subtract(effectiveExpense, INTERMEDIATE_MC)
                    .subtract(totalDebt, INTERMEDIATE_MC);
            BigDecimal displayResidualVnd = exactResidual.setScale(0, displayRounding);

            List<RuleHitCode> monthHits = new ArrayList<>();
            if (exactResidual.compareTo(policy.getMinResidual()) < 0) {
                monthHits.add(RuleHitCode.BELOW_RESIDUAL_BUFFER);
            }

            ExactRatio exactRatio;
            boolean ratioUndefined;
            if (adjustedIncome.compareTo(BigDecimal.ZERO) > 0) {
                exactRatio = ExactRatio.of(totalDebt, adjustedIncome);
                ratioUndefined = false;
                if (exactRatio.isGreaterThan(policy.getMaxRatio())) {
                    monthHits.add(RuleHitCode.EXCEEDS_MAX_DTI);
                }
            } else {
                exactRatio = null;
                ratioUndefined = true;
                monthHits.add(RuleHitCode.UNDEFINED_RATIO_NON_POSITIVE_INCOME);
                undefinedRatioMonths.add(input.getMonth());
            }

            scenarioHits.addAll(monthHits);

            // Track worst-month R_min and all tied months
            if (minResidual == null) {
                minResidual = exactResidual;
                minResidualMonths.add(input.getMonth());
            } else {
                int cmp = exactResidual.compareTo(minResidual);
                if (cmp < 0) {
                    minResidual = exactResidual;
                    minResidualMonths.clear();
                    minResidualMonths.add(input.getMonth());
                } else if (cmp == 0) {
                    minResidualMonths.add(input.getMonth());
                }
            }

            // Track worst-month Q_max across defined ratios and all tied months
            if (!ratioUndefined) {
                if (maxRatio == null) {
                    maxRatio = exactRatio;
                    maxRatioMonths.add(input.getMonth());
                } else {
                    int cmp = exactRatio.compareTo(maxRatio);
                    if (cmp > 0) {
                        maxRatio = exactRatio;
                        maxRatioMonths.clear();
                        maxRatioMonths.add(input.getMonth());
                    } else if (cmp == 0) {
                        maxRatioMonths.add(input.getMonth());
                    }
                }
            }

            monthlyResults.add(MonthlyScenarioResult.builder()
                    .month(input.getMonth())
                    .adjustedIncome(adjustedIncome)
                    .effectiveExpense(effectiveExpense)
                    .existingDebtService(existingDebt)
                    .proposedLoanPayment(proposedPayment)
                    .totalDebtService(totalDebt)
                    .exactResidual(exactResidual)
                    .displayResidualVnd(displayResidualVnd)
                    .exactRatio(exactRatio)
                    .ratioUndefined(ratioUndefined)
                    .ruleHits(Collections.unmodifiableList(monthHits))
                    .build());
        }

        PolicyOutcome scenarioOutcome;
        if (!undefinedRatioMonths.isEmpty()) {
            scenarioOutcome = PolicyOutcome.MANUAL_REVIEW;
        } else if (scenarioHits.contains(RuleHitCode.BELOW_RESIDUAL_BUFFER)
                || scenarioHits.contains(RuleHitCode.EXCEEDS_MAX_DTI)) {
            scenarioOutcome = PolicyOutcome.POLICY_EXCEPTION;
        } else {
            scenarioOutcome = PolicyOutcome.POLICY_MET;
        }

        return ScenarioSummaryResult.builder()
                .scenarioType(scenarioType)
                .monthlyResults(Collections.unmodifiableList(monthlyResults))
                .minResidual(minResidual)
                .displayMinResidualVnd(minResidual.setScale(0, displayRounding))
                .minResidualMonths(Collections.unmodifiableList(minResidualMonths))
                .maxRatio(maxRatio)
                .maxRatioMonths(Collections.unmodifiableList(maxRatioMonths))
                .undefinedRatioMonths(Collections.unmodifiableList(undefinedRatioMonths))
                .ruleHits(Collections.unmodifiableSet(scenarioHits))
                .scenarioOutcome(scenarioOutcome)
                .build();
    }

    private PolicyOutcome determineOverallOutcome(
            Map<ScenarioType, ScenarioSummaryResult> scenarios,
            Set<ScenarioType> requiredScenarios) {

        boolean hasManualReview = false;
        boolean hasPolicyException = false;

        for (ScenarioType required : requiredScenarios) {
            ScenarioSummaryResult summary = scenarios.get(required);
            if (summary == null) {
                continue;
            }
            if (summary.getScenarioOutcome() == PolicyOutcome.MANUAL_REVIEW) {
                hasManualReview = true;
            } else if (summary.getScenarioOutcome() == PolicyOutcome.POLICY_EXCEPTION) {
                hasPolicyException = true;
            }
        }

        if (hasManualReview) {
            return PolicyOutcome.MANUAL_REVIEW;
        }
        if (hasPolicyException) {
            return PolicyOutcome.POLICY_EXCEPTION;
        }
        return PolicyOutcome.POLICY_MET;
    }

    private AffordabilityCalculationResult blockedResult(
            PolicyParameters policy,
            PolicyOutcome outcome,
            List<RuleHitCode> hits,
            List<String> reasons) {

        return AffordabilityCalculationResult.builder()
                .codeVersion(CODE_VERSION)
                .policyVersion(policy != null ? policy.getPolicyVersion() : null)
                .productVersion(policy != null ? policy.getProductVersion() : null)
                .policyOutcome(outcome)
                .blockingRuleHits(Collections.unmodifiableList(hits))
                .blockingReasons(Collections.unmodifiableList(reasons))
                .scenarios(Map.of())
                .build();
    }

    private void addHit(List<RuleHitCode> hits, RuleHitCode code) {
        if (!hits.contains(code)) {
            hits.add(code);
        }
    }
}
