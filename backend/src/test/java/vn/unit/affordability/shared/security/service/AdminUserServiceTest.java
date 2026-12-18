package vn.unit.affordability.shared.security.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.shared.security.dto.AdminUserResponse;
import vn.unit.affordability.shared.security.dto.CreateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateUserStatusRequest;
import vn.unit.affordability.shared.security.model.Role;
import vn.unit.affordability.shared.security.model.UserAccount;
import vn.unit.affordability.shared.security.repository.RoleRepository;
import vn.unit.affordability.shared.security.repository.UserAccountRepository;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AdminUserServiceTest {

    @Mock
    private UserAccountRepository userAccountRepository;

    @Mock
    private RoleRepository roleRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    private AdminUserService adminUserService;

    @BeforeEach
    void setUp() {
        adminUserService = new AdminUserService(userAccountRepository, roleRepository, passwordEncoder);
    }

    @Test
    @DisplayName("Lists users filtered by role and isActive")
    void shouldListUsersWithFilters() {
        Role makerRole = Role.builder().id("role-maker").name("MAKER").build();
        Role checkerRole = Role.builder().id("role-checker").name("CHECKER").build();
        when(userAccountRepository.findAllByOrderByCreatedAtDesc()).thenReturn(List.of(
                UserAccount.builder().id("u1").employeeId("maker01").fullName("Maker 1").role(makerRole).isActive(true).build(),
                UserAccount.builder().id("u2").employeeId("checker01").fullName("Checker 1").role(checkerRole).isActive(false).build()
        ));

        List<AdminUserResponse> makers = adminUserService.listUsers("maker", true);
        assertEquals(1, makers.size());
        assertEquals("maker01", makers.get(0).getEmployeeId());
    }

    @Test
    @DisplayName("Creates user with encoded password and throws 409 on duplicate employeeId")
    void shouldCreateUserAndRejectDuplicate() {
        Role makerRole = Role.builder().id("role-maker").name("MAKER").build();
        when(userAccountRepository.existsByEmployeeId("maker02")).thenReturn(false);
        when(userAccountRepository.existsByEmail("maker02@unit.vn")).thenReturn(false);
        when(roleRepository.findByName("MAKER")).thenReturn(Optional.of(makerRole));
        when(passwordEncoder.encode("secret123")).thenReturn("$2a$encoded");
        when(userAccountRepository.save(any(UserAccount.class))).thenAnswer(inv -> inv.getArgument(0));

        AdminUserResponse created = adminUserService.createUser(CreateAdminUserRequest.builder()
                .employeeId("maker02")
                .password("secret123")
                .fullName("Maker Two")
                .email("maker02@unit.vn")
                .role("MAKER")
                .build());

        assertEquals("maker02", created.getEmployeeId());
        assertEquals("MAKER", created.getRole());

        when(userAccountRepository.existsByEmployeeId("maker02")).thenReturn(true);
        assertThrows(ResourceConflictException.class, () -> adminUserService.createUser(CreateAdminUserRequest.builder()
                .employeeId("maker02")
                .password("secret123")
                .fullName("Maker Two")
                .role("MAKER")
                .build()));
    }

    @Test
    @DisplayName("Updates user role and toggles active status")
    void shouldUpdateUserAndStatus() {
        Role makerRole = Role.builder().id("role-maker").name("MAKER").build();
        Role checkerRole = Role.builder().id("role-checker").name("CHECKER").build();
        UserAccount account = UserAccount.builder()
                .id("u1")
                .employeeId("maker01")
                .fullName("Maker One")
                .role(makerRole)
                .isActive(true)
                .build();

        when(userAccountRepository.findById("u1")).thenReturn(Optional.of(account));
        when(roleRepository.findByName("CHECKER")).thenReturn(Optional.of(checkerRole));
        when(userAccountRepository.save(any(UserAccount.class))).thenAnswer(inv -> inv.getArgument(0));

        AdminUserResponse updated = adminUserService.updateUser("u1", UpdateAdminUserRequest.builder()
                .fullName("Updated Name")
                .role("CHECKER")
                .build());
        assertEquals("Updated Name", updated.getFullName());
        assertEquals("CHECKER", updated.getRole());

        AdminUserResponse deactivated = adminUserService.updateUserStatus(
                "u1", UpdateUserStatusRequest.builder().isActive(false).build());
        assertFalse(deactivated.getIsActive());
    }
}
