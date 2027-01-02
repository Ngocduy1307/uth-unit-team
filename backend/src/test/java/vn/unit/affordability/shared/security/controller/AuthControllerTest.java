package vn.unit.affordability.shared.security.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.security.dto.LoginRequest;
import vn.unit.affordability.shared.security.model.Role;
import vn.unit.affordability.shared.security.model.UserAccount;
import vn.unit.affordability.shared.security.service.CustomUserDetails;
import vn.unit.affordability.shared.security.service.JwtTokenProvider;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class AuthControllerTest {

    @Mock
    private AuthenticationManager authenticationManager;

    private JwtTokenProvider jwtTokenProvider;
    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        jwtTokenProvider = new JwtTokenProvider(
                "unit-affordability-assistant-super-secret-jwt-key-2026-minimum-32-bytes",
                86400000L
        );
        objectMapper = new ObjectMapper();
        AuthController controller = new AuthController(authenticationManager, jwtTokenProvider);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /api/auth/login returns JWT token, HttpOnly cookie and user info")
    void shouldLoginSuccessfully() throws Exception {
        CustomUserDetails userDetails = createUserDetails("maker01", "MAKER");
        Authentication auth = new UsernamePasswordAuthenticationToken(
                userDetails, null, userDetails.getAuthorities());

        when(authenticationManager.authenticate(any())).thenReturn(auth);

        LoginRequest request = LoginRequest.builder()
                .employeeId("maker01")
                .password("123456")
                .role("maker")
                .build();

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("ACCESS_TOKEN=")))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("HttpOnly")))
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.role").value("MAKER"))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.user.employeeId").value("maker01"));
    }

    @Test
    @DisplayName("POST /api/auth/login returns 403 when selected role mismatches user role")
    void shouldReturn403WhenRoleMismatches() throws Exception {
        CustomUserDetails userDetails = createUserDetails("maker01", "MAKER");
        Authentication auth = new UsernamePasswordAuthenticationToken(
                userDetails, null, userDetails.getAuthorities());

        when(authenticationManager.authenticate(any())).thenReturn(auth);

        LoginRequest request = LoginRequest.builder()
                .employeeId("maker01")
                .password("123456")
                .role("checker")
                .build();

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    @DisplayName("POST /api/auth/login returns 401 when credentials are invalid")
    void shouldReturn401WhenCredentialsInvalid() throws Exception {
        when(authenticationManager.authenticate(any()))
                .thenThrow(new BadCredentialsException("Bad credentials"));

        LoginRequest request = LoginRequest.builder()
                .employeeId("maker01")
                .password("wrongpass")
                .build();

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }

    @Test
    @DisplayName("POST /api/auth/login returns 403 ACCOUNT_LOCKED when user is disabled by admin")
    void shouldReturnAccountLockedMessageWhenDisabled() throws Exception {
        when(authenticationManager.authenticate(any()))
                .thenThrow(new DisabledException("User is disabled"));

        LoginRequest request = LoginRequest.builder()
                .employeeId("maker01")
                .password("123456")
                .build();

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("ACCOUNT_LOCKED"))
                .andExpect(jsonPath("$.message").value("Tài khoản đã bị khóa bởi admin"));
    }

    private CustomUserDetails createUserDetails(String employeeId, String roleName) {
        Role role = Role.builder().id("role-1").name(roleName).build();
        UserAccount user = UserAccount.builder()
                .id("user-1")
                .employeeId(employeeId)
                .passwordHash("hashed")
                .fullName("Test User")
                .email(employeeId + "@unit.vn")
                .role(role)
                .isActive(true)
                .build();
        return new CustomUserDetails(user);
    }
}
