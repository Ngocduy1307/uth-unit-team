package vn.unit.affordability.dossier.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.dossier.dto.CheckerDecisionRequest;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.DossierReviewDetailResponse;
import vn.unit.affordability.dossier.dto.ReopenDossierRequest;
import vn.unit.affordability.dossier.dto.ReviewHistoryItemResponse;
import vn.unit.affordability.dossier.service.DossierService;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.PreconditionFailedException;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class DossierControllerTest {

    @Mock
    private DossierService dossierService;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        mockMvc = MockMvcBuilders.standaloneSetup(new DossierController(dossierService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /api/v1/dossiers/{id}/submit succeeds for MAKER and returns 403 for CHECKER")
    void shouldEnforceMakerForSubmit() throws Exception {
        DossierResponse response = DossierResponse.builder()
                .id("dos-1")
                .status("PENDING_APPROVAL")
                .makerId("maker01")
                .build();

        when(dossierService.submitDossier("dos-1", "maker01", null)).thenReturn(response);

        mockMvc.perform(post("/api/v1/dossiers/dos-1/submit")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.status").value("PENDING_APPROVAL"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/submit")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("POST /approve and /reject succeed for CHECKER and return 403 for MAKER")
    void shouldEnforceCheckerForApproveAndReject() throws Exception {
        DossierResponse approved = DossierResponse.builder()
                .id("dos-1")
                .status("APPROVED")
                .checkerId("checker01")
                .checkerComment("Looks good")
                .build();

        DossierResponse rejected = DossierResponse.builder()
                .id("dos-1")
                .status("REJECTED")
                .checkerId("checker01")
                .checkerComment("Need clearer statement")
                .build();

        when(dossierService.approveDossier(eq("dos-1"), any(), eq("checker01"), any())).thenReturn(approved);
        when(dossierService.rejectDossier(eq("dos-1"), any(), eq("checker01"), any())).thenReturn(rejected);

        CheckerDecisionRequest approveReq = CheckerDecisionRequest.builder().comment("Looks good").build();
        mockMvc.perform(post("/api/v1/dossiers/dos-1/approve")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(approveReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("APPROVED"));

        CheckerDecisionRequest rejectReq = CheckerDecisionRequest.builder().comment("Need clearer statement").build();
        mockMvc.perform(post("/api/v1/dossiers/dos-1/reject")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(rejectReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("REJECTED"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/approve")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/reject")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(rejectReq)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("GET /api/v1/dossiers/{id}/review-detail returns dossier, incomeSummary, and transactions")
    void shouldReturnReviewDetail() throws Exception {
        DossierReviewDetailResponse detail = DossierReviewDetailResponse.builder()
                .dossier(DossierResponse.builder().id("dos-1").status("PENDING_APPROVAL").build())
                .incomeSummary(IncomeSummaryResponse.builder()
                        .dossierId("dos-1")
                        .eligibleMonthlyIncome(new BigDecimal("25000000.00"))
                        .verifiedMonths(6)
                        .dmnGateStatus("READY")
                        .build())
                .transactions(List.of())
                .reviewHistory(List.of(ReviewHistoryItemResponse.builder()
                        .action("SUBMIT")
                        .actorId("maker01")
                        .actorRole("MAKER")
                        .note("Submitted")
                        .timestamp(OffsetDateTime.now())
                        .build()))
                .build();

        when(dossierService.getReviewDetail("dos-1")).thenReturn(detail);

        mockMvc.perform(get("/api/v1/dossiers/dos-1/review-detail")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.dossier.status").value("PENDING_APPROVAL"))
                .andExpect(jsonPath("$.data.incomeSummary.dmnGateStatus").value("READY"))
                .andExpect(jsonPath("$.data.reviewHistory[0].action").value("SUBMIT"));
    }

    @Test
    @DisplayName("GET /api/v1/dossiers/{id}/review-history returns review history")
    void shouldReturnReviewHistory() throws Exception {
        when(dossierService.getReviewHistory("dos-1")).thenReturn(List.of(
                ReviewHistoryItemResponse.builder()
                        .action("APPROVE")
                        .actorId("checker01")
                        .actorRole("CHECKER")
                        .note("Approved")
                        .timestamp(OffsetDateTime.now())
                        .build()
        ));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/review-history")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data[0].action").value("APPROVE"))
                .andExpect(jsonPath("$.data[0].actorId").value("checker01"));
    }

    @Test
    @DisplayName("POST /approve returns 409 Conflict on optimistic locking failure")
    void shouldReturn409OnOptimisticLockConflict() throws Exception {
        when(dossierService.approveDossier(eq("dos-1"), any(), eq("checker01"), any()))
                .thenThrow(new ObjectOptimisticLockingFailureException("Dossier", "dos-1"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/approve")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("CONFLICT"));
    }

    @Test
    @DisplayName("POST /approve returns 412 Precondition Failed on If-Match mismatch and 403 when maker_id == checker_id")
    void shouldReturn412OnIfMatchMismatchAnd403OnSelfApproval() throws Exception {
        when(dossierService.approveDossier(eq("dos-1"), any(), eq("checker01"), eq("\"9\"")))
                .thenThrow(new PreconditionFailedException("Version mismatch"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/approve")
                        .header("If-Match", "\"9\"")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isPreconditionFailed())
                .andExpect(jsonPath("$.code").value("PRECONDITION_FAILED"));

        when(dossierService.approveDossier(eq("dos-1"), any(), eq("maker01"), any()))
                .thenThrow(new ForbiddenOperationException("Maker cannot approve own dossier"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/approve")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    @DisplayName("POST /reopen requires reason and transitions dossier to REOPENED")
    void shouldReopenDossierAndValidateReason() throws Exception {
        mockMvc.perform(post("/api/v1/dossiers/dos-1/reopen")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        when(dossierService.reopenDossier(eq("dos-1"), any(), eq("checker01"), eq("CHECKER"), eq("\"1\"")))
                .thenReturn(DossierResponse.builder().id("dos-1").status("REOPENED").build());

        mockMvc.perform(post("/api/v1/dossiers/dos-1/reopen")
                        .header("If-Match", "\"1\"")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                ReopenDossierRequest.builder().reason("Need new bank statement").build())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("REOPENED"));
    }
}
