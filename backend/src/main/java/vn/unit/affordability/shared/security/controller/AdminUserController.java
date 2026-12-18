package vn.unit.affordability.shared.security.controller;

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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.dto.AdminUserResponse;
import vn.unit.affordability.shared.security.dto.CreateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateUserStatusRequest;
import vn.unit.affordability.shared.security.service.AdminUserService;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/admin/users")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin Users", description = "Quản lý tài khoản nhân viên và phân quyền (ADMIN)")
public class AdminUserController {

    private final AdminUserService adminUserService;

    @GetMapping
    @Operation(summary = "Lấy danh sách nhân viên, hỗ trợ lọc theo role và isActive")
    public ResponseEntity<ApiResponse<List<AdminUserResponse>>> listUsers(
            @RequestParam(required = false) String role,
            @RequestParam(required = false) Boolean isActive,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.ok(ApiResponse.success(adminUserService.listUsers(role, isActive)));
    }

    @PostMapping
    @Operation(summary = "Tạo tài khoản nhân viên mới")
    public ResponseEntity<ApiResponse<AdminUserResponse>> createUser(
            @Valid @RequestBody CreateAdminUserRequest request,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("User created", adminUserService.createUser(request)));
    }

    @PutMapping("/{userId}")
    @Operation(summary = "Cập nhật thông tin và phân quyền tài khoản nhân viên")
    public ResponseEntity<ApiResponse<AdminUserResponse>> updateUser(
            @PathVariable String userId,
            @Valid @RequestBody UpdateAdminUserRequest request,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.ok(ApiResponse.success("User updated", adminUserService.updateUser(userId, request)));
    }

    @PatchMapping("/{userId}/status")
    @Operation(summary = "Khóa hoặc mở khóa tài khoản nhân viên")
    public ResponseEntity<ApiResponse<AdminUserResponse>> updateUserStatus(
            @PathVariable String userId,
            @Valid @RequestBody UpdateUserStatusRequest request,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAdmin(actorRoles);
        return ResponseEntity.ok(ApiResponse.success(
                "User status updated",
                adminUserService.updateUserStatus(userId, request)));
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
