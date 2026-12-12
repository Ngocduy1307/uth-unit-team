package vn.unit.affordability.statement.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;
import vn.unit.affordability.statement.dto.AdjustTransactionRequest;
import vn.unit.affordability.statement.dto.NormalizeStatementRequest;
import vn.unit.affordability.statement.dto.StatementAccountResponse;
import vn.unit.affordability.statement.dto.StatementNormalizationResponse;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;
import vn.unit.affordability.statement.dto.UpdateTransactionRequest;
import vn.unit.affordability.statement.dto.VerifyAccountRequest;
import vn.unit.affordability.statement.service.StatementService;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
@Tag(name = "Statement", description = "Quản lý sao kê tài khoản, chuẩn hóa và sổ cái giao dịch 6 tháng")
public class StatementController {

    private static final Set<String> WRITE_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final StatementService statementService;

    @GetMapping("/dossiers/{dossierId}/statement-accounts")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy danh sách tài khoản sao kê của hồ sơ")
    public ResponseEntity<ApiResponse<List<StatementAccountResponse>>> getAccounts(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                statementService.getAccountsByDossierId(dossierId)));
    }

    @PatchMapping("/statement-accounts/{accountId}/verify")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Maker xác minh tài khoản sao kê khớp CCCD (INC 02)")
    public ResponseEntity<ApiResponse<StatementAccountResponse>> verifyAccount(
            @PathVariable String accountId,
            @Valid @RequestBody VerifyAccountRequest request,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                statementService.verifyAccount(accountId, request)));
    }

    @PostMapping({"/dossiers/{dossierId}/statements/normalize", "/dossiers/{dossierId}/transactions/normalize"})
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Chuẩn hóa giao dịch sao kê 6 tháng, phân loại, phát hiện trùng lặp và bất thường (KAN-187)")
    public ResponseEntity<ApiResponse<StatementNormalizationResponse>> normalizeStatements(
            @PathVariable String dossierId,
            @RequestBody(required = false) NormalizeStatementRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        String resolvedRoles = resolveActorRoles(actorRoles);
        requireAnyRole(resolvedRoles, WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Statements normalized successfully",
                statementService.normalizeDossierStatements(
                        dossierId, request, resolveActorId(actorId), resolvedRoles)));
    }

    @GetMapping("/dossiers/{dossierId}/transactions")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy sổ cái giao dịch 6 tháng của hồ sơ")
    public ResponseEntity<ApiResponse<List<TransactionRecordResponse>>> getTransactions(
            @PathVariable String dossierId,
            @RequestParam(required = false) String classification,
            @RequestParam(required = false) String normalizedCategory,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        List<TransactionRecordResponse> result;
        if (normalizedCategory != null && !normalizedCategory.isBlank()) {
            result = statementService.getTransactionsByDossierAndNormalizedCategory(
                    dossierId, normalizedCategory.trim().toUpperCase(Locale.ROOT));
        } else if (classification != null && !classification.isBlank()) {
            result = statementService.getTransactionsByDossierAndClassification(dossierId, classification);
        } else {
            result = statementService.getTransactionsByDossierId(dossierId);
        }
        return ResponseEntity.ok(ApiResponse.success(result));
    }

    @PatchMapping("/transactions/{transactionId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Cập nhật phân loại, trạng thái chấp nhận hoặc điều chỉnh giao dịch (KAN-187)")
    public ResponseEntity<ApiResponse<TransactionRecordResponse>> updateTransaction(
            @PathVariable String transactionId,
            @Valid @RequestBody UpdateTransactionRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                statementService.updateTransaction(transactionId, request, resolveActorId(actorId))));
    }

    @PatchMapping("/transactions/{transactionId}/adjust")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Maker điều chỉnh / loại trừ giao dịch (INC 06)")
    public ResponseEntity<ApiResponse<TransactionRecordResponse>> adjustTransaction(
            @PathVariable String transactionId,
            @Valid @RequestBody AdjustTransactionRequest request,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                statementService.adjustTransaction(transactionId, request)));
    }

    private String resolveActorId(String headerActorId) {
        if (headerActorId != null && !headerActorId.isBlank()) {
            return headerActorId.trim();
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            Object principal = authentication.getPrincipal();
            if (principal instanceof CustomUserDetails userDetails) {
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
        if (authentication != null && authentication.isAuthenticated() && authentication.getAuthorities() != null) {
            String joined = authentication.getAuthorities().stream()
                    .map(GrantedAuthority::getAuthority)
                    .map(role -> role.startsWith("ROLE_") ? role.substring(5) : role)
                    .collect(Collectors.joining(","));
            if (!joined.isBlank() && !"ANONYMOUS".equalsIgnoreCase(joined)) {
                return joined;
            }
        }
        return "MAKER";
    }

    private void requireAnyRole(String actorRoles, Set<String> allowedRoles) {
        boolean authorized = Arrays.stream(actorRoles.split(","))
                .map(role -> role.trim().toUpperCase(Locale.ROOT))
                .map(role -> role.startsWith("ROLE_") ? role.substring(5) : role)
                .anyMatch(allowedRoles::contains);
        if (!authorized) {
            throw new ForbiddenOperationException("Role(s) not permitted for this operation: " + actorRoles);
        }
    }
}
