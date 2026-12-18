package vn.unit.affordability.shared.security.service;

import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.shared.security.dto.AdminUserResponse;
import vn.unit.affordability.shared.security.dto.CreateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateUserStatusRequest;
import vn.unit.affordability.shared.security.model.Role;
import vn.unit.affordability.shared.security.model.UserAccount;
import vn.unit.affordability.shared.security.repository.RoleRepository;
import vn.unit.affordability.shared.security.repository.UserAccountRepository;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class AdminUserService {

    private final UserAccountRepository userAccountRepository;
    private final RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;

    public List<AdminUserResponse> listUsers(String role, Boolean isActive) {
        String normalizedRole = role != null && !role.isBlank()
                ? role.trim().toUpperCase(Locale.ROOT)
                : null;
        return userAccountRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(user -> normalizedRole == null
                        || (user.getRole() != null && normalizedRole.equalsIgnoreCase(user.getRole().getName())))
                .filter(user -> isActive == null || isActive.equals(user.getIsActive()))
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public AdminUserResponse createUser(CreateAdminUserRequest request) {
        String employeeId = request.getEmployeeId().trim();
        if (userAccountRepository.existsByEmployeeId(employeeId)) {
            throw new ResourceConflictException("Employee ID already exists: " + employeeId);
        }

        String email = request.getEmail() != null && !request.getEmail().isBlank()
                ? request.getEmail().trim()
                : null;
        if (email != null && userAccountRepository.existsByEmail(email)) {
            throw new ResourceConflictException("Email already exists: " + email);
        }

        Role role = resolveRole(request.getRole());

        UserAccount account = UserAccount.builder()
                .id(UUID.randomUUID().toString())
                .employeeId(employeeId)
                .passwordHash(passwordEncoder.encode(request.getPassword()))
                .fullName(request.getFullName().trim())
                .email(email)
                .role(role)
                .isActive(request.getIsActive() != null ? request.getIsActive() : true)
                .build();

        return toResponse(userAccountRepository.save(account));
    }

    @Transactional
    public AdminUserResponse updateUser(String userId, UpdateAdminUserRequest request) {
        UserAccount account = userAccountRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + userId));

        if (request.getFullName() != null && !request.getFullName().isBlank()) {
            account.setFullName(request.getFullName().trim());
        }

        if (request.getEmail() != null) {
            String trimmedEmail = request.getEmail().trim();
            if (trimmedEmail.isEmpty()) {
                account.setEmail(null);
            } else {
                userAccountRepository.findByEmail(trimmedEmail)
                        .filter(existing -> !existing.getId().equals(userId))
                        .ifPresent(existing -> {
                            throw new ResourceConflictException("Email already exists: " + trimmedEmail);
                        });
                account.setEmail(trimmedEmail);
            }
        }

        if (request.getRole() != null && !request.getRole().isBlank()) {
            account.setRole(resolveRole(request.getRole()));
        }

        if (request.getPassword() != null && !request.getPassword().isBlank()) {
            if (request.getPassword().length() < 6) {
                throw new BusinessValidationException("password must be at least 6 characters");
            }
            account.setPasswordHash(passwordEncoder.encode(request.getPassword()));
        }

        return toResponse(userAccountRepository.save(account));
    }

    @Transactional
    public AdminUserResponse updateUserStatus(String userId, UpdateUserStatusRequest request) {
        UserAccount account = userAccountRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + userId));
        account.setIsActive(request.getIsActive());
        return toResponse(userAccountRepository.save(account));
    }

    private Role resolveRole(String roleName) {
        String normalized = roleName != null ? roleName.trim().toUpperCase(Locale.ROOT) : "";
        return roleRepository.findByName(normalized)
                .orElseThrow(() -> new BusinessValidationException("Invalid role: " + roleName));
    }

    private AdminUserResponse toResponse(UserAccount user) {
        return AdminUserResponse.builder()
                .id(user.getId())
                .employeeId(user.getEmployeeId())
                .fullName(user.getFullName())
                .email(user.getEmail())
                .role(user.getRole() != null ? user.getRole().getName() : null)
                .isActive(user.getIsActive())
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build();
    }
}
