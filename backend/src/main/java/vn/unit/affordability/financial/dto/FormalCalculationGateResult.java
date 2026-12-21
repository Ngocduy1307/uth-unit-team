package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.service.FormalCalculationGate;
import vn.unit.affordability.financial.enums.GateDecision;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import lombok.Builder;
import lombok.Value;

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
