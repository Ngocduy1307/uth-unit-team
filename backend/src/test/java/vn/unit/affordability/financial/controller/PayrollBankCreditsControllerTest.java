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
import vn.unit.affordability.financial.dto.BankCreditsResponse;
import vn.unit.affordability.financial.dto.CandidateMatchingResponse;
import vn.unit.affordability.financial.dto.CreatePayrollRequest;
import vn.unit.affordability.financial.dto.IncomeReconciliationResponse;
import vn.unit.affordability.financial.dto.MatchedIncomePairResponse;
import vn.unit.affordability.financial.dto.PayrollRecordResponse;
import vn.unit.affordability.financial.service.PayrollAndBankCreditsService;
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
class PayrollBankCreditsControllerTest {

    @Mock
    private PayrollAndBankCreditsService service;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new PayrollBankCreditsController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET payroll, bank-credits, and reconciliation return 200 OK for MAKER and CHECKER")
    void shouldAllowReadEndpointsForMakerAndChecker() throws Exception {
        when(service.getPayrollRecords("dos-1")).thenReturn(List.of(
                PayrollRecordResponse.builder()
                        .id("pay-1")
                        .dossierId("dos-1")
                        .employerName("CTY ABC")
                        .payPeriod("2026-11")
                        .netSalary(new BigDecimal("25000000.00"))
                        .build()
        ));
        when(service.getBankCredits("dos-1", "2026-11", "SALARY")).thenReturn(
                BankCreditsResponse.builder()
                        .dossierId("dos-1")
                        .month("2026-11")
                        .category("SALARY")
                        .totalCount(1)
                        .totalAmount(new BigDecimal("25000000.00"))
                        .credits(List.of())
                        .build()
        );
        when(service.getReconciliation("dos-1")).thenReturn(
                IncomeReconciliationResponse.builder()
                        .dossierId("dos-1")
                        .payrollCount(1)
                        .bankCreditsCount(1)
                        .matchingReady(true)
                        .payrollRecords(List.of())
                        .bankCredits(List.of())
                        .build()
        );

        mockMvc.perform(get("/api/v1/dossiers/dos-1/payroll")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data[0].payPeriod").value("2026-11"));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/bank-credits?month=2026-11&category=SALARY")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(1));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/income-sources/reconciliation")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.matchingReady").value(true));
    }

    @Test
    @DisplayName("POST /payroll succeeds for MAKER, returns 403 for CHECKER, and 400 on invalid input")
    void shouldEnforceRbacAndValidationOnCreatePayroll() throws Exception {
        CreatePayrollRequest validReq = CreatePayrollRequest.builder()
                .employerName("CTY ABC")
                .payPeriod("2026-11")
                .netSalary(new BigDecimal("25000000"))
                .build();

        when(service.createPayrollRecord(eq("dos-1"), any(CreatePayrollRequest.class), eq("maker01")))
                .thenReturn(PayrollRecordResponse.builder()
                        .id("pay-1")
                        .dossierId("dos-1")
                        .payPeriod("2026-11")
                        .netSalary(new BigDecimal("25000000.00"))
                        .build());

        mockMvc.perform(post("/api/v1/dossiers/dos-1/payroll")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.payPeriod").value("2026-11"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/payroll")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validReq)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        CreatePayrollRequest invalidReq = CreatePayrollRequest.builder()
                .employerName("")
                .payPeriod("2026/11")
                .netSalary(BigDecimal.ZERO)
                .build();

        mockMvc.perform(post("/api/v1/dossiers/dos-1/payroll")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidReq)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    @DisplayName("GET /payroll returns 404 when dossier does not exist")
    void shouldReturn404WhenDossierNotFound() throws Exception {
        when(service.getPayrollRecords("missing"))
                .thenThrow(new ResourceNotFoundException("Dossier not found: missing"));

        mockMvc.perform(get("/api/v1/dossiers/missing/payroll")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    @DisplayName("GET /income-sources/matching returns matched and unmatched candidate pairs")
    void shouldReturnCandidateMatching() throws Exception {
        CandidateMatchingResponse response = CandidateMatchingResponse.builder()
                .dossierId("dos-1")
                .matched(List.of(MatchedIncomePairResponse.builder()
                        .payrollRecordId("pay-1")
                        .bankCreditId("tx-1")
                        .payPeriod("2026-11")
                        .payrollAmount(new BigDecimal("25000000.00"))
                        .bankCreditAmount(new BigDecimal("25000000.00"))
                        .difference(BigDecimal.ZERO.setScale(2))
                        .matchStatus("EXACT_MATCH")
                        .build()))
                .unmatchedPayroll(List.of())
                .unmatchedBankCredits(List.of())
                .matchingReady(true)
                .build();

        when(service.getCandidateMatching("dos-1")).thenReturn(response);

        mockMvc.perform(get("/api/v1/dossiers/dos-1/income-sources/matching")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.matchingReady").value(true))
                .andExpect(jsonPath("$.data.matched[0].matchStatus").value("EXACT_MATCH"));
    }
}
