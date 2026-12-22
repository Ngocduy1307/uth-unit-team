package vn.unit.affordability.financial.dto;

import lombok.Builder;
import lombok.Value;

import java.time.OffsetDateTime;

/**
 * Immutable snapshot of policy parameters frozen at Maker submit time (KAN-365, RFP DAT 04).
 */
@Value
@Builder
public class FrozenPolicySnapshot {

    String dossierId;
    int analysisVersion;
    String policyVersion;
    String productVersion;
    String policyHash;
    PolicyParameters frozenParameters;
    String submittedBy;
    OffsetDateTime frozenAt;
}
