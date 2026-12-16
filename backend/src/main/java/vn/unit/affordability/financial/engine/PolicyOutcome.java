package vn.unit.affordability.financial.engine;

/**
 * Policy indicator outcomes strictly aligned with RFP AFF 07, Annex B (B 03), and KAN-89.
 * These are analytical policy indicators only, never a credit approval or rejection decision.
 */
public enum PolicyOutcome {
    POLICY_MET,
    POLICY_EXCEPTION,
    MANUAL_REVIEW,
    INSUFFICIENT_EVIDENCE,
    OUT_OF_SCOPE
}
