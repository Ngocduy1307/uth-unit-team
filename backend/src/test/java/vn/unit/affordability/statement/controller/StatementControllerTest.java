package vn.unit.affordability.statement.controller;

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
import vn.unit.affordability.statement.dto.NormalizeStatementRequest;
import vn.unit.affordability.statement.dto.StatementNormalizationResponse;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;
import vn.unit.affordability.statement.dto.UpdateTransactionRequest;
import vn.unit.affordability.statement.service.StatementService;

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
class StatementControllerTest {

    @Mock
    private StatementService statementService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new StatementController(statementService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /api/v1/dossiers/{dossierId}/statements/normalize and /transactions/normalize succeed for MAKER")
    void shouldNormalizeStatementsForMaker() throws Exception {
        StatementNormalizationResponse response = StatementNormalizationResponse.builder()
                .runId("run-1")
                .dossierId("dossier-1")
                .sourceSystem("MANUAL")
                .totalTransactions(6)
                .monthsCovered(6)
                .hasSixMonthContinuity(true)
                .transactions(List.of())
                .build();

        when(statementService.normalizeDossierStatements(
                eq("dossier-1"), any(), eq("maker01"), eq("MAKER")))
                .thenReturn(response);

        mockMvc.perform(post("/api/v1/dossiers/dossier-1/transactions/normalize")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new NormalizeStatementRequest())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.runId").value("run-1"))
                .andExpect(jsonPath("$.data.hasSixMonthContinuity").value(true));

        mockMvc.perform(post("/api/v1/dossiers/dossier-1/statements/normalize")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new NormalizeStatementRequest())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.runId").value("run-1"))
                .andExpect(jsonPath("$.data.hasSixMonthContinuity").value(true));
    }

    @Test
    @DisplayName("POST /api/v1/dossiers/{dossierId}/statements/normalize returns 403 for CHECKER")
    void shouldForbidNormalizeForChecker() throws Exception {
        mockMvc.perform(post("/api/v1/dossiers/dossier-1/statements/normalize")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("GET /api/v1/dossiers/{dossierId}/transactions succeeds for CHECKER")
    void shouldAllowGetTransactionsForChecker() throws Exception {
        when(statementService.getTransactionsByDossierAndNormalizedCategory("dossier-1", "SALARY"))
                .thenReturn(List.of(TransactionRecordResponse.builder()
                        .id("tx-1")
                        .normalizedCategory("SALARY")
                        .build()));

        mockMvc.perform(get("/api/v1/dossiers/dossier-1/transactions")
                        .param("normalizedCategory", "SALARY")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data[0].normalizedCategory").value("SALARY"));
    }

    @Test
    @DisplayName("PATCH /api/v1/transactions/{transactionId} succeeds for ADMIN")
    void shouldUpdateTransactionForAdmin() throws Exception {
        UpdateTransactionRequest request = UpdateTransactionRequest.builder()
                .normalizedCategory("SALARY")
                .isAccepted(true)
                .build();

        when(statementService.updateTransaction(eq("tx-1"), any(UpdateTransactionRequest.class), eq("admin01")))
                .thenReturn(TransactionRecordResponse.builder()
                        .id("tx-1")
                        .normalizedCategory("SALARY")
                        .build());

        mockMvc.perform(patch("/api/v1/transactions/tx-1")
                        .header("X-Actor-Id", "admin01")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.normalizedCategory").value("SALARY"));
    }
}
