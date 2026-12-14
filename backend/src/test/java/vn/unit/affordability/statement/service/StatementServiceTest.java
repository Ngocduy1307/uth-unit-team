package vn.unit.affordability.statement.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.statement.client.DataAiClient;
import vn.unit.affordability.statement.client.DataAiTransactionItem;
import vn.unit.affordability.statement.dto.NormalizeStatementRequest;
import vn.unit.affordability.statement.dto.RawTransactionInput;
import vn.unit.affordability.statement.dto.StatementNormalizationResponse;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;
import vn.unit.affordability.statement.dto.UpdateTransactionRequest;
import vn.unit.affordability.statement.model.StatementAccount;
import vn.unit.affordability.statement.model.StatementNormalizationRun;
import vn.unit.affordability.statement.model.TransactionRecord;
import vn.unit.affordability.statement.repository.StatementAccountRepository;
import vn.unit.affordability.statement.repository.StatementNormalizationRunRepository;
import vn.unit.affordability.statement.repository.TransactionRecordRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StatementServiceTest {

    @Mock
    private StatementAccountRepository accountRepository;

    @Mock
    private TransactionRecordRepository transactionRepository;

    @Mock
    private StatementNormalizationRunRepository normalizationRunRepository;

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private DataAiClient dataAiClient;

    private StatementService statementService;

    @BeforeEach
    void setUp() {
        statementService = new StatementService(
                accountRepository,
                transactionRepository,
                normalizationRunRepository,
                dossierRepository,
                auditLogRepository,
                dataAiClient
        );
    }

    @Test
    @DisplayName("Should normalize dates, amounts, descriptions, categories, duplicates, anomalies and 6-month continuity")
    void shouldNormalizeSixMonthDirectTransactions() {
        Dossier dossier = Dossier.builder()
                .id("dossier-1")
                .applicationId("DEMO-CASE-001")
                .applicantName("Nguyen Van An")
                .bankCode("VCB")
                .build();

        StatementAccount account = StatementAccount.builder()
                .id("acc-1")
                .dossierId("dossier-1")
                .build();

        List<RawTransactionInput> inputs = List.of(
                RawTransactionInput.builder()
                        .transactionDate("05/01/2026")
                        .amount(new BigDecimal("25000000"))
                        .description("  CTY   ABC   TRA   LUONG  T01/2026 ")
                        .build(),
                RawTransactionInput.builder()
                        .transactionDate("05/01/2026")
                        .amount(new BigDecimal("25000000"))
                        .description("CTY ABC TRA LUONG T01/2026")
                        .build(),
                RawTransactionInput.builder()
                        .transactionDate("2026-02-05")
                        .amount(new BigDecimal("25000000"))
                        .description("CTY ABC TRA LUONG T02/2026")
                        .build(),
                RawTransactionInput.builder()
                        .transactionDate("2026-03-05")
                        .amount(new BigDecimal("5000000"))
                        .direction("CREDIT")
                        .description("THUONG DOANH SO Q1")
                        .build(),
                RawTransactionInput.builder()
                        .transactionDate("2026-04-05")
                        .amount(new BigDecimal("-3500000"))
                        .description("THANH TOAN THE TIN DUNG FE CREDIT")
                        .build(),
                RawTransactionInput.builder()
                        .transactionDate("2026-05-05")
                        .amount(new BigDecimal("-2000000"))
                        .description("CHUYEN KHOAN NOI BO SANG TK TIET KIEM")
                        .build(),
                RawTransactionInput.builder()
                        .transactionDate("2026-06-05")
                        .amount(new BigDecimal("600000000"))
                        .direction("CREDIT")
                        .description("BAN TAI SAN CA NHAN")
                        .build()
        );

        NormalizeStatementRequest request = NormalizeStatementRequest.builder()
                .transactions(inputs)
                .build();

        when(dossierRepository.findById("dossier-1")).thenReturn(Optional.of(dossier));
        when(accountRepository.findByDossierId("dossier-1")).thenReturn(List.of(account));
        when(transactionRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(normalizationRunRepository.save(any(StatementNormalizationRun.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        StatementNormalizationResponse response = statementService.normalizeDossierStatements(
                "dossier-1", request, "maker01", "MAKER");

        assertEquals(7, response.getTotalTransactions());
        assertEquals("MANUAL", response.getSourceSystem());
        assertEquals(2, response.getDuplicateCount());
        assertEquals(1, response.getAnomalyCount());
        assertEquals(6, response.getMonthsCovered());
        assertTrue(response.isHasSixMonthContinuity());

        List<TransactionRecordResponse> txs = response.getTransactions();
        assertEquals("MANUAL", txs.get(0).getSource());
        assertEquals("SALARY", txs.get(0).getNormalizedCategory());
        assertEquals("CTY ABC TRA LUONG T01/2026", txs.get(0).getNormalizedDescription());
        assertTrue(txs.get(0).getIsDuplicate());
        assertTrue(txs.get(1).getIsDuplicate());
        assertEquals(txs.get(0).getDuplicateGroupId(), txs.get(1).getDuplicateGroupId());

        assertEquals("OTHER_INCOME", txs.get(3).getNormalizedCategory());
        assertEquals("DEBT_REPAYMENT", txs.get(4).getNormalizedCategory());
        assertEquals("DEBIT", txs.get(4).getDirection());
        assertEquals(new BigDecimal("3500000.00"), txs.get(4).getAmount());

        assertEquals("INTERNAL_TRANSFER", txs.get(5).getNormalizedCategory());
        assertTrue(txs.get(6).getIsAnomaly());

        verify(auditLogRepository).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Should fetch transactions from DATA_AI client when fetchFromDataAi is true")
    void shouldFetchAndNormalizeFromDataAi() {
        Dossier dossier = Dossier.builder()
                .id("dossier-1")
                .applicationId("b2000000-0000-4000-8000-000000000001")
                .applicantName("Nguyen Van An")
                .bankCode("DEMO-BANK")
                .build();

        StatementAccount account = StatementAccount.builder()
                .id("acc-1")
                .dossierId("dossier-1")
                .build();

        DataAiTransactionItem aiItem = DataAiTransactionItem.builder()
                .id("ai-tx-1")
                .transactionDate("2026-05-10")
                .amountVnd(new BigDecimal("22000000"))
                .direction("CREDIT")
                .description("TRA LUONG THANG 5")
                .category("SALARY_CANDIDATE")
                .classificationConfidence(new BigDecimal("95.5"))
                .sourcePage(1)
                .sourceRow(3)
                .build();

        NormalizeStatementRequest request = NormalizeStatementRequest.builder()
                .fetchFromDataAi(true)
                .build();

        when(dossierRepository.findById("dossier-1")).thenReturn(Optional.of(dossier));
        when(accountRepository.findByDossierId("dossier-1")).thenReturn(List.of(account));
        when(dataAiClient.fetchCaseTransactions(
                "b2000000-0000-4000-8000-000000000001", "maker01", "MAKER", "DEMO-BANK"))
                .thenReturn(List.of(aiItem));
        when(transactionRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(normalizationRunRepository.save(any(StatementNormalizationRun.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        StatementNormalizationResponse response = statementService.normalizeDossierStatements(
                "dossier-1", request, "maker01", "MAKER");

        assertEquals("DATA_AI", response.getSourceSystem());
        assertEquals(1, response.getTotalTransactions());
        assertFalse(response.isHasSixMonthContinuity());
        assertEquals("SALARY", response.getTransactions().get(0).getNormalizedCategory());
        assertEquals("ai-tx-1", response.getTransactions().get(0).getExternalTransactionId());
    }

    @Test
    @DisplayName("Should update transaction normalized category and record audit log")
    void shouldUpdateTransactionNormalizedFields() {
        TransactionRecord record = TransactionRecord.builder()
                .id("tx-1")
                .dossierId("dossier-1")
                .transactionDate(LocalDate.of(2026, 5, 5))
                .amount(new BigDecimal("10000000.00"))
                .direction("CREDIT")
                .description("CHUYEN KHOAN")
                .normalizedCategory("OTHER_INCOME")
                .isAccepted(true)
                .build();

        UpdateTransactionRequest request = UpdateTransactionRequest.builder()
                .normalizedCategory("SALARY")
                .isAccepted(true)
                .adjustmentReason("Xac nhan luong bo sung")
                .build();

        when(transactionRepository.findById("tx-1")).thenReturn(Optional.of(record));
        when(transactionRepository.save(any(TransactionRecord.class))).thenAnswer(inv -> inv.getArgument(0));

        TransactionRecordResponse response = statementService.updateTransaction("tx-1", request, "maker01");

        assertEquals("SALARY", response.getNormalizedCategory());
        assertEquals("SALARY_CANDIDATE", response.getClassification());
        assertTrue(response.getIsRecurringSalary());
        assertNotNull(response.getNormalizedAt());
        verify(auditLogRepository).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Should throw BusinessValidationException on unsupported date format")
    void shouldRejectInvalidDateFormat() {
        assertThrows(BusinessValidationException.class,
                () -> statementService.parseFlexibleDate("2026.99.99"));
    }

    @Test
    @DisplayName("Should reject zero transaction amount and blank manual description")
    void shouldRejectZeroAmountAndBlankManualDescription() {
        assertThrows(BusinessValidationException.class,
                () -> statementService.normalizeAmountAndDirection(BigDecimal.ZERO, "CREDIT"));

        Dossier dossier = Dossier.builder().id("dos-val").status("DRAFT").build();
        StatementAccount acc = StatementAccount.builder().id("acc-val").dossierId("dos-val").build();
        when(dossierRepository.findById("dos-val")).thenReturn(Optional.of(dossier));
        when(accountRepository.findByDossierId("dos-val")).thenReturn(List.of(acc));

        NormalizeStatementRequest badManual = NormalizeStatementRequest.builder()
                .source("MANUAL")
                .transactions(List.of(
                        RawTransactionInput.builder()
                                .transactionDate("2026-11-05")
                                .amount(BigDecimal.ZERO)
                                .direction("CREDIT")
                                .description("")
                                .build()
                ))
                .build();

        assertThrows(BusinessValidationException.class,
                () -> statementService.normalizeDossierStatements("dos-val", badManual, "maker01", "MAKER"));
    }
}
