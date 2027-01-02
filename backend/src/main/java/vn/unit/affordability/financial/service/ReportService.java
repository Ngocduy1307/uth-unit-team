package vn.unit.affordability.financial.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.lowagie.text.Document;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.AffordabilityReportPayload;
import vn.unit.affordability.financial.dto.ExportedReportResult;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.ScenarioDetailResponse;
import vn.unit.affordability.financial.model.CalculationResult;
import vn.unit.affordability.financial.model.DebtRecord;
import vn.unit.affordability.financial.model.Expense;
import vn.unit.affordability.financial.model.PayrollDeduction;
import vn.unit.affordability.financial.model.PolicyVersion;
import vn.unit.affordability.financial.model.ScenarioDetail;
import vn.unit.affordability.financial.repository.CalculationResultRepository;
import vn.unit.affordability.financial.repository.DebtRecordRepository;
import vn.unit.affordability.financial.repository.ExpenseRepository;
import vn.unit.affordability.financial.repository.PayrollDeductionRepository;
import vn.unit.affordability.financial.repository.PolicyVersionRepository;
import vn.unit.affordability.financial.repository.ScenarioDetailRepository;
import vn.unit.affordability.shared.audit.dto.AuditLogResponse;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ReportService {

    private static final Set<String> ALLOWED_FORMATS = Set.of("JSON", "CSV", "PDF");
    private static final Set<String> ALLOWED_MODES = Set.of("PREVIEW", "OFFICIAL");
    private static final byte[] UTF8_BOM = new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF};

    private final DossierRepository dossierRepository;
    private final CalculationResultRepository calculationResultRepository;
    private final ScenarioDetailRepository scenarioDetailRepository;
    private final PolicyVersionRepository policyVersionRepository;
    private final IncomeAggregationService incomeAggregationService;
    private final ExpenseRepository expenseRepository;
    private final DebtRecordRepository debtRecordRepository;
    private final PayrollDeductionRepository payrollDeductionRepository;
    private final AuditLogRepository auditLogRepository;
    private final ObjectMapper objectMapper;

    @Transactional
    public ExportedReportResult exportReport(
            String dossierId,
            String format,
            String mode,
            String actorId,
            String actorRoles,
            String actorBankId) {
        String normalizedFormat = normalizeFormat(format);
        String normalizedMode = normalizeMode(mode);

        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);

        CalculationResult latestCalc = calculationResultRepository
                .findFirstByDossierIdOrderByAnalysisVersionDesc(dossierId)
                .orElse(null);

        if ("OFFICIAL".equals(normalizedMode)) {
            validateOfficialEligibility(dossier, latestCalc);
        }

        PolicyVersion policy = latestCalc != null && latestCalc.getPolicyVersionId() != null
                ? policyVersionRepository.findById(latestCalc.getPolicyVersionId()).orElse(null)
                : policyVersionRepository.findFirstByIsActiveTrueOrderByCreatedAtDesc().orElse(null);
        String policyVersionCode = policy != null ? policy.getVersionCode() : "UNKNOWN";

        List<ScenarioDetailResponse> scenarios = latestCalc != null
                ? scenarioDetailRepository.findByCalculationResultIdOrderByScenarioTypeAsc(latestCalc.getId())
                        .stream()
                        .map(this::toScenarioResponse)
                        .toList()
                : List.of();

        IncomeSummaryResponse incomeSummary = incomeAggregationService.getIncomeSummary(dossierId);
        BigDecimal totalExpenses = sumExpenses(dossierId);
        BigDecimal totalDebtPayments = sumActiveDebts(dossierId);
        BigDecimal totalDeductions = sumPayrollDeductions(dossierId);
        BigDecimal totalObligations = totalExpenses.add(totalDebtPayments).add(totalDeductions)
                .setScale(2, RoundingMode.HALF_UP);

        List<AuditLogResponse> auditLogs = auditLogRepository.findByDossierIdOrderByCreatedAtDesc(dossierId)
                .stream()
                .map(this::toAuditResponse)
                .toList();

        Integer analysisVersion = latestCalc != null ? latestCalc.getAnalysisVersion() : null;
        AffordabilityReportPayload payload = AffordabilityReportPayload.builder()
                .reportId(UUID.randomUUID().toString())
                .mode(normalizedMode)
                .format(normalizedFormat)
                .generatedAt(OffsetDateTime.now())
                .dossierId(dossier.getId())
                .applicationId(dossier.getApplicationId())
                .dossierStatus(dossier.getStatus())
                .bankCode(dossier.getBankCode())
                .dossierVersion(dossier.getVersion())
                .submittedAnalysisVersion(dossier.getSubmittedAnalysisVersion())
                .frozenAt(dossier.getFrozenAt())
                .policyVersionCode(policyVersionCode)
                .analysisVersion(analysisVersion)
                .calculationStatus(latestCalc != null ? latestCalc.getStatus() : "NOT_CALCULATED")
                .policyOutcome(latestCalc != null ? latestCalc.getPolicyOutcome() : "PENDING")
                .eligibleMonthlyIncome(incomeSummary != null ? incomeSummary.getEligibleMonthlyIncome() : BigDecimal.ZERO)
                .verifiedMonths(incomeSummary != null ? incomeSummary.getVerifiedMonths() : 0)
                .totalMonthlyExpenses(totalExpenses)
                .totalMonthlyDebtPayments(totalDebtPayments)
                .totalPayrollDeductions(totalDeductions)
                .totalMonthlyObligations(totalObligations)
                .scenarios(scenarios)
                .auditLogs(auditLogs)
                .build();

        byte[] content;
        String contentType;
        String extension;
        switch (normalizedFormat) {
            case "CSV" -> {
                content = renderCsv(payload);
                contentType = "text/csv; charset=UTF-8";
                extension = "csv";
            }
            case "PDF" -> {
                content = renderPdf(payload);
                contentType = "application/pdf";
                extension = "pdf";
            }
            default -> {
                content = renderJson(payload);
                contentType = "application/json; charset=UTF-8";
                extension = "json";
            }
        }

        String sha256 = computeSha256(content);
        String safeAppId = (dossier.getApplicationId() != null ? dossier.getApplicationId() : dossier.getId())
                .replaceAll("[^a-zA-Z0-9._-]", "_");
        String versionTag = analysisVersion != null ? "v" + analysisVersion : "preview";
        String fileName = "report_" + safeAppId + "_" + versionTag + "." + extension;

        recordExportAudit(dossierId, normalizedFormat, normalizedMode, sha256, policyVersionCode, analysisVersion,
                actorId, resolvePrimaryRole(actorRoles));

        return ExportedReportResult.builder()
                .content(content)
                .contentType(contentType)
                .fileName(fileName)
                .sha256(sha256)
                .policyVersionCode(policyVersionCode)
                .analysisVersion(analysisVersion)
                .build();
    }

    private Dossier requireAuthorizedDossier(String dossierId, String actorRoles, String actorBankId) {
        Dossier dossier = dossierRepository.findById(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + dossierId));

        if (actorBankId != null && !actorBankId.isBlank() && !hasRole(actorRoles, "ADMIN")) {
            String dossierBank = dossier.getBankCode();
            if (dossierBank != null && !dossierBank.isBlank()
                    && !dossierBank.equalsIgnoreCase(actorBankId.trim())) {
                throw new ForbiddenOperationException("Access denied for dossier belonging to another bank");
            }
        }
        return dossier;
    }

    private void validateOfficialEligibility(Dossier dossier, CalculationResult latestCalc) {
        if (latestCalc == null || "FAILED".equalsIgnoreCase(latestCalc.getStatus())) {
            throw new BusinessValidationException(
                    "Cannot export OFFICIAL report: no valid calculation snapshot found");
        }
        Long currentVersion = dossier.getVersion() != null ? dossier.getVersion() : 0L;
        if ("STALE".equalsIgnoreCase(latestCalc.getStatus())
                || !Objects.equals(latestCalc.getDossierVersion(), currentVersion)) {
            throw new ResourceConflictException(
                    "Cannot export OFFICIAL report: calculation snapshot is STALE for current dossier version");
        }
    }

    private byte[] renderJson(AffordabilityReportPayload payload) {
        try {
            ObjectMapper mapper = objectMapper.copy()
                    .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
            return mapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(payload);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to serialize JSON report: " + ex.getMessage(), ex);
        }
    }

    private byte[] renderCsv(AffordabilityReportPayload p) {
        StringBuilder sb = new StringBuilder();
        sb.append("Report Metadata,Value\n");
        sb.append("Report ID,").append(csvEscape(p.getReportId())).append('\n');
        sb.append("Mode,").append(csvEscape(p.getMode())).append('\n');
        sb.append("Dossier ID,").append(csvEscape(p.getDossierId())).append('\n');
        sb.append("Application ID,").append(csvEscape(p.getApplicationId())).append('\n');
        sb.append("Dossier Status,").append(csvEscape(p.getDossierStatus())).append('\n');
        sb.append("Dossier Version,").append(p.getDossierVersion()).append('\n');
        sb.append("Policy Version,").append(csvEscape(p.getPolicyVersionCode())).append('\n');
        sb.append("Analysis Version,").append(p.getAnalysisVersion() != null ? p.getAnalysisVersion() : "N/A").append('\n');
        sb.append("Policy Outcome,").append(csvEscape(p.getPolicyOutcome())).append('\n');
        sb.append("Eligible Monthly Income,").append(p.getEligibleMonthlyIncome()).append('\n');
        sb.append("Total Monthly Obligations,").append(p.getTotalMonthlyObligations()).append('\n');
        sb.append('\n');
        sb.append("Scenario,Adjusted Income,Effective Expense,Existing Debt,Proposed Payment,Total Debt,Residual Rt,DTI Qt,Policy Status\n");
        for (ScenarioDetailResponse s : p.getScenarios()) {
            sb.append(csvEscape(s.getScenarioType())).append(',')
                    .append(s.getAdjustedIncome()).append(',')
                    .append(s.getEffectiveExpense()).append(',')
                    .append(s.getExistingDebtService()).append(',')
                    .append(s.getProposedLoanPayment()).append(',')
                    .append(s.getTotalDebtService()).append(',')
                    .append(s.getResidualRt()).append(',')
                    .append(s.getDtiQt()).append(',')
                    .append(csvEscape(s.getPolicyStatus())).append('\n');
        }
        sb.append('\n');
        sb.append("Audit Action,Actor ID,Actor Role,Old Value,New Value,Timestamp\n");
        for (AuditLogResponse log : p.getAuditLogs()) {
            sb.append(csvEscape(log.getAction())).append(',')
                    .append(csvEscape(log.getActorId())).append(',')
                    .append(csvEscape(log.getActorRole())).append(',')
                    .append(csvEscape(log.getOldValue())).append(',')
                    .append(csvEscape(log.getNewValue())).append(',')
                    .append(log.getCreatedAt() != null ? log.getCreatedAt() : "").append('\n');
        }

        byte[] bodyBytes = sb.toString().getBytes(StandardCharsets.UTF_8);
        byte[] result = new byte[UTF8_BOM.length + bodyBytes.length];
        System.arraycopy(UTF8_BOM, 0, result, 0, UTF8_BOM.length);
        System.arraycopy(bodyBytes, 0, result, UTF8_BOM.length, bodyBytes.length);
        return result;
    }

    private byte[] renderPdf(AffordabilityReportPayload p) {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Document doc = new Document(PageSize.A4, 36, 36, 36, 36);
            PdfWriter.getInstance(doc, out);
            doc.open();

            Font titleFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 15, new Color(22, 58, 112));
            Font sectionFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 11, new Color(22, 58, 112));
            Font textFont = FontFactory.getFont(FontFactory.HELVETICA, 9, Color.DARK_GRAY);
            Font headerFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, Color.WHITE);

            Paragraph title = new Paragraph("FinSight AI - Affordability Assessment Report (" + p.getMode() + ")", titleFont);
            title.setSpacingAfter(8f);
            doc.add(title);

            doc.add(new Paragraph("Dossier ID: " + p.getDossierId() + " | Application ID: " + safeStr(p.getApplicationId()), textFont));
            doc.add(new Paragraph("Status: " + safeStr(p.getDossierStatus())
                    + " | Dossier Version: " + p.getDossierVersion()
                    + " | Policy Version: " + safeStr(p.getPolicyVersionCode())
                    + " | Analysis Version: " + (p.getAnalysisVersion() != null ? "v" + p.getAnalysisVersion() : "N/A"), textFont));
            doc.add(new Paragraph("Outcome: " + safeStr(p.getPolicyOutcome())
                    + " | Eligible Income: " + formatPdfMoney(p.getEligibleMonthlyIncome())
                    + " | Obligations: " + formatPdfMoney(p.getTotalMonthlyObligations()), textFont));
            doc.add(new Paragraph("Verified Months: " + (p.getVerifiedMonths() != null ? p.getVerifiedMonths() + " months" : "Unknown")
                    + " | Monthly Expenses: " + formatPdfMoney(p.getTotalMonthlyExpenses()), textFont));
            doc.add(new Paragraph("Monthly Debt Payments: " + formatPdfMoney(p.getTotalMonthlyDebtPayments())
                    + " | Payroll Deductions: " + formatPdfMoney(p.getTotalPayrollDeductions()), textFont));

            Paragraph secScenarios = new Paragraph("Scenario Analysis (BASE / STRESS_1 / STRESS_2)", sectionFont);
            secScenarios.setSpacingBefore(12f);
            secScenarios.setSpacingAfter(6f);
            doc.add(secScenarios);

            PdfPTable scenarioTable = new PdfPTable(7);
            scenarioTable.setWidthPercentage(100);
            scenarioTable.setWidths(new float[]{1.1f, 1.5f, 1.5f, 1.5f, 1.5f, 0.9f, 0.9f});
            for (String h : List.of(
                    "Scenario",
                    "Adjusted Income",
                    "Effective Expense",
                    "Total Debt Service",
                    "Residual (Rt)",
                    "DTI (Qt)",
                    "Status")) {
                PdfPCell cell = new PdfPCell(new Phrase(h, headerFont));
                cell.setBackgroundColor(new Color(22, 58, 112));
                cell.setPadding(5f);
                scenarioTable.addCell(cell);
            }
            for (ScenarioDetailResponse s : p.getScenarios()) {
                scenarioTable.addCell(new Phrase(safeStr(s.getScenarioType()), textFont));
                scenarioTable.addCell(new Phrase(formatPdfMoney(s.getAdjustedIncome()), textFont));
                scenarioTable.addCell(new Phrase(formatPdfMoney(s.getEffectiveExpense()), textFont));
                scenarioTable.addCell(new Phrase(formatPdfMoney(s.getTotalDebtService()), textFont));
                scenarioTable.addCell(new Phrase(formatPdfMoney(s.getResidualRt()), textFont));
                scenarioTable.addCell(new Phrase(formatPdfRatio(s), textFont));
                String status = (s.getPolicyStatus() != null && !s.getPolicyStatus().isBlank())
                        ? s.getPolicyStatus()
                        : "Unknown";
                scenarioTable.addCell(new Phrase(status, textFont));
            }
            doc.add(scenarioTable);

            Paragraph secAudit = new Paragraph("Audit Trail Summary", sectionFont);
            secAudit.setSpacingBefore(12f);
            secAudit.setSpacingAfter(6f);
            doc.add(secAudit);

            PdfPTable auditTable = new PdfPTable(4);
            auditTable.setWidthPercentage(100);
            for (String h : List.of("Action", "Actor", "Role", "Timestamp")) {
                PdfPCell cell = new PdfPCell(new Phrase(h, headerFont));
                cell.setBackgroundColor(new Color(22, 58, 112));
                cell.setPadding(5f);
                auditTable.addCell(cell);
            }
            for (AuditLogResponse log : p.getAuditLogs()) {
                auditTable.addCell(new Phrase(safeStr(log.getAction()), textFont));
                auditTable.addCell(new Phrase(safeStr(log.getActorId()), textFont));
                auditTable.addCell(new Phrase(safeStr(log.getActorRole()), textFont));
                auditTable.addCell(new Phrase(log.getCreatedAt() != null ? log.getCreatedAt().toString() : "", textFont));
            }
            doc.add(auditTable);

            doc.close();
            return out.toByteArray();
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to generate PDF report: " + ex.getMessage(), ex);
        }
    }

    private String csvEscape(String value) {
        if (value == null) {
            return "";
        }
        String escaped = value.replace("\"", "\"\"");
        if (escaped.contains(",") || escaped.contains("\"") || escaped.contains("\n") || escaped.contains("\r")) {
            return "\"" + escaped + "\"";
        }
        return escaped;
    }

    private String safeStr(String value) {
        return value != null ? value : "";
    }

    String formatPdfMoney(BigDecimal val) {
        if (val == null) {
            return "Unknown";
        }
        DecimalFormat formatter = new DecimalFormat("#,##0", DecimalFormatSymbols.getInstance(Locale.US));
        return formatter.format(val.setScale(0, RoundingMode.HALF_UP)) + " VND";
    }

    String formatPdfRatio(ScenarioDetailResponse scenario) {
        if (scenario == null
                || scenario.getAdjustedIncome() == null
                || scenario.getAdjustedIncome().compareTo(BigDecimal.ZERO) <= 0
                || scenario.getDtiQt() == null) {
            return "Unknown";
        }
        BigDecimal percent = scenario.getDtiQt()
                .multiply(BigDecimal.valueOf(100))
                .setScale(2, RoundingMode.HALF_UP)
                .stripTrailingZeros();
        return percent.toPlainString() + "%";
    }

    private BigDecimal sumExpenses(String dossierId) {
        return expenseRepository.findByDossierIdOrderByCreatedAtAsc(dossierId).stream()
                .map(Expense::getMonthlyEquivalent)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal sumActiveDebts(String dossierId) {
        return debtRecordRepository.findByDossierIdOrderByCreatedAtAsc(dossierId).stream()
                .filter(d -> !"PAID_OFF".equalsIgnoreCase(d.getStatus()))
                .map(DebtRecord::getMonthlyPayment)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal sumPayrollDeductions(String dossierId) {
        return payrollDeductionRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc(dossierId).stream()
                .map(PayrollDeduction::getAmount)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private String normalizeFormat(String format) {
        String normalized = (format == null || format.isBlank())
                ? "JSON"
                : format.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_FORMATS.contains(normalized)) {
            throw new BusinessValidationException("Unsupported report format: " + format + ". Allowed: JSON, CSV, PDF");
        }
        return normalized;
    }

    private String normalizeMode(String mode) {
        String normalized = (mode == null || mode.isBlank())
                ? "PREVIEW"
                : mode.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_MODES.contains(normalized)) {
            throw new BusinessValidationException("Unsupported report mode: " + mode + ". Allowed: PREVIEW, OFFICIAL");
        }
        return normalized;
    }

    private String computeSha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm not available", ex);
        }
    }

    private void recordExportAudit(
            String dossierId,
            String format,
            String mode,
            String sha256,
            String policyVersionCode,
            Integer analysisVersion,
            String actorId,
            String actorRole) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName("REPORT_EXPORT")
                .entityId(dossierId)
                .action("EXPORT")
                .fieldName(format)
                .oldValue(mode)
                .newValue("sha256=" + sha256 + ";policy=" + policyVersionCode
                        + ";analysis=" + (analysisVersion != null ? "v" + analysisVersion : "none"))
                .actorId(actorId)
                .actorRole(actorRole)
                .reason("Exported " + mode + " " + format + " report")
                .build();
        auditLogRepository.save(log);
    }

    private boolean hasRole(String actorRoles, String targetRole) {
        if (actorRoles == null || actorRoles.isBlank()) {
            return false;
        }
        for (String role : actorRoles.split(",")) {
            String normalized = role.trim().toUpperCase(Locale.ROOT);
            if (normalized.startsWith("ROLE_")) {
                normalized = normalized.substring(5);
            }
            if (targetRole.equals(normalized)) {
                return true;
            }
        }
        return false;
    }

    private String resolvePrimaryRole(String actorRoles) {
        if (hasRole(actorRoles, "ADMIN")) {
            return "ADMIN";
        }
        if (hasRole(actorRoles, "CHECKER")) {
            return "CHECKER";
        }
        return "MAKER";
    }

    private ScenarioDetailResponse toScenarioResponse(ScenarioDetail s) {
        return ScenarioDetailResponse.builder()
                .id(s.getId())
                .scenarioType(s.getScenarioType())
                .adjustedIncome(s.getAdjustedIncome())
                .effectiveExpense(s.getEffectiveExpense())
                .existingDebtService(s.getExistingDebtService())
                .proposedLoanPayment(s.getProposedLoanPayment())
                .totalDebtService(s.getTotalDebtService())
                .residualRt(s.getResidualRt())
                .dtiQt(s.getDtiQt())
                .policyStatus(s.getPolicyStatus())
                .build();
    }

    private AuditLogResponse toAuditResponse(AuditLog log) {
        return AuditLogResponse.builder()
                .id(log.getId())
                .dossierId(log.getDossierId())
                .entityName(log.getEntityName())
                .entityId(log.getEntityId())
                .action(log.getAction())
                .fieldName(log.getFieldName())
                .oldValue(log.getOldValue())
                .newValue(log.getNewValue())
                .actorId(log.getActorId())
                .actorRole(log.getActorRole())
                .reason(log.getReason())
                .createdAt(log.getCreatedAt())
                .build();
    }
}
