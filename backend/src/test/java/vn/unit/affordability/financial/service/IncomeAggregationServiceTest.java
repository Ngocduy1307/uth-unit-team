package vn.unit.affordability.financial.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.IncomeCreditsResponse;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.UpdateIncomeSourceStatusRequest;
import vn.unit.affordability.financial.model.IncomeSourceDecision;
import vn.unit.affordability.financial.repository.IncomeSourceDecisionRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.statement.model.TransactionRecord;
import vn.unit.affordability.statement.repository.TransactionRecordRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class IncomeAggregationServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private TransactionRecordRepository transactionRepository;

    @Mock
    private IncomeSourceDecisionRepository incomeSourceDecisionRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @InjectMocks
    private IncomeAggregationService incomeAggregationService;

    @Test
    @DisplayName("6-month salary with duplicates and DEBT_REPAYMENT computes deduplicated BigDecimal summary and READY gate")
    void shouldComputeReadySummaryForSixMonthsWithDeduplication() {
        String dossierId = "dossier-ready";
        Dossier dossier = Dossier.builder()
                .id(dossierId)
                .applicationId("APP-READY")
                .applicantId("CUST-01")
                .applicantName("Nguyen Van A")
                .bankCode("VCB")
                .declaredMonthlyIncome(new BigDecimal("25000000.00"))
                .build();

        List<TransactionRecord> records = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            records.add(TransactionRecord.builder()
                    .id("sal-" + i)
                    .accountId("acc-1")
                    .dossierId(dossierId)
                    .transactionDate(LocalDate.of(2026, 6 + i, 5))
                    .amount(new BigDecimal("25000000.00"))
                    .direction("CREDIT")
                    .description("CTY ABC CHUYEN KHOAN LUONG")
                    .normalizedDescription("CTY ABC CHUYEN KHOAN LUONG")
                    .normalizedCategory("SALARY")
                    .isRecurringSalary(true)
                    .isAccepted(true)
                    .isDuplicate(false)
                    .source("DATA_AI")
                    .build());
        }

        records.add(TransactionRecord.builder()
                .id("dup-1")
                .accountId("acc-1")
                .dossierId(dossierId)
                .transactionDate(LocalDate.of(2026, 11, 5))
                .amount(new BigDecimal("25000000.00"))
                .direction("CREDIT")
                .description("CTY ABC CHUYEN KHOAN LUONG")
                .normalizedDescription("CTY ABC CHUYEN KHOAN LUONG")
                .normalizedCategory("SALARY")
                .isAccepted(true)
                .isDuplicate(true)
                .duplicateGroupId("dup-grp-nov")
                .source("DATA_AI")
                .build());
        records.add(TransactionRecord.builder()
                .id("dup-2")
                .accountId("acc-1")
                .dossierId(dossierId)
                .transactionDate(LocalDate.of(2026, 11, 5))
                .amount(new BigDecimal("25000000.00"))
                .direction("CREDIT")
                .description("CTY ABC CHUYEN KHOAN LUONG")
                .normalizedDescription("CTY ABC CHUYEN KHOAN LUONG")
                .normalizedCategory("SALARY")
                .isAccepted(true)
                .isDuplicate(true)
                .duplicateGroupId("dup-grp-nov")
                .source("DATA_AI")
                .build());

        records.add(TransactionRecord.builder()
                .id("debt-1")
                .accountId("acc-1")
                .dossierId(dossierId)
                .transactionDate(LocalDate.of(2026, 11, 15))
                .amount(new BigDecimal("4500000.00"))
                .direction("DEBIT")
                .description("TRA NO VAY TIEU DUNG")
                .normalizedCategory("DEBT_REPAYMENT")
                .isAccepted(true)
                .isDuplicate(false)
                .source("DATA_AI")
                .build());

        when(dossierRepository.findById(dossierId)).thenReturn(Optional.of(dossier));
        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId)).thenReturn(records);
        when(incomeSourceDecisionRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)).thenReturn(List.of());

        IncomeCreditsResponse credits = incomeAggregationService.getIncomeCredits(dossierId);
        assertEquals(7, credits.getBankCredits().size());
        assertEquals(0, credits.getPayrollAndOther().size());

        IncomeSummaryResponse summary = incomeAggregationService.getIncomeSummary(dossierId);
        assertEquals(6, summary.getVerifiedMonths());
        assertEquals("READY", summary.getDmnGateStatus());
        assertEquals(new BigDecimal("29166666.67"), summary.getEligibleMonthlyIncome());
        assertEquals(6, summary.getMonthlyBreakdown().size());
        assertEquals(1, summary.getIncomeSources().size());
        assertEquals("VERIFIED", summary.getIncomeSources().get(0).getStatus());
    }

    @Test
    @DisplayName("History shorter than 6 months returns INSUFFICIENT_EVIDENCE without interpolating missing months")
    void shouldReturnInsufficientEvidenceWhenUnderSixMonths() {
        String dossierId = "dossier-short";
        Dossier dossier = Dossier.builder()
                .id(dossierId)
                .applicationId("APP-SHORT")
                .applicantId("CUST-02")
                .applicantName("Tran Thi B")
                .bankCode("TCB")
                .declaredMonthlyIncome(new BigDecimal("20000000.00"))
                .build();

        List<TransactionRecord> records = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            records.add(TransactionRecord.builder()
                    .id("short-" + i)
                    .accountId("acc-1")
                    .dossierId(dossierId)
                    .transactionDate(LocalDate.of(2026, 8 + i, 10))
                    .amount(new BigDecimal("20000000.00"))
                    .direction("CREDIT")
                    .description("LUONG THANG")
                    .normalizedDescription("LUONG THANG")
                    .normalizedCategory("SALARY")
                    .isAccepted(true)
                    .isDuplicate(false)
                    .source("MANUAL")
                    .build());
        }

        when(dossierRepository.findById(dossierId)).thenReturn(Optional.of(dossier));
        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId)).thenReturn(records);
        when(incomeSourceDecisionRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)).thenReturn(List.of());

        IncomeSummaryResponse summary = incomeAggregationService.getIncomeSummary(dossierId);
        assertEquals(4, summary.getVerifiedMonths());
        assertEquals("INSUFFICIENT_EVIDENCE", summary.getDmnGateStatus());
        assertTrue(summary.getDmnGateMessage().contains("4/6"));
        assertEquals(4, summary.getMonthlyBreakdown().size());
        assertEquals(new BigDecimal("20000000.00"), summary.getEligibleMonthlyIncome());
    }

    @Test
    @DisplayName("Candidate matching marks BASIC_SALARY VERIFIED and VARIABLE_OTHER_INCOME NEEDS_REVIEW, then Maker updates status and logs audit")
    void shouldMatchAndAllowMakerToConfirmOrExcludeOtherIncome() {
        String dossierId = "dossier-match";
        Dossier dossier = Dossier.builder()
                .id(dossierId)
                .applicationId("APP-MATCH")
                .applicantId("CUST-03")
                .applicantName("Le Van C")
                .bankCode("ACB")
                .declaredMonthlyIncome(new BigDecimal("25000000.00"))
                .build();

        List<TransactionRecord> records = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            records.add(TransactionRecord.builder()
                    .id("base-" + i)
                    .accountId("acc-1")
                    .dossierId(dossierId)
                    .transactionDate(LocalDate.of(2026, 6 + i, 5))
                    .amount(new BigDecimal("25000000.00"))
                    .direction("CREDIT")
                    .description("CHUYEN KHOAN LUONG")
                    .normalizedDescription("CHUYEN KHOAN LUONG")
                    .normalizedCategory("SALARY")
                    .isAccepted(true)
                    .isDuplicate(false)
                    .source("DATA_AI")
                    .build());
        }
        records.add(TransactionRecord.builder()
                .id("other-1")
                .accountId("acc-1")
                .dossierId(dossierId)
                .transactionDate(LocalDate.of(2026, 11, 20))
                .amount(new BigDecimal("18000000.00"))
                .direction("CREDIT")
                .description("DOANH THU BAN HANG")
                .normalizedDescription("DOANH THU BAN HANG")
                .normalizedCategory("OTHER_INCOME")
                .isAccepted(true)
                .isDuplicate(false)
                .source("DATA_AI")
                .build());

        when(dossierRepository.findById(dossierId)).thenReturn(Optional.of(dossier));
        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId)).thenReturn(records);
        when(incomeSourceDecisionRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)).thenReturn(List.of());
        when(incomeSourceDecisionRepository.save(any(IncomeSourceDecision.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        IncomeSummaryResponse matched = incomeAggregationService.matchAndEvaluateIncome(dossierId, "maker01");
        assertEquals("NEEDS_MAKER_CONFIRMATION", matched.getDmnGateStatus());
        assertEquals(2, matched.getIncomeSources().size());
        assertEquals("VERIFIED", matched.getIncomeSources().get(0).getStatus());
        assertEquals("NEEDS_REVIEW", matched.getIncomeSources().get(1).getStatus());
        assertEquals("Confirm whether variable/other income is recurring", matched.getIncomeSources().get(1).getNote());

        IncomeSummaryResponse updated = incomeAggregationService.updateSourceStatus(
                dossierId,
                IncomeAggregationService.SOURCE_KEY_VARIABLE_OTHER,
                UpdateIncomeSourceStatusRequest.builder()
                        .status("VERIFIED")
                        .note("Confirmed recurring allowance")
                        .reason("Maker verified 6-month bonus")
                        .build(),
                "maker01"
        );

        assertEquals("READY", updated.getDmnGateStatus());
        assertEquals(new BigDecimal("28000000.00"), updated.getEligibleMonthlyIncome());

        ArgumentCaptor<AuditLog> auditCaptor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository, atLeastOnce()).save(auditCaptor.capture());
        AuditLog lastAudit = auditCaptor.getAllValues().get(auditCaptor.getAllValues().size() - 1);
        assertEquals("INCOME_SOURCE", lastAudit.getEntityName());
        assertEquals("VERIFIED", lastAudit.getNewValue());
        assertEquals("MAKER", lastAudit.getActorRole());
        assertEquals("maker01", lastAudit.getActorId());
        assertEquals("Maker verified 6-month bonus", lastAudit.getReason());
    }

    @Test
    @DisplayName("Flags NEEDS_REVIEW when two salary credits appear in the same month")
    void shouldFlagNeedsReviewOnDuplicateSalaryInSameMonth() {
        String dossierId = "dossier-dup-sal";
        Dossier dossier = Dossier.builder()
                .id(dossierId)
                .applicationId("APP-DUP-SAL")
                .applicantId("CUST-04")
                .applicantName("Pham Van D")
                .bankCode("VCB")
                .declaredMonthlyIncome(new BigDecimal("25000000.00"))
                .build();

        List<TransactionRecord> records = List.of(
                TransactionRecord.builder()
                        .id("sal-1")
                        .accountId("acc-1")
                        .dossierId(dossierId)
                        .transactionDate(LocalDate.of(2026, 11, 5))
                        .amount(new BigDecimal("25000000.00"))
                        .direction("CREDIT")
                        .description("LUONG DOT 1")
                        .normalizedDescription("LUONG DOT 1")
                        .normalizedCategory("SALARY")
                        .isAccepted(true)
                        .isDuplicate(false)
                        .build(),
                TransactionRecord.builder()
                        .id("sal-2")
                        .accountId("acc-1")
                        .dossierId(dossierId)
                        .transactionDate(LocalDate.of(2026, 11, 20))
                        .amount(new BigDecimal("25000000.00"))
                        .direction("CREDIT")
                        .description("LUONG DOT 2")
                        .normalizedDescription("LUONG DOT 2")
                        .normalizedCategory("SALARY")
                        .isAccepted(true)
                        .isDuplicate(false)
                        .build()
        );

        when(dossierRepository.findById(dossierId)).thenReturn(Optional.of(dossier));
        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId)).thenReturn(records);
        when(incomeSourceDecisionRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)).thenReturn(List.of());

        IncomeSummaryResponse summary = incomeAggregationService.getIncomeSummary(dossierId);
        assertEquals(1, summary.getIncomeSources().size());
        assertEquals("NEEDS_REVIEW", summary.getIncomeSources().get(0).getStatus());
        assertTrue(summary.getIncomeSources().get(0).getNote().contains("Duplicate salary credit"));
    }

    @Test
    @DisplayName("Throws ResourceNotFoundException when dossier does not exist")
    void shouldThrowNotFoundForMissingDossier() {
        when(dossierRepository.findById("missing-id")).thenReturn(Optional.empty());
        assertThrows(ResourceNotFoundException.class,
                () -> incomeAggregationService.getIncomeSummary("missing-id"));
    }
}
