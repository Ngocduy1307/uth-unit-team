package vn.unit.affordability.financial.controller;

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
import vn.unit.affordability.financial.dto.CalculateDossierRequest;
import vn.unit.affordability.financial.dto.CalculationResultResponse;
import vn.unit.affordability.financial.dto.ScenarioDetailResponse;
import vn.unit.affordability.financial.service.CalculationService;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class CalculationControllerTest {

    @Mock
    private CalculationService calculationService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new CalculationController(calculationService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /calculations creates versioned snapshot for MAKER and blocks CHECKER with 403")
    void shouldCreateCalculationAndEnforceRbac() throws Exception {
        CalculationResultResponse response = CalculationResultResponse.builder()
                .id("calc-1")
                .dossierId("dos-1")
                .analysisVersion(1)
                .policyVersionCode("POL-2026-V1")
                .status("VALID")
                .policyOutcome("PASS")
                .scenarios(List.of(ScenarioDetailResponse.builder()
                        .scenarioType("BASE")
                        .residualRt(new BigDecimal("15000000.00"))
                        .dtiQt(new BigDecimal("0.2500"))
                        .policyStatus("PASS")
                        .build()))
                .build();

        when(calculationService.calculateAndSave(eq("dos-1"), any(), eq("maker01"))).thenReturn(response);

        CalculateDossierRequest req = CalculateDossierRequest.builder()
                .eligibleNetIncome(new BigDecimal("30000000.00"))
                .build();

        mockMvc.perform(post("/api/v1/dossiers/dos-1/calculations")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.analysisVersion").value(1))
                .andExpect(jsonPath("$.data.scenarios[0].scenarioType").value("BASE"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/calculations")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("GET /calculations, /latest, and /{analysisVersion} return calculation history and version details")
    void shouldRetrieveCalculationHistoryAndVersion() throws Exception {
        CalculationResultResponse v1 = CalculationResultResponse.builder()
                .id("calc-1")
                .dossierId("dos-1")
                .analysisVersion(1)
                .status("STALE")
                .stale(true)
                .build();

        when(calculationService.getCalculationHistory("dos-1")).thenReturn(List.of(v1));
        when(calculationService.getCalculationByVersion("dos-1", 1)).thenReturn(v1);
        when(calculationService.getLatestCalculation("dos-1")).thenReturn(v1);
        when(calculationService.getCalculationByVersion("dos-1", 99))
                .thenThrow(new ResourceNotFoundException("Calculation result not found"));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/calculations")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].analysisVersion").value(1));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/calculations/1")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stale").value(true));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/calculations/latest")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.analysisVersion").value(1));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/calculations/99")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }
}
