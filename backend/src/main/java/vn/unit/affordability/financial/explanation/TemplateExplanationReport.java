package vn.unit.affordability.financial.explanation;

import lombok.Builder;
import lombok.Value;
import vn.unit.affordability.financial.engine.PolicyOutcome;
import vn.unit.affordability.financial.orchestration.SnapshotLifecycleState;

import java.time.OffsetDateTime;

/**
 * Deterministic template-based explanation package per RFP M AI 03 (p. 8) & Jira KAN-415 / KAN-416.
 * Every number is sourced strictly from a pinned VersionedCalculationSnapshot with zero generative inference.
 */
@Value
@Builder
public class TemplateExplanationReport {

    String templateVersion;
    String dossierId;
    int analysisVersion;
    String inputSnapshotId;
    String inputHash;
    String calculationRunId;
    String codeVersion;
    String policyVersion;
    SnapshotLifecycleState lifecycleState;
    PolicyOutcome policyOutcome;
    GateDecision gateDecision;
    OffsetDateTime generatedAt;

    String incomeBridgeSection;
    String excludedItemsSection;
    String liabilityAndEvidenceGapsSection;
    String scenarioNarrativeSection;
    String complianceNotice;
    String renderedNarrative;
}
