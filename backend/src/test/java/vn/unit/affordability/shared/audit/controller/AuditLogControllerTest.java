package vn.unit.affordability.shared.audit.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.shared.audit.dto.AuditLogResponse;
import vn.unit.affordability.shared.audit.dto.PagedAuditLogResponse;
import vn.unit.affordability.shared.audit.service.AuditLogService;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;

import java.time.OffsetDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class AuditLogControllerTest {

    @Mock
    private AuditLogService auditLogService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new AuditLogController(auditLogService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/audit-logs returns paged logs for CHECKER/ADMIN and scopes MAKER")
    void shouldReturnAuditLogsWithRoleScoping() throws Exception {
        PagedAuditLogResponse response = PagedAuditLogResponse.builder()
                .content(List.of(AuditLogResponse.builder()
                        .id("log-1")
                        .dossierId("dos-1")
                        .action("SUBMIT")
                        .actorId("maker01")
                        .actorRole("MAKER")
                        .createdAt(OffsetDateTime.now())
                        .build()))
                .page(0)
                .size(20)
                .totalElements(1L)
                .totalPages(1)
                .last(true)
                .build();

        when(auditLogService.getAuditLogs(
                eq("dos-1"), eq("SUBMIT"), eq(null), eq(null), eq(null),
                eq(0), eq(20), eq("checker01"), eq(true)))
                .thenReturn(response);

        mockMvc.perform(get("/api/v1/audit-logs")
                        .param("dossierId", "dos-1")
                        .param("action", "SUBMIT")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.content[0].action").value("SUBMIT"))
                .andExpect(jsonPath("$.data.totalElements").value(1));

        when(auditLogService.getAuditLogs(
                eq(null), eq(null), eq(null), eq(null), eq(null),
                eq(0), eq(20), eq("maker01"), eq(false)))
                .thenReturn(response);

        mockMvc.perform(get("/api/v1/audit-logs")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.content[0].actorId").value("maker01"));
    }

    @Test
    @DisplayName("GET /api/v1/audit-logs returns 403 when actor roles are missing or unauthorized")
    void shouldRejectUnauthorizedActor() throws Exception {
        mockMvc.perform(get("/api/v1/audit-logs")
                        .header("X-Actor-Id", "guest")
                        .header("X-Actor-Roles", "GUEST"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }
}
