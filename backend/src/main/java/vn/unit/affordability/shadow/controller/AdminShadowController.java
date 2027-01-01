package vn.unit.affordability.shadow.controller;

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
import vn.unit.affordability.shadow.dto.StaffTimeSummaryResponse;
import vn.unit.affordability.shadow.service.StaffTimeService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/admin/shadow")
@RequiredArgsConstructor
@Tag(name = "Admin Shadow", description = "Thống kê thời gian xử lý nhân viên và giám sát Shadow Pilot (KAN-435)")
public class AdminShadowController {

    private final StaffTimeService staffTimeService;

    @GetMapping("/staff-time")
    @PreAuthorize("hasRole('ADMIN')")
    @Operation(summary = "Thống kê staff_time theo stage và actorRole (tách biệt Shadow vs Production)")
    public ResponseEntity<ApiResponse<StaffTimeSummaryResponse>> getStaffTimeSummary(
            @RequestParam(defaultValue = "false") boolean shadow,
            @RequestParam(required = false) String bankId,
            @RequestHeader(value = "X-Bank-Id", required = false) String callerBankId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        Set<String> roles = resolveRoles(actorRoles);
        if (!roles.contains("ADMIN") && !roles.contains("SUPER_ADMIN")) {
            throw new ForbiddenOperationException("Admin role required to access shadow staff-time metrics");
        }
        boolean isSuperAdmin = roles.contains("SUPER_ADMIN") || callerBankId == null || callerBankId.isBlank();
        return ResponseEntity.ok(ApiResponse.success(
                staffTimeService.getStaffTimeSummary(shadow, bankId, callerBankId, isSuperAdmin)));
    }

    private Set<String> resolveRoles(String headerRoles) {
        if (headerRoles != null && !headerRoles.isBlank()) {
            return Arrays.stream(headerRoles.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .map(s -> s.toUpperCase(Locale.ROOT).replace("ROLE_", ""))
                    .collect(Collectors.toSet());
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            return authentication.getAuthorities().stream()
                    .map(GrantedAuthority::getAuthority)
                    .map(a -> a.toUpperCase(Locale.ROOT).replace("ROLE_", ""))
                    .collect(Collectors.toSet());
        }
        return Set.of();
    }
}
