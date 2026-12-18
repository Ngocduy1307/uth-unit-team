package vn.unit.affordability.financial.explanation;

/**
 * Deterministic workflow routing decision for formal calculation release (RFP AFF 01, AFF 07, B 03, KAN-417).
 */
public enum GateDecision {
    ALLOW_CHECKER_REVIEW,
    ROUTE_MANUAL_REVIEW,
    HOLD_INSUFFICIENT_EVIDENCE,
    ROUTE_OUT_OF_SCOPE
}
