package vn.unit.affordability.workflow.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.workflow.dto.WorkflowEventsResponse;
import vn.unit.affordability.workflow.dto.WorkflowIncidentsResponse;
import vn.unit.affordability.workflow.dto.WorkflowInstancesResponse;
import vn.unit.affordability.workflow.service.AdminWorkflowService;

import java.util.List;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class AdminWorkflowControllerTest {

    @Mock
    private AdminWorkflowService adminWorkflowService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new AdminWorkflowController(adminWorkflowService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/admin/workflows/* allows ADMIN and blocks non-ADMIN with 403")
    void shouldEnforceAdminOnlyForWorkflowMonitoring() throws Exception {
        when(adminWorkflowService.getWorkflowInstances(null)).thenReturn(WorkflowInstancesResponse.builder()
                .source("DATABASE_FALLBACK")
                .camundaConnected(false)
                .totalInstances(0)
                .instances(List.of())
                .build());
        when(adminWorkflowService.getWorkflowIncidents()).thenReturn(WorkflowIncidentsResponse.builder()
                .source("DATABASE_FALLBACK")
                .camundaConnected(false)
                .totalIncidents(0)
                .incidents(List.of())
                .build());
        when(adminWorkflowService.getWorkflowEvents(null, 50)).thenReturn(WorkflowEventsResponse.builder()
                .source("DATABASE_FALLBACK")
                .camundaConnected(false)
                .totalEvents(0)
                .events(List.of())
                .build());

        mockMvc.perform(get("/api/v1/admin/workflows/instances")
                        .header("X-Actor-Roles", "ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.source").value("DATABASE_FALLBACK"));

        mockMvc.perform(get("/api/v1/admin/workflows/incidents")
                        .header("X-Actor-Roles", "ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.source").value("DATABASE_FALLBACK"));

        mockMvc.perform(get("/api/v1/admin/workflows/events")
                        .header("X-Actor-Roles", "ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.source").value("DATABASE_FALLBACK"));

        mockMvc.perform(get("/api/v1/admin/workflows/instances")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }
}
