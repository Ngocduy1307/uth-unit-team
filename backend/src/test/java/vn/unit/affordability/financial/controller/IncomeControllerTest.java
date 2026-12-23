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
import vn.unit.affordability.financial.dto.IncomeCreditsResponse;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.UpdateIncomeSourceStatusRequest;
import vn.unit.affordability.financial.service.IncomeAggregationService;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class IncomeControllerTest {

    @Mock
    private IncomeAggregationService incomeAggregationService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new IncomeController(incomeAggregationService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/dossiers/{dossierId}/income/credits and /summary succeed for MAKER and CHECKER")
    void shouldAllowReadEndpointsForMakerAndChecker() throws Exception {
        IncomeCreditsResponse creditsResponse = IncomeCreditsResponse.builder()
                .dossierId("dossier-1")
                .declaredMonthlyIncome(new BigDecimal("25000000.00"))
                .deduplicatedCount(6)
                .bankCredits(List.of())
                .payrollAndOther(List.of())
                .build();

        IncomeSummaryResponse summaryResponse = IncomeSummaryResponse.builder()
                .dossierId("dossier-1")
                .eligibleMonthlyIncome(new BigDecimal("25000000.00"))
                .verifiedMonths(6)
                .requiredMonths(6)
                .dmnGateStatus("READY")
                .monthlyBreakdown(List.of())
                .incomeSources(List.of())
                .build();

        when(incomeAggregationService.getIncomeCredits("dossier-1")).thenReturn(creditsResponse);
        when(incomeAggregationService.getIncomeSummary("dossier-1")).thenReturn(summaryResponse);

        mockMvc.perform(get("/api/v1/dossiers/dossier-1/income/credits")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.deduplicatedCount").value(6));

        mockMvc.perform(get("/api/v1/dossiers/dossier-1/income/summary")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.dmnGateStatus").value("READY"))
                .andExpect(jsonPath("$.data.verifiedMonths").value(6));
    }

    @Test
    @DisplayName("POST /match and PATCH /sources/{sourceKey}/status succeed for MAKER and return 403 for CHECKER")
    void shouldEnforceMakerOnlyForMatchAndSourceStatusUpdate() throws Exception {
        IncomeSummaryResponse summaryResponse = IncomeSummaryResponse.builder()
                .dossierId("dossier-1")
                .eligibleMonthlyIncome(new BigDecimal("25000000.00"))
                .verifiedMonths(6)
                .requiredMonths(6)
                .dmnGateStatus("READY")
                .monthlyBreakdown(List.of())
                .incomeSources(List.of())
                .build();

        when(incomeAggregationService.matchAndEvaluateIncome("dossier-1", "maker01"))
                .thenReturn(summaryResponse);
        when(incomeAggregationService.updateSourceStatus(
                eq("dossier-1"),
                eq("VARIABLE_OTHER_INCOME"),
                any(UpdateIncomeSourceStatusRequest.class),
                eq("maker01")))
                .thenReturn(summaryResponse);

        mockMvc.perform(patch("/api/v1/dossiers/dossier-1/income/sources/VARIABLE_OTHER_INCOME/status")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                UpdateIncomeSourceStatusRequest.builder().status("VERIFIED").build())))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        mockMvc.perform(post("/api/v1/dossiers/dossier-1/income/match")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.dmnGateStatus").value("READY"));

        UpdateIncomeSourceStatusRequest req = UpdateIncomeSourceStatusRequest.builder()
                .status("VERIFIED")
                .note("Confirmed")
                .reason("Verified recurring allowance")
                .build();

        mockMvc.perform(patch("/api/v1/dossiers/dossier-1/income/sources/VARIABLE_OTHER_INCOME/status")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.dmnGateStatus").value("READY"));

        mockMvc.perform(patch("/api/v1/dossiers/dossier-1/income/sources/VARIABLE_OTHER_INCOME/status")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                UpdateIncomeSourceStatusRequest.builder().status("VERIFIED").build())))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        mockMvc.perform(post("/api/v1/dossiers/dossier-1/income/match")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        mockMvc.perform(patch("/api/v1/dossiers/dossier-1/income/sources/VARIABLE_OTHER_INCOME/status")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("GET /summary returns 404 when dossier does not exist")
    void shouldReturn404WhenDossierMissing() throws Exception {
        when(incomeAggregationService.getIncomeSummary("missing-id"))
                .thenThrow(new ResourceNotFoundException("Dossier not found: missing-id"));

        mockMvc.perform(get("/api/v1/dossiers/missing-id/income/summary")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }
}
