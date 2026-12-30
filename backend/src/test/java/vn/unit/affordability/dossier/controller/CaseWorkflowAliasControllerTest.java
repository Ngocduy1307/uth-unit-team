package vn.unit.affordability.dossier.controller;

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
import vn.unit.affordability.dossier.dto.CheckerDecisionPayload;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.ReopenDossierRequest;
import vn.unit.affordability.dossier.service.DossierService;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.PreconditionFailedException;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class CaseWorkflowAliasControllerTest {

    @Mock
    private DossierService dossierService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new CaseWorkflowAliasController(dossierService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /api/v1/cases/{id}/submit-review freezes analysis_version for MAKER and blocks CHECKER with 403")
    void shouldSubmitReviewAndEnforceRbac() throws Exception {
        when(dossierService.submitDossier("dos-1", "maker01", "\"1\""))
                .thenReturn(DossierResponse.builder()
                        .id("dos-1")
                        .status("PENDING_APPROVAL")
                        .submittedAnalysisVersion(2)
                        .build());

        mockMvc.perform(post("/api/v1/cases/dos-1/submit-review")
                        .header("If-Match", "\"1\"")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PENDING_APPROVAL"))
                .andExpect(jsonPath("$.data.submittedAnalysisVersion").value(2));

        mockMvc.perform(post("/api/v1/cases/dos-1/submit-review")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("POST /api/v1/cases/{id}/checker-decision enforces maker != checker and If-Match")
    void shouldHandleCheckerDecisionAndPreconditionFailed() throws Exception {
        CheckerDecisionPayload approve = CheckerDecisionPayload.builder()
                .decision("APPROVED")
                .comment("Verified all docs")
                .build();

        when(dossierService.processCheckerDecision(eq("dos-1"), any(), eq("checker01"), eq("\"1\"")))
                .thenReturn(DossierResponse.builder().id("dos-1").status("APPROVED").build());

        mockMvc.perform(post("/api/v1/cases/dos-1/checker-decision")
                        .header("If-Match", "\"1\"")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(approve)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("APPROVED"));

        when(dossierService.processCheckerDecision(eq("dos-1"), any(), eq("maker01"), any()))
                .thenThrow(new ForbiddenOperationException("Maker cannot approve own dossier"));

        mockMvc.perform(post("/api/v1/cases/dos-1/checker-decision")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(approve)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        when(dossierService.reopenDossier(eq("dos-1"), any(), eq("checker01"), eq("CHECKER"), eq("\"99\"")))
                .thenThrow(new PreconditionFailedException("Version mismatch"));

        mockMvc.perform(post("/api/v1/cases/dos-1/reopen")
                        .header("If-Match", "\"99\"")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                ReopenDossierRequest.builder().reason("Reopen").build())))
                .andExpect(status().isPreconditionFailed())
                .andExpect(jsonPath("$.code").value("PRECONDITION_FAILED"));
    }
}
