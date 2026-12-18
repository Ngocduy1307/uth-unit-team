package vn.unit.affordability.financial.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.BankCreditsResponse;
import vn.unit.affordability.financial.dto.CandidateMatchingResponse;
import vn.unit.affordability.financial.dto.CreatePayrollRequest;
import vn.unit.affordability.financial.dto.IncomeReconciliationResponse;
import vn.unit.affordability.financial.dto.PayrollRecordResponse;
import vn.unit.affordability.financial.model.PayrollRecord;
import vn.unit.affordability.financial.repository.PayrollRecordRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.statement.model.TransactionRecord;
import vn.unit.affordability.statement.repository.TransactionRecordRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PayrollAndBankCreditsServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private PayrollRecordRepository payrollRecordRepository;

    @Mock
    private TransactionRecordRepository transactionRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @InjectMocks
    private PayrollAndBankCreditsService service;

    @Test
    @DisplayName("Creates payroll record when dossier is editable and blocks when PENDING_APPROVAL")
    void shouldCreatePayrollAndLockWhenPending() {
        Dossier draft = Dossier.builder().id("dos-1").status("DRAFT").build();
        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(draft));
        when(payrollRecordRepository.save(any(PayrollRecord.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        CreatePayrollRequest req = CreatePayrollRequest.builder()
                .employerName("CTY TNHH ABC")
                .payPeriod("2026-11")
                .netSalary(new BigDecimal("25000000"))
                .grossSalary(new BigDecimal("28000000"))
                .build();

        PayrollRecordResponse res = service.createPayrollRecord("dos-1", req, "maker01");
        assertEquals("CTY TNHH ABC", res.getEmployerName());
        assertEquals("2026-11", res.getPayPeriod());
        assertEquals(new BigDecimal("25000000.00"), res.getNetSalary());
        verify(auditLogRepository).save(any(AuditLog.class));

        draft.setStatus("PENDING_APPROVAL");
        assertThrows(BusinessValidationException.class,
                () -> service.createPayrollRecord("dos-1", req, "maker01"));
    }

    @Test
    @DisplayName("Retrieves deduplicated Bank Credits with optional month and category filters")
    void shouldRetrieveAndFilterBankCredits() {
        Dossier dossier = Dossier.builder().id("dos-2").status("DRAFT").build();
        when(dossierRepository.findById("dos-2")).thenReturn(Optional.of(dossier));

        List<TransactionRecord> txs = List.of(
                TransactionRecord.builder()
                        .id("tx-1")
                        .dossierId("dos-2")
                        .transactionDate(LocalDate.of(2026, 10, 5))
                        .amount(new BigDecimal("25000000.00"))
                        .direction("CREDIT")
                        .description("LUONG THANG 10")
                        .normalizedCategory("SALARY")
                        .isAccepted(true)
                        .isDuplicate(false)
                        .build(),
                TransactionRecord.builder()
                        .id("tx-2")
                        .dossierId("dos-2")
                        .transactionDate(LocalDate.of(2026, 11, 5))
                        .amount(new BigDecimal("25000000.00"))
                        .direction("CREDIT")
                        .description("LUONG THANG 11")
                        .normalizedCategory("SALARY")
                        .isAccepted(true)
                        .isDuplicate(true)
                        .duplicateGroupId("dup-nov")
                        .build(),
                TransactionRecord.builder()
                        .id("tx-3")
                        .dossierId("dos-2")
                        .transactionDate(LocalDate.of(2026, 11, 5))
                        .amount(new BigDecimal("25000000.00"))
                        .direction("CREDIT")
                        .description("LUONG THANG 11")
                        .normalizedCategory("SALARY")
                        .isAccepted(true)
                        .isDuplicate(true)
                        .duplicateGroupId("dup-nov")
                        .build(),
                TransactionRecord.builder()
                        .id("tx-4")
                        .dossierId("dos-2")
                        .transactionDate(LocalDate.of(2026, 11, 12))
                        .amount(new BigDecimal("4000000.00"))
                        .direction("DEBIT")
                        .description("TRA NO VAY")
                        .normalizedCategory("DEBT_REPAYMENT")
                        .isAccepted(true)
                        .isDuplicate(false)
                        .build()
        );
        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc("dos-2")).thenReturn(txs);

        BankCreditsResponse allCredits = service.getBankCredits("dos-2", null, null);
        assertEquals(2, allCredits.getTotalCount());
        assertEquals(new BigDecimal("50000000.00"), allCredits.getTotalAmount());

        BankCreditsResponse novCredits = service.getBankCredits("dos-2", "2026-11", "SALARY");
        assertEquals(1, novCredits.getTotalCount());
        assertEquals(new BigDecimal("25000000.00"), novCredits.getTotalAmount());

        assertThrows(BusinessValidationException.class,
                () -> service.getBankCredits("dos-2", "2026/11", null));
    }

    @Test
    @DisplayName("Handles empty reconciliation and partial payroll/bank-credit edge cases without error")
    void shouldHandleReconciliationEdgeCases() {
        Dossier dossier = Dossier.builder()
                .id("dos-empty")
                .declaredMonthlyIncome(new BigDecimal("20000000.00"))
                .build();
        when(dossierRepository.findById("dos-empty")).thenReturn(Optional.of(dossier));
        when(payrollRecordRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc("dos-empty")).thenReturn(List.of());
        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc("dos-empty")).thenReturn(List.of());

        IncomeReconciliationResponse emptyRecon = service.getReconciliation("dos-empty");
        assertEquals(0, emptyRecon.getPayrollCount());
        assertEquals(0, emptyRecon.getBankCreditsCount());
        assertFalse(emptyRecon.isMatchingReady());
        assertTrue(emptyRecon.getPayrollRecords().isEmpty());
        assertTrue(emptyRecon.getBankCredits().isEmpty());

        when(payrollRecordRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc("dos-empty")).thenReturn(List.of(
                PayrollRecord.builder()
                        .id("pay-1")
                        .dossierId("dos-empty")
                        .employerName("CTY XYZ")
                        .payPeriod("2026-11")
                        .netSalary(new BigDecimal("20000000.00"))
                        .build()
        ));
        IncomeReconciliationResponse payrollOnly = service.getReconciliation("dos-empty");
        assertEquals(1, payrollOnly.getPayrollCount());
        assertEquals(new BigDecimal("20000000.00"), payrollOnly.getAverageMonthlyPayroll());
        assertFalse(payrollOnly.isMatchingReady());
    }

    @Test
    @DisplayName("Throws ResourceNotFoundException when dossier does not exist")
    void shouldThrow404ForMissingDossier() {
        when(dossierRepository.findById("missing")).thenReturn(Optional.empty());
        assertThrows(ResourceNotFoundException.class, () -> service.getPayrollRecords("missing"));
        assertThrows(ResourceNotFoundException.class, () -> service.getBankCredits("missing", null, null));
    }

    @Test
    @DisplayName("Matches payroll records and salary bank credits into matched and unmatched lists")
    void shouldMatchPayrollAndBankCredits() {
        Dossier dossier = Dossier.builder().id("dos-match").status("DRAFT").build();
        when(dossierRepository.findById("dos-match")).thenReturn(Optional.of(dossier));

        when(payrollRecordRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc("dos-match")).thenReturn(List.of(
                PayrollRecord.builder()
                        .id("pay-1")
                        .dossierId("dos-match")
                        .employerName("CTY ABC")
                        .payPeriod("2026-10")
                        .netSalary(new BigDecimal("25000000.00"))
                        .build(),
                PayrollRecord.builder()
                        .id("pay-2")
                        .dossierId("dos-match")
                        .employerName("CTY ABC")
                        .payPeriod("2026-11")
                        .netSalary(new BigDecimal("25000000.00"))
                        .build()
        ));

        when(transactionRepository.findByDossierIdOrderByTransactionDateAsc("dos-match")).thenReturn(List.of(
                TransactionRecord.builder()
                        .id("tx-1")
                        .dossierId("dos-match")
                        .transactionDate(LocalDate.of(2026, 10, 5))
                        .direction("CREDIT")
                        .normalizedCategory("SALARY")
                        .amount(new BigDecimal("25000000.00"))
                        .isAccepted(true)
                        .build(),
                TransactionRecord.builder()
                        .id("tx-2")
                        .dossierId("dos-match")
                        .transactionDate(LocalDate.of(2026, 9, 5))
                        .direction("CREDIT")
                        .normalizedCategory("SALARY")
                        .amount(new BigDecimal("24000000.00"))
                        .isAccepted(true)
                        .build()
        ));

        CandidateMatchingResponse response = service.getCandidateMatching("dos-match");
        assertTrue(response.isMatchingReady());
        assertEquals(1, response.getMatched().size());
        assertEquals("pay-1", response.getMatched().get(0).getPayrollRecordId());
        assertEquals("tx-1", response.getMatched().get(0).getBankCreditId());
        assertEquals("EXACT_MATCH", response.getMatched().get(0).getMatchStatus());
        assertEquals(1, response.getUnmatchedPayroll().size());
        assertEquals("pay-2", response.getUnmatchedPayroll().get(0).getId());
        assertEquals(1, response.getUnmatchedBankCredits().size());
        assertEquals("tx-2", response.getUnmatchedBankCredits().get(0).getId());
    }
}
