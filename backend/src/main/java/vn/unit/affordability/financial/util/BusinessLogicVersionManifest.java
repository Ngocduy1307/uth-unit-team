package vn.unit.affordability.financial.util;

import vn.unit.affordability.financial.service.AffordabilityCalculationEngine;
import vn.unit.affordability.financial.service.TemplateExplanationGenerator;
import java.util.Map;

/**
 * Locked immutable version manifest for all Financial Business Logic modules
 * (RFP ARC 06, DAT 04, Jira KAN-418).
 */
public final class BusinessLogicVersionManifest {

    public static final String BUSINESS_LOGIC_RELEASE_VERSION = "BL-RELEASE-1.0.0";
    public static final String CALC_ENGINE_VERSION = AffordabilityCalculationEngine.CODE_VERSION;
    public static final String INCOME_LEDGER_VERSION = "INCOME-LEDGER-V1";
    public static final String VALIDATOR_VERSION = "VALIDATOR-V1";
    public static final String ORCHESTRATOR_VERSION = "ORCHESTRATOR-V1";
    public static final String EXPLANATION_TEMPLATE_VERSION = TemplateExplanationGenerator.TEMPLATE_VERSION;

    private BusinessLogicVersionManifest() {
    }

    public static Map<String, String> asMap() {
        return Map.of(
                "releaseVersion", BUSINESS_LOGIC_RELEASE_VERSION,
                "calculationEngineVersion", CALC_ENGINE_VERSION,
                "incomeLedgerVersion", INCOME_LEDGER_VERSION,
                "validatorVersion", VALIDATOR_VERSION,
                "orchestratorVersion", ORCHESTRATOR_VERSION,
                "explanationTemplateVersion", EXPLANATION_TEMPLATE_VERSION
        );
    }
}
