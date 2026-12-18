package vn.unit.affordability.financial.validator;

/**
 * ERROR blocks formal affordability calculation (Hold / INSUFFICIENT_EVIDENCE).
 * WARNING is surfaced to Maker/Checker for review without blocking calculation.
 */
public enum ValidationSeverity {
    ERROR,
    WARNING
}
