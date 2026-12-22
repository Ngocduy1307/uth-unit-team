package vn.unit.affordability.financial.exception;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import vn.unit.affordability.financial.controller.AffordabilityOrchestrationController;
import vn.unit.affordability.financial.controller.ExplanationController;
import vn.unit.affordability.shared.dto.ApiResponse;

/**
 * Scoped exception handler for financial orchestration and explanation APIs (KAN-418).
 * Explicitly scoped to V2 business logic controllers so it never interferes with shared or peer controllers.
 */
@RestControllerAdvice(assignableTypes = {
        AffordabilityOrchestrationController.class,
        ExplanationController.class
})
@Order(Ordered.HIGHEST_PRECEDENCE)
public class FinancialBusinessExceptionHandler {

    @ExceptionHandler(VersionConflictException.class)
    public ResponseEntity<ApiResponse<Void>> handleVersionConflict(VersionConflictException ex) {
        return ResponseEntity
                .status(HttpStatus.CONFLICT)
                .body(ApiResponse.error("VERSION_CONFLICT", ex.getMessage()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiResponse<Void>> handleIllegalArgument(IllegalArgumentException ex) {
        return ResponseEntity
                .status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.error("INVALID_FINANCIAL_INPUT", ex.getMessage()));
    }
}
