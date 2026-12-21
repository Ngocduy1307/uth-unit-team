package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.service.AffordabilityCalculationEngine;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.enums.RuleHitCode;
import vn.unit.affordability.financial.enums.ScenarioType;
import lombok.Builder;
import lombok.Value;

import java.util.List;
import java.util.Map;

/**
 * Complete deterministic output of AffordabilityCalculationEngine (RFP ARC 05, DAT 04, KAN-89).
 */
@Value
@Builder
public class AffordabilityCalculationResult {

    String codeVersion;
    String policyVersion;
    String productVersion;
    PolicyOutcome policyOutcome;
    List<RuleHitCode> blockingRuleHits;
    List<String> blockingReasons;
    Map<ScenarioType, ScenarioSummaryResult> scenarios;

    public ScenarioSummaryResult getScenario(ScenarioType type) {
        return scenarios == null ? null : scenarios.get(type);
    }
}
