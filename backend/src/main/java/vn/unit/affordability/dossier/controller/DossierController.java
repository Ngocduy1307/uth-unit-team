package vn.unit.affordability.dossier.controller;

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
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.dossier.dto.CheckerDecisionRequest;
import vn.unit.affordability.dossier.dto.CreateDossierRequest;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.DossierReviewDetailResponse;
import vn.unit.affordability.dossier.dto.ReopenDossierRequest;
import vn.unit.affordability.dossier.dto.ReviewHistoryItemResponse;
import vn.unit.affordability.dossier.dto.UpdateDossierStatusRequest;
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
@RequestMapping("/api/v1/dossiers")
@RequiredArgsConstructor
@Tag(name = "Dossier", description = "Quản lý hồ sơ thẩm định tín dụng")
public class DossierController {

    private static final Set<String> MAKER_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> CHECKER_ROLES = Set.of("CHECKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final DossierService dossierService;

    @PostMapping
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Tạo mới hồ sơ thẩm định")
    public ResponseEntity<ApiResponse<DossierResponse>> createDossier(
            @Valid @RequestBody CreateDossierRequest request) {
        DossierResponse response = dossierService.createDossier(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Dossier created successfully", response));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy hồ sơ theo ID")
    public ResponseEntity<ApiResponse<DossierResponse>> getDossierById(@PathVariable String id) {
        return ResponseEntity.ok(ApiResponse.success(dossierService.getDossierById(id)));
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Tìm kiếm hồ sơ theo applicantId, status và chế độ shadow")
    public ResponseEntity<ApiResponse<List<DossierResponse>>> getDossiers(
            @RequestParam(required = false) String applicantId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Boolean shadow) {
        List<DossierResponse> result;
        if (applicantId != null) {
            result = dossierService.getDossiersByApplicantId(applicantId, shadow);
        } else if (status != null && !status.isBlank()) {
            result = dossierService.getDossiersByStatus(status.trim(), shadow);
        } else {
            result = dossierService.getAllDossiers(shadow);
        }
        return ResponseEntity.ok(ApiResponse.success(result));
    }

    @GetMapping("/{id}/review-detail")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Xem chi tiết hồ sơ, thu nhập tổng hợp và giao dịch sao kê cho Checker/Maker")
    public ResponseEntity<ApiResponse<DossierReviewDetailResponse>> getReviewDetail(@PathVariable String id) {
        return ResponseEntity.ok(ApiResponse.success(dossierService.getReviewDetail(id)));
    }

    @GetMapping("/{id}/review-history")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Xem lịch sử gửi duyệt, phê duyệt và từ chối của hồ sơ")
    public ResponseEntity<ApiResponse<List<ReviewHistoryItemResponse>>> getReviewHistory(@PathVariable String id) {
        return ResponseEntity.ok(ApiResponse.success(dossierService.getReviewHistory(id)));
    }

    @PostMapping("/{id}/submit")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Maker gửi duyệt hồ sơ sang Checker")
    public ResponseEntity<ApiResponse<DossierResponse>> submitDossier(
            @PathVariable String id,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), MAKER_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Dossier submitted for approval",
                dossierService.submitDossier(id, resolveActorId(actorId, "maker01"), ifMatch)));
    }

    @PostMapping("/{id}/approve")
    @PreAuthorize("hasAnyRole('CHECKER', 'ADMIN')")
    @Operation(summary = "Checker phê duyệt hồ sơ")
    public ResponseEntity<ApiResponse<DossierResponse>> approveDossier(
            @PathVariable String id,
            @Valid @RequestBody(required = false) CheckerDecisionRequest request,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), CHECKER_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Dossier approved",
                dossierService.approveDossier(id, request, resolveActorId(actorId, "checker01"), ifMatch)));
    }

    @PostMapping("/{id}/reject")
    @PreAuthorize("hasAnyRole('CHECKER', 'ADMIN')")
    @Operation(summary = "Checker từ chối / trả lại hồ sơ kèm lý do")
    public ResponseEntity<ApiResponse<DossierResponse>> rejectDossier(
            @PathVariable String id,
            @Valid @RequestBody CheckerDecisionRequest request,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), CHECKER_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                "Dossier rejected",
                dossierService.rejectDossier(id, request, resolveActorId(actorId, "checker01"), ifMatch)));
    }

    @PostMapping("/{id}/reopen")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Mở lại hồ sơ (REOPENED) và đánh dấu calculation snapshot cũ là STALE (KAN-359)")
    public ResponseEntity<ApiResponse<DossierResponse>> reopenDossier(
            @PathVariable String id,
            @Valid @RequestBody ReopenDossierRequest request,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        String roles = resolveActorRoles(actorRoles);
        requireAnyRole(roles, READ_ROLES);
        String primaryRole = roles.contains("ADMIN") ? "ADMIN" : (roles.contains("CHECKER") ? "CHECKER" : "MAKER");
        return ResponseEntity.ok(ApiResponse.success(
                "Dossier reopened",
                dossierService.reopenDossier(id, request, resolveActorId(actorId, "maker01"), primaryRole, ifMatch)));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Cập nhật trạng thái hồ sơ (Maker/Checker)")
    public ResponseEntity<ApiResponse<DossierResponse>> updateStatus(
            @PathVariable String id,
            @Valid @RequestBody UpdateDossierStatusRequest request,
            @RequestHeader(value = "If-Match", required = false) String ifMatch) {
        return ResponseEntity.ok(ApiResponse.success(dossierService.updateStatus(id, request, ifMatch)));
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

        boolean allowed = normalized.stream().anyMatch(allowedRoles::contains);
        if (!allowed) {
            throw new ForbiddenOperationException("Actor role does not have permission for this operation");
        }
    }
}
