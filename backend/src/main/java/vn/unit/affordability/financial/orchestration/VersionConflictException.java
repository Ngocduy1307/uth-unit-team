package vn.unit.affordability.financial.orchestration;

/**
 * Thrown when a calculation request reuses an existing analysisVersion with different inputHash content
 * (KAN-89 p. 3: "Nội dung khác cùng version gây VERSION_CONFLICT").
 */
public class VersionConflictException extends RuntimeException {

    public VersionConflictException(String message) {
        super(message);
    }
}
