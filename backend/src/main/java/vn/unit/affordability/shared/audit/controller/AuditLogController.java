package vn.unit.affordability.shared.audit.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.shared.audit.dto.PagedAuditLogResponse;
import vn.unit.affordability.shared.audit.service.AuditLogService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/audit-logs")
@RequiredArgsConstructor
@Tag(name = "Audit Logs", description = "API truy vấn nhật ký kiểm toán và báo cáo")
public class AuditLogController {

    private static final Set<String> ALLOWED_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");
    private static final Set<String> PRIVILEGED_ROLES = Set.of("CHECKER", "ADMIN");

    private final AuditLogService auditLogService;

    @GetMapping
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy vấn danh sách audit logs có lọc và phân trang")
    public ResponseEntity<ApiResponse<PagedAuditLogResponse>> getAuditLogs(
            @RequestParam(required = false) String dossierId,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String actorId,
            @RequestParam(required = false) String fromDate,
            @RequestParam(required = false) String toDate,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestHeader(value = "X-Actor-Id", required = false) String headerActorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String headerActorRoles) {
        Set<String> roles = resolveRoles(headerActorRoles);
        if (roles.stream().noneMatch(ALLOWED_ROLES::contains)) {
            throw new ForbiddenOperationException("Actor role does not have permission for this operation");
        }
        boolean isPrivileged = roles.stream().anyMatch(PRIVILEGED_ROLES::contains);
        String currentActorId = resolveActorId(headerActorId);
        return ResponseEntity.ok(ApiResponse.success(
                auditLogService.getAuditLogs(
                        dossierId,
                        action,
                        actorId,
                        fromDate,
                        toDate,
                        page,
                        size,
                        currentActorId,
                        isPrivileged
                )
        ));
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
        return null;
    }

    private Set<String> resolveRoles(String headerActorRoles) {
        if (headerActorRoles != null && !headerActorRoles.isBlank()) {
            return Arrays.stream(headerActorRoles.split(","))
                    .map(String::trim)
                    .map(role -> role.startsWith("ROLE_") ? role.substring(5) : role)
                    .map(role -> role.toUpperCase(Locale.ROOT))
                    .filter(s -> !s.isBlank())
                    .collect(Collectors.toSet());
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            return authentication.getAuthorities().stream()
                    .map(GrantedAuthority::getAuthority)
                    .map(auth -> auth.startsWith("ROLE_") ? auth.substring(5) : auth)
                    .map(role -> role.toUpperCase(Locale.ROOT))
                    .collect(Collectors.toSet());
        }
        return Set.of();
    }
}
