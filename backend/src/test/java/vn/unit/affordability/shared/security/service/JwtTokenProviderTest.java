package vn.unit.affordability.shared.security.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.unit.affordability.shared.security.model.Role;
import vn.unit.affordability.shared.security.model.UserAccount;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JwtTokenProviderTest {

    private JwtTokenProvider jwtTokenProvider;

    @BeforeEach
    void setUp() {
        jwtTokenProvider = new JwtTokenProvider(
                "unit-affordability-assistant-super-secret-jwt-key-2026-minimum-32-bytes",
                86400000L
        );
    }

    @Test
    @DisplayName("Should generate and validate JWT token with employeeId subject")
    void shouldGenerateAndValidateToken() {
        Role role = Role.builder().id("role-1").name("MAKER").build();
        UserAccount user = UserAccount.builder()
                .id("user-1")
                .employeeId("maker01")
                .passwordHash("hashed")
                .fullName("Nguyen Van Maker")
                .email("maker01@unit.vn")
                .role(role)
                .isActive(true)
                .build();

        CustomUserDetails details = new CustomUserDetails(user);
        String token = jwtTokenProvider.generateToken(details);

        assertNotNull(token);
        assertTrue(jwtTokenProvider.validateToken(token));
        assertEquals("maker01", jwtTokenProvider.getEmployeeIdFromToken(token));
    }

    @Test
    @DisplayName("Should reject malformed or tampered JWT token")
    void shouldRejectInvalidToken() {
        assertFalse(jwtTokenProvider.validateToken("invalid.jwt.token"));
        assertFalse(jwtTokenProvider.validateToken(""));
    }
}
