package vn.unit.affordability.financial.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.ExportedReportResult;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.model.CalculationResult;
import vn.unit.affordability.financial.model.PolicyVersion;
import vn.unit.affordability.financial.model.ScenarioDetail;
import vn.unit.affordability.financial.repository.CalculationResultRepository;
import vn.unit.affordability.financial.repository.DebtRecordRepository;
import vn.unit.affordability.financial.repository.ExpenseRepository;
import vn.unit.affordability.financial.repository.PayrollDeductionRepository;
import vn.unit.affordability.financial.repository.PolicyVersionRepository;
import vn.unit.affordability.financial.repository.ScenarioDetailRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.ResourceConflictException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ReportServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private CalculationResultRepository calculationResultRepository;

    @Mock
    private ScenarioDetailRepository scenarioDetailRepository;

    @Mock
    private PolicyVersionRepository policyVersionRepository;

    @Mock
    private IncomeAggregationService incomeAggregationService;

    @Mock
    private ExpenseRepository expenseRepository;

    @Mock
    private DebtRecordRepository debtRecordRepository;

    @Mock
    private PayrollDeductionRepository payrollDeductionRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    private ReportService reportService;

    @BeforeEach
    void setUp() {
        ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        reportService = new ReportService(
                dossierRepository,
                calculationResultRepository,
                scenarioDetailRepository,
                policyVersionRepository,
                incomeAggregationService,
                expenseRepository,
                debtRecordRepository,
                payrollDeductionRepository,
                auditLogRepository,
                mapper
        );
    }

    @Test
    @DisplayName("Exports JSON, CSV (UTF-8 BOM), and PDF with exact SHA-256 checksum and AuditLog")
    void shouldExportJsonCsvAndPdfWithMatchingSha256() throws Exception {
        Dossier dossier = Dossier.builder()
                .id("dos-1")
                .applicationId("APP-001")
                .bankCode("VCB")
                .status("APPROVED")
                .version(2L)
                .submittedAnalysisVersion(1)
                .build();
        CalculationResult calc = CalculationResult.builder()
                .id("calc-1")
                .dossierId("dos-1")
                .analysisVersion(1)
                .policyVersionId("pol-1")
                .dossierVersion(2L)
                .status("FROZEN")
                .policyOutcome("PASS")
                .build();
        ScenarioDetail base = ScenarioDetail.builder()
                .id("sc-1")
                .calculationResultId("calc-1")
                .scenarioType("BASE")
                .adjustedIncome(new BigDecimal("30000000.00"))
                .effectiveExpense(new BigDecimal("8000000.00"))
                .existingDebtService(new BigDecimal("2000000.00"))
                .proposedLoanPayment(new BigDecimal("4000000.00"))
                .totalDebtService(new BigDecimal("6000000.00"))
                .residualRt(new BigDecimal("16000000.00"))
                .dtiQt(new BigDecimal("0.2000"))
                .policyStatus("PASS")
                .build();

        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-1"))
                .thenReturn(Optional.of(calc));
        when(policyVersionRepository.findById("pol-1"))
                .thenReturn(Optional.of(PolicyVersion.builder().id("pol-1").versionCode("POL-2026-V1").build()));
        when(scenarioDetailRepository.findByCalculationResultIdOrderByScenarioTypeAsc("calc-1"))
                .thenReturn(List.of(base));
        when(incomeAggregationService.getIncomeSummary("dos-1"))
                .thenReturn(IncomeSummaryResponse.builder()
                        .dossierId("dos-1")
                        .eligibleMonthlyIncome(new BigDecimal("30000000.00"))
                        .verifiedMonths(6)
                        .build());
        when(expenseRepository.findByDossierIdOrderByCreatedAtAsc("dos-1")).thenReturn(List.of());
        when(debtRecordRepository.findByDossierIdOrderByCreatedAtAsc("dos-1")).thenReturn(List.of());
        when(payrollDeductionRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc("dos-1")).thenReturn(List.of());
        when(auditLogRepository.findByDossierIdOrderByCreatedAtDesc("dos-1")).thenReturn(List.of());
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        ExportedReportResult json = reportService.exportReport("dos-1", "json", "OFFICIAL", "checker01", "CHECKER", "VCB");
        assertEquals("application/json; charset=UTF-8", json.getContentType());
        assertEquals(sha256(json.getContent()), json.getSha256());
        assertEquals("POL-2026-V1", json.getPolicyVersionCode());
        assertEquals(1, json.getAnalysisVersion());

        ExportedReportResult csv = reportService.exportReport("dos-1", "CSV", "OFFICIAL", "checker01", "CHECKER", "VCB");
        assertEquals("text/csv; charset=UTF-8", csv.getContentType());
        assertEquals((byte) 0xEF, csv.getContent()[0]);
        assertEquals((byte) 0xBB, csv.getContent()[1]);
        assertEquals((byte) 0xBF, csv.getContent()[2]);
        assertEquals(sha256(csv.getContent()), csv.getSha256());

        ExportedReportResult pdf = reportService.exportReport("dos-1", "pdf", "OFFICIAL", "checker01", "CHECKER", "VCB");
        assertEquals("application/pdf", pdf.getContentType());
        String pdfHeader = new String(pdf.getContent(), 0, 5, StandardCharsets.US_ASCII);
        assertEquals("%PDF-", pdfHeader);
        assertEquals(sha256(pdf.getContent()), pdf.getSha256());

        verify(auditLogRepository, atLeastOnce()).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Blocks cross-bank access with 403 and blocks OFFICIAL export when calculation is missing or STALE")
    void shouldEnforceBankIsolationAndOfficialGuards() {
        Dossier dossier = Dossier.builder()
                .id("dos-2")
                .bankCode("VCB")
                .status("DRAFT")
                .version(2L)
                .build();
        when(dossierRepository.findById("dos-2")).thenReturn(Optional.of(dossier));

        assertThrows(ForbiddenOperationException.class,
                () -> reportService.exportReport("dos-2", "JSON", "PREVIEW", "maker02", "MAKER", "ACB"));

        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-2"))
                .thenReturn(Optional.empty());
        assertThrows(BusinessValidationException.class,
                () -> reportService.exportReport("dos-2", "JSON", "OFFICIAL", "maker01", "MAKER", "VCB"));

        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-2"))
                .thenReturn(Optional.of(CalculationResult.builder()
                        .id("calc-stale")
                        .dossierId("dos-2")
                        .analysisVersion(1)
                        .dossierVersion(1L)
                        .status("VALID")
                        .build()));
        assertThrows(ResourceConflictException.class,
                () -> reportService.exportReport("dos-2", "JSON", "OFFICIAL", "maker01", "MAKER", "VCB"));
    }

    @Test
    @DisplayName("PDF renders Financial Summary, 7 scenario columns, formatted VND, and Unknown boundary for Q")
    void shouldRenderPdfWithSummarySevenColumnsAndFormattedRatio() throws Exception {
        Dossier dossier = Dossier.builder()
                .id("dos-pdf")
                .applicationId("APP-PDF-01")
                .bankCode("VCB")
                .status("APPROVED")
                .version(1L)
                .submittedAnalysisVersion(1)
                .build();
        CalculationResult calc = CalculationResult.builder()
                .id("calc-pdf")
                .dossierId("dos-pdf")
                .analysisVersion(1)
                .policyVersionId("pol-1")
                .dossierVersion(1L)
                .status("FROZEN")
                .policyOutcome("PASS")
                .build();
        ScenarioDetail base = ScenarioDetail.builder()
                .id("sc-base")
                .calculationResultId("calc-pdf")
                .scenarioType("BASE")
                .adjustedIncome(new BigDecimal("30000000.00"))
                .effectiveExpense(new BigDecimal("8000000.00"))
                .existingDebtService(new BigDecimal("2000000.00"))
                .proposedLoanPayment(new BigDecimal("4000000.00"))
                .totalDebtService(new BigDecimal("6000000.00"))
                .residualRt(new BigDecimal("16000000.00"))
                .dtiQt(new BigDecimal("0.2000"))
                .policyStatus("PASS")
                .build();
        ScenarioDetail zeroIncome = ScenarioDetail.builder()
                .id("sc-zero")
                .calculationResultId("calc-pdf")
                .scenarioType("STRESS_2")
                .adjustedIncome(BigDecimal.ZERO)
                .effectiveExpense(new BigDecimal("9000000.00"))
                .totalDebtService(new BigDecimal("6000000.00"))
                .residualRt(new BigDecimal("-15000000.00"))
                .dtiQt(new BigDecimal("0.5000"))
                .policyStatus("FAIL")
                .build();

        when(dossierRepository.findById("dos-pdf")).thenReturn(Optional.of(dossier));
        when(calculationResultRepository.findFirstByDossierIdOrderByAnalysisVersionDesc("dos-pdf"))
                .thenReturn(Optional.of(calc));
        when(policyVersionRepository.findById("pol-1"))
                .thenReturn(Optional.of(PolicyVersion.builder().id("pol-1").versionCode("POL-2026-V1").build()));
        when(scenarioDetailRepository.findByCalculationResultIdOrderByScenarioTypeAsc("calc-pdf"))
                .thenReturn(List.of(base, zeroIncome));
        when(incomeAggregationService.getIncomeSummary("dos-pdf"))
                .thenReturn(IncomeSummaryResponse.builder()
                        .dossierId("dos-pdf")
                        .eligibleMonthlyIncome(new BigDecimal("30000000.00"))
                        .verifiedMonths(6)
                        .build());
        when(expenseRepository.findByDossierIdOrderByCreatedAtAsc("dos-pdf")).thenReturn(List.of());
        when(debtRecordRepository.findByDossierIdOrderByCreatedAtAsc("dos-pdf")).thenReturn(List.of());
        when(payrollDeductionRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc("dos-pdf")).thenReturn(List.of());
        when(auditLogRepository.findByDossierIdOrderByCreatedAtDesc("dos-pdf")).thenReturn(List.of());
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        ExportedReportResult pdf = reportService.exportReport("dos-pdf", "PDF", "OFFICIAL", "checker01", "CHECKER", "VCB");
        String rawText;
        try (PdfReader reader = new PdfReader(pdf.getContent())) {
            rawText = new PdfTextExtractor(reader).getTextFromPage(1);
        }
        String text = rawText.replaceAll("\\s+", " ");

        assertTrue(text.contains("Verified Months: 6 months"));
        assertTrue(text.contains("Monthly Expenses: 0 VND"));
        assertTrue(text.contains("Monthly Debt Payments: 0 VND"));
        assertTrue(text.contains("Payroll Deductions: 0 VND"));
        assertTrue(text.contains("Effective Expense"));
        assertTrue(text.contains("Total Debt Service"));
        assertTrue(text.contains("8,000,000 VND"));
        assertTrue(text.contains("6,000,000 VND"));
        assertTrue(text.contains("20%"));
        assertFalse(text.contains("0.2000"));
        assertTrue(text.contains("Unknown"));
    }

    private String sha256(byte[] bytes) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }
}
