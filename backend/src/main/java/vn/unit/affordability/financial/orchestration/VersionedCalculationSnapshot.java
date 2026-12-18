package vn.unit.affordability.financial.orchestration;

import lombok.Builder;
import lombok.Value;
import vn.unit.affordability.financial.engine.AffordabilityCalculationResult;
import vn.unit.affordability.financial.income.IncomeLedgerResult;
import vn.unit.affordability.financial.validator.ValidationReport;

import java.time.OffsetDateTime;

/**
 * Complete versioned calculation snapshot binding inputs, data hash, policy freeze,
 * validation report, income ledger, and deterministic affordability results (KAN-221, KAN-89 p. 3).
 */
@Value
@Builder(toBuilder = true)
public class VersionedCalculationSnapshot {

    String dossierId;
    int analysisVersion;
    String inputSnapshotId;
    String inputHash;
    String calculationRunId;
    String codeVersion;
    String policyVersion;
    SnapshotLifecycleState lifecycleState;

    FrozenPolicySnapshot frozenPolicy;
    IncomeLedgerResult incomeLedgerResult;
    ValidationReport validationReport;
    AffordabilityCalculationResult calculationResult;

    String actorId;
    OffsetDateTime createdAt;
    String changeReason;
    boolean replayedFromCache;
}
