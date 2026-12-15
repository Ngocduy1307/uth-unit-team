package vn.unit.affordability.financial.controller;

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
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.financial.dto.IncomeCreditsResponse;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.UpdateIncomeSourceStatusRequest;
import vn.unit.affordability.financial.service.IncomeAggregationService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/dossiers/{dossierId}/income")
@RequiredArgsConstructor
@Tag(name = "Income Aggregation", description = "Tổng hợp thu nhập, đối chiếu chéo Bank Credits / Payroll, Lookback 6 tháng & DMN Gate")
public class IncomeController {

    private static final Set<String> WRITE_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final IncomeAggregationService incomeAggregationService;

    @GetMapping("/credits")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy xuất và phân tách nguồn thu Bank Credits / Payroll (KAN-239, KAN-240)")
    public ResponseEntity<ApiResponse<IncomeCreditsResponse>> getIncomeCredits(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                incomeAggregationService.getIncomeCredits(dossierId)));
    }

    @PostMapping("/match")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Đối chiếu chéo Bank Credits với thu nhập khai báo (KAN-241)")
    public ResponseEntity<ApiResponse<IncomeSummaryResponse>> matchIncome(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Income candidate matching completed",
                incomeAggregationService.matchAndEvaluateIncome(dossierId, resolveActorId(actorId))));
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Tổng hợp thu nhập 6 tháng và đánh giá cổng DMN (KAN-243)")
    public ResponseEntity<ApiResponse<IncomeSummaryResponse>> getIncomeSummary(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                incomeAggregationService.getIncomeSummary(dossierId)));
    }

    @PatchMapping("/sources/{sourceKey}/status")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Maker xác nhận (VERIFIED) hoặc loại trừ (EXCLUDED) nguồn thu (AFF 01, AFF 04)")
    public ResponseEntity<ApiResponse<IncomeSummaryResponse>> updateIncomeSourceStatus(
            @PathVariable String dossierId,
            @PathVariable String sourceKey,
            @Valid @RequestBody UpdateIncomeSourceStatusRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Income source status updated",
                incomeAggregationService.updateSourceStatus(
                        dossierId, sourceKey, request, resolveActorId(actorId))));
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
