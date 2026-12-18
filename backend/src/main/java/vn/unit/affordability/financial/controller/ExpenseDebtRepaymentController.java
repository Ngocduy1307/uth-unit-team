package vn.unit.affordability.financial.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.financial.dto.DebtListResponse;
import vn.unit.affordability.financial.dto.DebtRecordRequest;
import vn.unit.affordability.financial.dto.DebtRecordResponse;
import vn.unit.affordability.financial.dto.ExpenseListResponse;
import vn.unit.affordability.financial.dto.ExpenseRequest;
import vn.unit.affordability.financial.dto.ExpenseResponse;
import vn.unit.affordability.financial.dto.ObligationsSummaryResponse;
import vn.unit.affordability.financial.dto.PayrollDeductionRequest;
import vn.unit.affordability.financial.dto.PayrollDeductionResponse;
import vn.unit.affordability.financial.dto.RepaymentScheduleRequest;
import vn.unit.affordability.financial.dto.RepaymentScheduleResponse;
import vn.unit.affordability.financial.service.ExpenseDebtRepaymentService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/dossiers/{dossierId}")
@RequiredArgsConstructor
@Tag(name = "Expense, Debt & Repayment Schedule", description = "Quản lý chi phí sinh hoạt, khoản nợ, khấu trừ lương và lịch trả nợ (KAN-197)")
public class ExpenseDebtRepaymentController {

    private static final Set<String> WRITE_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final ExpenseDebtRepaymentService service;

    @PostMapping("/expenses")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Tạo chi phí mới cho hồ sơ (hỗ trợ Idempotency-Key)")
    public ResponseEntity<ApiResponse<ExpenseResponse>> createExpense(
            @PathVariable String dossierId,
            @Valid @RequestBody ExpenseRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        ExpenseResponse created = service.createExpense(
                dossierId, request, idempotencyKey, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Expense saved successfully", created));
    }

    @GetMapping("/expenses")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy vấn danh sách và tổng chi phí quy đổi theo tháng")
    public ResponseEntity<ApiResponse<ExpenseListResponse>> getExpenses(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(service.getExpenses(dossierId, roles, bankId)));
    }

