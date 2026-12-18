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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.financial.dto.BankCreditsResponse;
import vn.unit.affordability.financial.dto.CandidateMatchingResponse;
import vn.unit.affordability.financial.dto.CreatePayrollRequest;
import vn.unit.affordability.financial.dto.IncomeReconciliationResponse;
import vn.unit.affordability.financial.dto.PayrollRecordResponse;
import vn.unit.affordability.financial.service.PayrollAndBankCreditsService;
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
@Tag(name = "Payroll & Bank Credits", description = "Truy xuất Payroll và Bank Credits phục vụ đối chiếu thu nhập (KAN-240)")
public class PayrollBankCreditsController {

    private static final Set<String> WRITE_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final PayrollAndBankCreditsService payrollAndBankCreditsService;

    @GetMapping("/payroll")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy xuất danh sách bản ghi Payroll theo hồ sơ (KAN-240)")
    public ResponseEntity<ApiResponse<List<PayrollRecordResponse>>> getPayroll(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                payrollAndBankCreditsService.getPayrollRecords(dossierId)));
    }

    @PostMapping("/payroll")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Thêm bản ghi Payroll cho hồ sơ (KAN-240)")
    public ResponseEntity<ApiResponse<PayrollRecordResponse>> createPayroll(
            @PathVariable String dossierId,
            @Valid @RequestBody CreatePayrollRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(
                        "Payroll record created",
                        payrollAndBankCreditsService.createPayrollRecord(
                                dossierId, request, resolveActorId(actorId))));
    }

    @GetMapping("/bank-credits")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy xuất giao dịch Bank Credits hợp lệ đã chuẩn hóa (KAN-240)")
    public ResponseEntity<ApiResponse<BankCreditsResponse>> getBankCredits(
            @PathVariable String dossierId,
            @RequestParam(required = false) String month,
            @RequestParam(required = false) String category,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                payrollAndBankCreditsService.getBankCredits(dossierId, month, category)));
    }

    @GetMapping("/income-sources/reconciliation")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Tổng hợp đối chiếu Payroll và Bank Credits phục vụ Candidate Matching (KAN-240/241)")
    public ResponseEntity<ApiResponse<IncomeReconciliationResponse>> getReconciliation(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                payrollAndBankCreditsService.getReconciliation(dossierId)));
    }

    @GetMapping("/income-sources/matching")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Đối chiếu cặp Payroll và Bank Credits (Matched / Unmatched)")
    public ResponseEntity<ApiResponse<CandidateMatchingResponse>> getCandidateMatching(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                payrollAndBankCreditsService.getCandidateMatching(dossierId)));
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
