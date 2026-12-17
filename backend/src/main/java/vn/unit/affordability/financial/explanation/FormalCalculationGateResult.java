package vn.unit.affordability.financial.explanation;

import lombok.Builder;
import lombok.Value;
import vn.unit.affordability.financial.engine.PolicyOutcome;

import java.util.List;

/**
 * Output of FormalCalculationGate explicitly separating formal reviewable analyses from
 * provisional/blocked analyses (RFP AFF 01, Annex B, KAN-417).
 */
@Value
@Builder
public class FormalCalculationGateResult {

    String dossierId;
    int analysisVersion;
    String inputSnapshotId;
    boolean formalReleaseAllowed;
    boolean provisionalOnly;
    GateDecision decision;
    PolicyOutcome policyOutcome;
    List<BlockedReasonItem> blockedReasons;
    List<String> advisoryWarnings;
}
