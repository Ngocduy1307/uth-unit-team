package vn.unit.affordability.dossier.controller;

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
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.dossier.dto.CheckerDecisionPayload;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.ReopenDossierRequest;
import vn.unit.affordability.dossier.service.DossierService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/cases")
@RequiredArgsConstructor
@Tag(name = "Case Workflow", description = "Endpoint chuẩn hóa luồng Maker–Checker và Reopen (KAN-220)")
public class CaseWorkflowAliasController {

    private static final Set<String> MAKER_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> CHECKER_ROLES = Set.of("CHECKER", "ADMIN");
    private static final Set<String> ALL_WORKFLOW_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final DossierService dossierService;

    @GetMapping
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Danh sách hồ sơ tách biệt Shadow vs Production")
    public ResponseEntity<ApiResponse<List<DossierResponse>>> listCases(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Boolean shadow) {
        List<DossierResponse> result = (status != null && !status.isBlank())
                ? dossierService.getDossiersByStatus(status.trim(), shadow)
                : dossierService.getAllDossiers(shadow);
        return ResponseEntity.ok(ApiResponse.success(result));
    }

    @PostMapping("/{id}/submit-review")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Maker gửi duyệt và đóng băng snapshot phân tích (KAN-357)")
    public ResponseEntity<ApiResponse<DossierResponse>> submitReview(
            @PathVariable String id,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), MAKER_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Dossier submitted for approval",
                dossierService.submitDossier(id, resolveActorId(actorId, "maker01"), ifMatch)));
    }

    @PostMapping("/{id}/checker-decision")
    @PreAuthorize("hasAnyRole('CHECKER', 'ADMIN')")
    @Operation(summary = "Checker phê duyệt hoặc từ chối hồ sơ kèm kiểm tra maker_id != checker_id (KAN-358)")
    public ResponseEntity<ApiResponse<DossierResponse>> checkerDecision(
            @PathVariable String id,
            @Valid @RequestBody CheckerDecisionPayload request,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), CHECKER_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Checker decision recorded",
                dossierService.processCheckerDecision(
                        id, request, resolveActorId(actorId, "checker01"), ifMatch)));
    }

    @PostMapping("/{id}/reopen")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Mở lại hồ sơ REOPENED và đánh dấu calculation snapshot cũ STALE (KAN-359)")
    public ResponseEntity<ApiResponse<DossierResponse>> reopenCase(
            @PathVariable String id,
            @Valid @RequestBody ReopenDossierRequest request,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, ALL_WORKFLOW_ROLES);
        String primaryRole = roles.contains("ADMIN") ? "ADMIN" : (roles.contains("CHECKER") ? "CHECKER" : "MAKER");
        return ResponseEntity.ok(ApiResponse.success(
                "Dossier reopened",
                dossierService.reopenDossier(id, request, resolveActorId(actorId, "maker01"), primaryRole, ifMatch)));
    }

    private String resolveActorId(String headerActorId, String fallback) {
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
        return fallback;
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
        if (normalized.stream().noneMatch(allowedRoles::contains)) {
            throw new ForbiddenOperationException("Actor role does not have permission for this operation");
        }
    }
}
