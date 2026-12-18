package vn.unit.affordability.workflow.controller;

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
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.workflow.dto.WorkflowEventsResponse;
import vn.unit.affordability.workflow.dto.WorkflowIncidentsResponse;
import vn.unit.affordability.workflow.dto.WorkflowInstancesResponse;
import vn.unit.affordability.workflow.service.AdminWorkflowService;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/admin/workflows")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin Workflows", description = "Giám sát quy trình Camunda / Database fallback (ADMIN)")
public class AdminWorkflowController {

    private final AdminWorkflowService adminWorkflowService;

    @GetMapping("/instances")
    @Operation(summary = "Danh sách workflow instances theo hồ sơ")
    public ResponseEntity<ApiResponse<WorkflowInstancesResponse>> getInstances(
            @RequestParam(required = false) String status,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.ok(ApiResponse.success(adminWorkflowService.getWorkflowInstances(status)));
    }

    @GetMapping("/incidents")
    @Operation(summary = "Danh sách sự cố quy trình")
    public ResponseEntity<ApiResponse<WorkflowIncidentsResponse>> getIncidents(
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.ok(ApiResponse.success(adminWorkflowService.getWorkflowIncidents()));
    }

    @GetMapping("/events")
    @Operation(summary = "Danh sách sự kiện quy trình từ audit logs")
    public ResponseEntity<ApiResponse<WorkflowEventsResponse>> getEvents(
            @RequestParam(required = false) String dossierId,
            @RequestParam(defaultValue = "50") int limit,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.ok(ApiResponse.success(adminWorkflowService.getWorkflowEvents(dossierId, limit)));
    }

    private void requireAdmin(String headerActorRoles) {
        Set<String> roles = resolveRoles(headerActorRoles);
        if (!roles.contains("ADMIN")) {
            throw new ForbiddenOperationException("Admin role is required for this operation");
        }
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
