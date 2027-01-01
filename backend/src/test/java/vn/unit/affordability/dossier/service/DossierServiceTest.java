package vn.unit.affordability.dossier.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.dto.CheckerDecisionRequest;
import vn.unit.affordability.dossier.dto.CreateDossierRequest;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.DossierReviewDetailResponse;
import vn.unit.affordability.dossier.dto.ReopenDossierRequest;
import vn.unit.affordability.dossier.dto.ReviewHistoryItemResponse;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.model.CalculationResult;
import vn.unit.affordability.financial.repository.CalculationResultRepository;
import vn.unit.affordability.financial.service.IncomeAggregationService;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shadow.service.StaffTimeService;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.PreconditionFailedException;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.statement.service.StatementService;
import vn.unit.affordability.workflow.service.DossierWorkflowService;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DossierServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private IncomeAggregationService incomeAggregationService;

    @Mock
    private StatementService statementService;

    @Mock
    private CalculationResultRepository calculationResultRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private DossierWorkflowService dossierWorkflowService;

    @Mock
    private StaffTimeService staffTimeService;

    private DossierService dossierService;

    @BeforeEach
    void setUp() {
        dossierService = new DossierService(
                dossierRepository,
                incomeAggregationService,
                statementService,
                calculationResultRepository,
                auditLogRepository,
                dossierWorkflowService,
                staffTimeService
        );
    }

    @Test
    @DisplayName("Should create manual dossier without externalCaseId and auto-generate applicationId")
    void shouldCreateManualDossier() {
        CreateDossierRequest request = CreateDossierRequest.builder()
                .applicantName("Nguyen Van A")
                .applicantId("079201009999")
                .declaredMonthlyIncome(new BigDecimal("25000000"))
                .requestedAmount(new BigDecimal("100000000"))
                .requestedTenorMonths(24)
                .intakeSource("MANUAL")
                .build();

        when(dossierRepository.existsByApplicationId(anyString())).thenReturn(false);
        when(dossierRepository.save(any(Dossier.class))).thenAnswer(inv -> inv.getArgument(0));

        DossierResponse response = dossierService.createDossier(request);

        assertNotNull(response.getId());
        assertTrue(response.getApplicationId().startsWith("MANUAL-"));
        assertEquals("MANUAL", response.getIntakeSource());
        assertEquals("MANUAL", response.getBankCode());
        assertNull(response.getExternalCaseId());
        assertEquals(new BigDecimal("25000000"), response.getDeclaredMonthlyIncome());
    }

    @Test
    @DisplayName("Should submit dossier to PENDING_APPROVAL when verified eligible income exists")
    void shouldSubmitDossierForApproval() {
        Dossier dossier = Dossier.builder()
                .id("dos-1")
                .applicationId("APP-001")
                .applicantId("CUST-01")
                .applicantName("Nguyen Van A")
                .bankCode("VCB")
                .status("DRAFT")
                .version(1L)
                .build();

        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(incomeAggregationService.getIncomeSummary("dos-1")).thenReturn(
                IncomeSummaryResponse.builder()
                        .dossierId("dos-1")
                        .eligibleMonthlyIncome(new BigDecimal("25000000.00"))
                        .verifiedMonths(6)
                        .build()
        );
        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-1"))
                .thenReturn(Optional.of(CalculationResult.builder()
                        .id("calc-1")
                        .dossierId("dos-1")
                        .analysisVersion(1)
                        .dossierVersion(1L)
                        .status("VALID")
                        .build()));
        when(calculationResultRepository.save(any(CalculationResult.class))).thenAnswer(inv -> inv.getArgument(0));
        when(dossierWorkflowService.startApprovalProcess(any(Dossier.class))).thenReturn(10001L);
        when(dossierRepository.save(any(Dossier.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        DossierResponse res = dossierService.submitDossier("dos-1", "maker01");

        assertEquals("PENDING_APPROVAL", res.getStatus());
        assertEquals("maker01", res.getMakerId());
        assertEquals(10001L, res.getWorkflowInstanceKey());
        assertNotNull(res.getSubmittedAt());
        verify(auditLogRepository).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Should fail submit when dossier has no verified eligible income")
    void shouldRejectSubmitWithoutEligibleIncome() {
        Dossier dossier = Dossier.builder()
                .id("dos-2")
                .status("DRAFT")
                .build();

        when(dossierRepository.findById("dos-2")).thenReturn(Optional.of(dossier));
        when(incomeAggregationService.getIncomeSummary("dos-2")).thenReturn(
                IncomeSummaryResponse.builder()
                        .dossierId("dos-2")
                        .eligibleMonthlyIncome(BigDecimal.ZERO)
                        .build()
        );

        assertThrows(BusinessValidationException.class,
                () -> dossierService.submitDossier("dos-2", "maker01"));
    }

    @Test
    @DisplayName("Should block submit when calculation is missing, FAILED, or STALE (KAN-311)")
    void shouldBlockSubmitWhenCalculationMissingFailedOrStale() {
        Dossier dossier = Dossier.builder()
                .id("dos-calc")
                .status("DRAFT")
                .version(3L)
                .build();

        when(dossierRepository.findById("dos-calc")).thenReturn(Optional.of(dossier));
        when(incomeAggregationService.getIncomeSummary("dos-calc")).thenReturn(
                IncomeSummaryResponse.builder()
                        .dossierId("dos-calc")
                        .eligibleMonthlyIncome(new BigDecimal("25000000.00"))
                        .verifiedMonths(6)
                        .build()
        );

        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-calc"))
                .thenReturn(Optional.empty());
        assertThrows(BusinessValidationException.class,
                () -> dossierService.submitDossier("dos-calc", "maker01"));

        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-calc"))
                .thenReturn(Optional.of(CalculationResult.builder()
                        .id("calc-fail")
                        .dossierId("dos-calc")
                        .analysisVersion(1)
                        .dossierVersion(3L)
                        .status("FAILED")
                        .build()));
        assertThrows(BusinessValidationException.class,
                () -> dossierService.submitDossier("dos-calc", "maker01"));

        CalculationResult staleCalc = CalculationResult.builder()
                .id("calc-stale")
                .dossierId("dos-calc")
                .analysisVersion(2)
                .dossierVersion(2L)
                .status("VALID")
                .build();
        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-calc"))
                .thenReturn(Optional.of(staleCalc));
        assertThrows(ResourceConflictException.class,
                () -> dossierService.submitDossier("dos-calc", "maker01"));
        assertEquals("STALE", staleCalc.getStatus());
        verify(calculationResultRepository).save(staleCalc);
    }

    @Test
    @DisplayName("Should approve and reject PENDING_APPROVAL dossier by Checker")
    void shouldApproveAndRejectDossier() {
        Dossier pending = Dossier.builder()
                .id("dos-3")
                .status("PENDING_APPROVAL")
                .build();

        when(dossierRepository.findById("dos-3")).thenReturn(Optional.of(pending));
        when(dossierRepository.save(any(Dossier.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        DossierResponse approved = dossierService.approveDossier(
                "dos-3",
                CheckerDecisionRequest.builder().comment("Verified 6 months").build(),
                "checker01"
        );
        assertEquals("APPROVED", approved.getStatus());
        assertEquals("checker01", approved.getCheckerId());
        assertEquals("Verified 6 months", approved.getCheckerComment());
        verify(dossierWorkflowService).completeCheckerDecision(any(Dossier.class), eq("APPROVED"), eq("Verified 6 months"));

        pending.setStatus("PENDING_APPROVAL");
        assertThrows(BusinessValidationException.class,
                () -> dossierService.rejectDossier("dos-3", new CheckerDecisionRequest(), "checker01"));

        DossierResponse rejected = dossierService.rejectDossier(
                "dos-3",
                CheckerDecisionRequest.builder().comment("Missing June payslip").build(),
                "checker01"
        );
        assertEquals("REJECTED", rejected.getStatus());
        assertEquals("Missing June payslip", rejected.getCheckerComment());
    }

    @Test
    @DisplayName("Should return review history for dossier and embed it in review-detail")
    void shouldReturnReviewHistoryAndIncludeInReviewDetail() {
        Dossier dossier = Dossier.builder().id("dos-4").status("APPROVED").build();
        OffsetDateTime now = OffsetDateTime.now();
        AuditLog approveLog = AuditLog.builder()
                .id("log-2")
                .dossierId("dos-4")
                .action("APPROVE")
                .actorId("checker01")
                .actorRole("CHECKER")
                .reason("Approved after verification")
                .createdAt(now)
                .build();
        AuditLog submitLog = AuditLog.builder()
                .id("log-1")
                .dossierId("dos-4")
                .action("SUBMIT")
                .actorId("maker01")
                .actorRole("MAKER")
                .reason("Submitted for review")
                .createdAt(now.minusMinutes(10))
                .build();

        when(dossierRepository.existsById("dos-4")).thenReturn(true);
        when(dossierRepository.findById("dos-4")).thenReturn(Optional.of(dossier));
        when(auditLogRepository.findByDossierIdAndActionInOrderByCreatedAtDesc(
                eq("dos-4"),
                eq(List.of("SUBMIT", "REJECT", "APPROVE"))
        )).thenReturn(List.of(approveLog, submitLog));
        when(incomeAggregationService.getIncomeSummary("dos-4"))
                .thenReturn(IncomeSummaryResponse.builder().dossierId("dos-4").build());
        when(statementService.getTransactionsByDossierId("dos-4")).thenReturn(List.of());

        List<ReviewHistoryItemResponse> history = dossierService.getReviewHistory("dos-4");
        assertEquals(2, history.size());
        assertEquals("APPROVE", history.get(0).getAction());
        assertEquals("checker01", history.get(0).getActorId());
        assertEquals("CHECKER", history.get(0).getActorRole());
        assertEquals("Approved after verification", history.get(0).getNote());
        assertEquals(now, history.get(0).getTimestamp());

        DossierReviewDetailResponse detail = dossierService.getReviewDetail("dos-4");
        assertEquals(2, detail.getReviewHistory().size());
        assertEquals("SUBMIT", detail.getReviewHistory().get(1).getAction());
    }

    @Test
    @DisplayName("Enforces maker_id != checker_id, freezes analysis_version on submit, validates If-Match, and reopens with STALE calc (KAN-220)")
    void shouldEnforceMakerCheckerSeparationFreezeReopenAndIfMatch() {
        CalculationResult validCalc = CalculationResult.builder()
                .id("calc-v2")
                .dossierId("dos-220")
                .analysisVersion(2)
                .dossierVersion(1L)
                .status("VALID")
                .build();
        Dossier dossier = Dossier.builder()
                .id("dos-220")
                .status("DRAFT")
                .version(1L)
                .build();

        when(dossierRepository.findById("dos-220")).thenReturn(Optional.of(dossier));
        when(incomeAggregationService.getIncomeSummary("dos-220")).thenReturn(
                IncomeSummaryResponse.builder()
                        .dossierId("dos-220")
                        .eligibleMonthlyIncome(new BigDecimal("30000000.00"))
                        .verifiedMonths(6)
                        .build()
        );
        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-220"))
                .thenReturn(Optional.of(validCalc));
        when(calculationResultRepository.save(any(CalculationResult.class))).thenAnswer(inv -> inv.getArgument(0));
        when(dossierRepository.save(any(Dossier.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        assertThrows(PreconditionFailedException.class,
                () -> dossierService.submitDossier("dos-220", "maker01", "\"99\""));

        DossierResponse submitted = dossierService.submitDossier("dos-220", "maker01", "\"1\"");
        assertEquals("PENDING_APPROVAL", submitted.getStatus());
        assertEquals(2, submitted.getSubmittedAnalysisVersion());
        assertEquals("FROZEN", validCalc.getStatus());

        assertThrows(ForbiddenOperationException.class, () -> dossierService.approveDossier(
                "dos-220", CheckerDecisionRequest.builder().comment("Self approve").build(), "MAKER01", "\"1\""));
        assertThrows(ForbiddenOperationException.class, () -> dossierService.rejectDossier(
                "dos-220", CheckerDecisionRequest.builder().comment("Self reject").build(), "maker01", "\"1\""));

        DossierResponse approved = dossierService.approveDossier(
                "dos-220", CheckerDecisionRequest.builder().comment("Approved").build(), "checker01", "\"1\"");
        assertEquals("APPROVED", approved.getStatus());

        when(calculationResultRepository.findByDossierIdOrderByAnalysisVersionDesc("dos-220"))
                .thenReturn(List.of(validCalc));
        DossierResponse reopened = dossierService.reopenDossier(
                "dos-220",
                ReopenDossierRequest.builder().reason("Customer updated income documents").build(),
                "checker01",
                "CHECKER",
                "\"1\""
        );
        assertEquals("REOPENED", reopened.getStatus());
        assertNull(reopened.getSubmittedAnalysisVersion());
        assertEquals("STALE", validCalc.getStatus());
    }
}