    @PutMapping("/expenses/{expenseId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Cập nhật chi phí hồ sơ")
    public ResponseEntity<ApiResponse<ExpenseResponse>> updateExpense(
            @PathVariable String dossierId,
            @PathVariable String expenseId,
            @Valid @RequestBody ExpenseRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Expense updated successfully",
                service.updateExpense(dossierId, expenseId, request, resolveActorId(actorId), roles, bankId)));
    }

    @DeleteMapping("/expenses/{expenseId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Xóa chi phí hồ sơ")
    public ResponseEntity<ApiResponse<Void>> deleteExpense(
            @PathVariable String dossierId,
            @PathVariable String expenseId,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        service.deleteExpense(dossierId, expenseId, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.ok(ApiResponse.success("Expense deleted successfully", null));
    }

    @PostMapping("/debts")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Tạo khoản nợ mới cho hồ sơ (hỗ trợ Idempotency-Key)")
    public ResponseEntity<ApiResponse<DebtRecordResponse>> createDebt(
            @PathVariable String dossierId,
            @Valid @RequestBody DebtRecordRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        DebtRecordResponse created = service.createDebt(
                dossierId, request, idempotencyKey, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Debt record saved successfully", created));
    }

    @GetMapping("/debts")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy vấn danh sách khoản nợ và tổng dư nợ / trả hàng tháng")
    public ResponseEntity<ApiResponse<DebtListResponse>> getDebts(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(service.getDebts(dossierId, roles, bankId)));
    }

    @PutMapping("/debts/{debtId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Cập nhật khoản nợ hồ sơ")
    public ResponseEntity<ApiResponse<DebtRecordResponse>> updateDebt(
            @PathVariable String dossierId,
            @PathVariable String debtId,
            @Valid @RequestBody DebtRecordRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Debt record updated successfully",
                service.updateDebt(dossierId, debtId, request, resolveActorId(actorId), roles, bankId)));
    }

    @DeleteMapping("/debts/{debtId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Xóa khoản nợ hồ sơ")
    public ResponseEntity<ApiResponse<Void>> deleteDebt(
            @PathVariable String dossierId,
            @PathVariable String debtId,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        service.deleteDebt(dossierId, debtId, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.ok(ApiResponse.success("Debt record deleted successfully", null));
    }

    @PostMapping("/debts/{debtId}/repayment-schedules")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Thêm kỳ lịch trả nợ cho khoản nợ")
    public ResponseEntity<ApiResponse<RepaymentScheduleResponse>> addRepaymentSchedule(
            @PathVariable String dossierId,
            @PathVariable String debtId,
            @Valid @RequestBody RepaymentScheduleRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        RepaymentScheduleResponse created = service.addRepaymentSchedule(
                dossierId, debtId, request, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Repayment schedule saved successfully", created));
    }

    @GetMapping("/debts/{debtId}/repayment-schedules")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy xuất lịch trả nợ theo kỳ của khoản nợ")
    public ResponseEntity<ApiResponse<List<RepaymentScheduleResponse>>> getRepaymentSchedules(
            @PathVariable String dossierId,
            @PathVariable String debtId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                service.getRepaymentSchedules(dossierId, debtId, roles, bankId)));
    }

    @PostMapping("/payroll-deductions")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Tạo khoản khấu trừ từ bảng lương (hỗ trợ Idempotency-Key)")
    public ResponseEntity<ApiResponse<PayrollDeductionResponse>> createPayrollDeduction(
            @PathVariable String dossierId,
            @Valid @RequestBody PayrollDeductionRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        PayrollDeductionResponse created = service.createPayrollDeduction(
                dossierId, request, idempotencyKey, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Payroll deduction saved successfully", created));
    }

    @GetMapping("/payroll-deductions")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy vấn danh sách khấu trừ bảng lương của hồ sơ")
    public ResponseEntity<ApiResponse<List<PayrollDeductionResponse>>> getPayrollDeductions(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                service.getPayrollDeductions(dossierId, roles, bankId)));
    }

    @DeleteMapping("/payroll-deductions/{deductionId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Xóa khoản khấu trừ bảng lương")
    public ResponseEntity<ApiResponse<Void>> deletePayrollDeduction(
            @PathVariable String dossierId,
            @PathVariable String deductionId,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, WRITE_ROLES);
        service.deletePayrollDeduction(dossierId, deductionId, resolveActorId(actorId), roles, bankId);
        return ResponseEntity.ok(ApiResponse.success("Payroll deduction deleted successfully", null));
    }

    @GetMapping("/obligations/summary")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Contract tổng hợp Expense, Debt, Payroll Deduction và Repayment Schedule (KAN-197)")
    public ResponseEntity<ApiResponse<ObligationsSummaryResponse>> getObligationsSummary(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String bankId) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                service.getObligationsSummary(dossierId, roles, bankId)));
    }

    private String resolveActorId(String headerActorId) {
        if (headerActorId != null && !headerActorId.isBlank()) {
            return headerActorId.trim();
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            Object principal = authentication.getPrincipal();
            if (principal instanceof CustomUserDetails userDetails && userDetails.getEmployeeId() != null) {
                return userDetails.getEmployeeId();
            }
            if (authentication.getName() != null && !"anonymousUser".equals(authentication.getName())) {
                return authentication.getName();
            }
        }
        return "maker01";
    }

    private String resolveActorRoles(String headerActorRoles) {
        if (headerActorRoles != null && !headerActorRoles.isBlank()) {
            return headerActorRoles.trim();
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            String joined = authentication.getAuthorities().stream()
                    .map(GrantedAuthority::getAuthority)
                    .map(auth -> auth.startsWith("ROLE_") ? auth.substring(5) : auth)
                    .collect(Collectors.joining(","));
            if (!joined.isBlank()) {
                return joined;
            }
        }
        return "";
    }

    private void requireAnyRole(String actorRoles, Set<String> allowedRoles) {
        if (actorRoles == null || actorRoles.isBlank()) {
            throw new ForbiddenOperationException("Missing actor roles");
        }
        Set<String> normalized = Arrays.stream(actorRoles.split(","))
                .map(String::trim)
                .map(role -> role.startsWith("ROLE_") ? role.substring(5) : role)
                .map(role -> role.toUpperCase(Locale.ROOT))
                .collect(Collectors.toSet());

        boolean allowed = normalized.stream().anyMatch(allowedRoles::contains);
        if (!allowed) {
            throw new ForbiddenOperationException("Actor role does not have permission for this operation");
        }
    }
}
