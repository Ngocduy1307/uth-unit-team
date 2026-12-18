package vn.unit.affordability.shared.security.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.shared.security.dto.AdminUserResponse;
import vn.unit.affordability.shared.security.dto.CreateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateAdminUserRequest;
import vn.unit.affordability.shared.security.dto.UpdateUserStatusRequest;
import vn.unit.affordability.shared.security.service.AdminUserService;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class AdminUserControllerTest {

    @Mock
    private AdminUserService adminUserService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new AdminUserController(adminUserService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("Allows ADMIN to manage users and rejects non-ADMIN with 403")
    void shouldEnforceAdminRbacAndCrud() throws Exception {
        AdminUserResponse user = AdminUserResponse.builder()
                .id("u1")
                .employeeId("maker02")
                .fullName("Maker Two")
                .role("MAKER")
                .isActive(true)
                .build();

        when(adminUserService.listUsers("MAKER", true)).thenReturn(List.of(user));
        mockMvc.perform(get("/api/v1/admin/users")
                        .param("role", "MAKER")
                        .param("isActive", "true")
                        .header("X-Actor-Roles", "ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].employeeId").value("maker02"));

        mockMvc.perform(get("/api/v1/admin/users")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        CreateAdminUserRequest createReq = CreateAdminUserRequest.builder()
                .employeeId("maker02")
                .password("123456")
                .fullName("Maker Two")
                .role("MAKER")
                .build();
        when(adminUserService.createUser(any())).thenReturn(user);

        mockMvc.perform(post("/api/v1/admin/users")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.employeeId").value("maker02"));

        when(adminUserService.createUser(any()))
                .thenThrow(new ResourceConflictException("Employee ID already exists"));

        mockMvc.perform(post("/api/v1/admin/users")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createReq)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));

        when(adminUserService.updateUser(eq("u1"), any())).thenReturn(user);
        mockMvc.perform(put("/api/v1/admin/users/u1")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(UpdateAdminUserRequest.builder().role("CHECKER").build())))
                .andExpect(status().isOk());

        when(adminUserService.updateUserStatus(eq("u1"), any()))
                .thenReturn(AdminUserResponse.builder().id("u1").isActive(false).build());
        mockMvc.perform(patch("/api/v1/admin/users/u1/status")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(UpdateUserStatusRequest.builder().isActive(false).build())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.isActive").value(false));
    }
}
