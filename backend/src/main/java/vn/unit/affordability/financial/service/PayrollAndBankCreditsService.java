package vn.unit.affordability.financial.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.BankCreditsResponse;
import vn.unit.affordability.financial.dto.CandidateMatchingResponse;
import vn.unit.affordability.financial.dto.CreatePayrollRequest;
import vn.unit.affordability.financial.dto.IncomeReconciliationResponse;
import vn.unit.affordability.financial.dto.MatchedIncomePairResponse;
import vn.unit.affordability.financial.dto.PayrollRecordResponse;
import vn.unit.affordability.financial.model.PayrollRecord;
import vn.unit.affordability.financial.repository.PayrollRecordRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;
import vn.unit.affordability.statement.model.TransactionRecord;
import vn.unit.affordability.statement.repository.TransactionRecordRepository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PayrollAndBankCreditsService {

    private static final Set<String> INCOME_CREDIT_CATEGORIES = Set.of("SALARY", "OTHER_INCOME");

    private final DossierRepository dossierRepository;
    private final PayrollRecordRepository payrollRecordRepository;
    private final TransactionRecordRepository transactionRepository;
    private final AuditLogRepository auditLogRepository;

    public List<PayrollRecordResponse> getPayrollRecords(String dossierId) {
        requireDossier(dossierId);
        return payrollRecordRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc(dossierId)
                .stream()
                .map(this::toPayrollResponse)
                .toList();
    }

    @Transactional
    public PayrollRecordResponse createPayrollRecord(String dossierId, CreatePayrollRequest request, String actorId) {
        Dossier dossier = requireDossier(dossierId);
        requireEditableDossier(dossier);

        String source = (request.getSource() != null && !request.getSource().isBlank())
                ? request.getSource().trim().toUpperCase(Locale.ROOT)
                : "MANUAL";

        PayrollRecord entity = PayrollRecord.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .employerName(request.getEmployerName().trim())
                .payPeriod(request.getPayPeriod().trim())
                .payDate(request.getPayDate())
                .grossSalary(scaleAmount(request.getGrossSalary()))
                .netSalary(scaleAmountRequired(request.getNetSalary()))
                .allowances(request.getAllowances() != null
                        ? scaleAmountRequired(request.getAllowances())
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP))
                .deductions(request.getDeductions() != null
                        ? scaleAmountRequired(request.getDeductions())
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP))
                .currency("VND")
                .source(source)
                .evidenceId(request.getEvidenceId() != null && !request.getEvidenceId().isBlank()
                        ? request.getEvidenceId().trim()
                        : null)
                .notes(request.getNotes() != null && !request.getNotes().isBlank()
                        ? request.getNotes().trim()
                        : null)
                .createdBy(actorId)
                .build();

        PayrollRecord saved = payrollRecordRepository.save(entity);
        recordAudit(
                dossierId,
                saved.getId(),
                "CREATE",
                null,
                "payPeriod=" + saved.getPayPeriod() + ",netSalary=" + saved.getNetSalary(),
                actorId,
                "Maker added payroll record"
        );
        return toPayrollResponse(saved);
    }

    public BankCreditsResponse getBankCredits(String dossierId, String month, String category) {
        requireDossier(dossierId);
        YearMonth filterMonth = parseOptionalMonth(month);
        String normalizedCategory = normalizeOptionalCategory(category);

        List<TransactionRecord> rawRecords = transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId);
        List<TransactionRecord> deduplicatedCredits = filterAndDeduplicateCredits(rawRecords, filterMonth, normalizedCategory);

        BigDecimal totalAmount = deduplicatedCredits.stream()
                .map(this::effectiveAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);

        List<TransactionRecordResponse> responses = deduplicatedCredits.stream()
                .map(this::toTransactionResponse)
                .toList();

        return BankCreditsResponse.builder()
                .dossierId(dossierId)
                .month(filterMonth != null ? filterMonth.toString() : null)
                .category(normalizedCategory)
                .totalCount(responses.size())
                .totalAmount(totalAmount)
                .credits(responses)
                .build();
    }

    public IncomeReconciliationResponse getReconciliation(String dossierId) {
        Dossier dossier = requireDossier(dossierId);
        List<PayrollRecordResponse> payrollResponses = getPayrollRecords(dossierId);
        BankCreditsResponse bankCreditsResponse = getBankCredits(dossierId, null, null);

        BigDecimal totalPayroll = payrollResponses.stream()
                .map(PayrollRecordResponse::getNetSalary)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);

        long distinctPayrollPeriods = payrollResponses.stream()
                .map(PayrollRecordResponse::getPayPeriod)
                .distinct()
                .count();
        BigDecimal avgPayroll = distinctPayrollPeriods > 0
                ? totalPayroll.divide(BigDecimal.valueOf(distinctPayrollPeriods), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

        long distinctCreditMonths = bankCreditsResponse.getCredits().stream()
                .filter(tx -> tx.getTransactionDate() != null)
                .map(tx -> YearMonth.from(tx.getTransactionDate()))
                .distinct()
                .count();
        BigDecimal avgBankCredits = distinctCreditMonths > 0
                ? bankCreditsResponse.getTotalAmount().divide(BigDecimal.valueOf(distinctCreditMonths), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

        boolean matchingReady = !payrollResponses.isEmpty() && bankCreditsResponse.getTotalCount() > 0;

        return IncomeReconciliationResponse.builder()
                .dossierId(dossierId)
                .declaredMonthlyIncome(dossier.getDeclaredMonthlyIncome())
                .payrollCount(payrollResponses.size())
                .totalPayrollNetAmount(totalPayroll)
                .averageMonthlyPayroll(avgPayroll)
                .bankCreditsCount(bankCreditsResponse.getTotalCount())
                .totalBankCreditsAmount(bankCreditsResponse.getTotalAmount())
                .averageMonthlyBankCredits(avgBankCredits)
                .matchingReady(matchingReady)
                .payrollRecords(payrollResponses)
                .bankCredits(bankCreditsResponse.getCredits())
                .build();
    }

    public CandidateMatchingResponse getCandidateMatching(String dossierId) {
        requireDossier(dossierId);
        List<PayrollRecordResponse> payrollRecords = getPayrollRecords(dossierId);
        List<TransactionRecordResponse> salaryCredits = getBankCredits(dossierId, null, "SALARY").getCredits();

        List<MatchedIncomePairResponse> matched = new ArrayList<>();
        List<PayrollRecordResponse> unmatchedPayroll = new ArrayList<>();
        Set<String> matchedCreditIds = new HashSet<>();

        for (PayrollRecordResponse payroll : payrollRecords) {
            YearMonth payPeriod = parseOptionalMonth(payroll.getPayPeriod());
            TransactionRecordResponse bestCandidate = findBestMatchingCredit(payroll, payPeriod, salaryCredits, matchedCreditIds);
            if (bestCandidate != null) {
                matchedCreditIds.add(bestCandidate.getId());
                BigDecimal creditAmount = resolveCreditAmount(bestCandidate);
                BigDecimal payrollAmount = payroll.getNetSalary() != null ? payroll.getNetSalary() : BigDecimal.ZERO;
                BigDecimal diff = creditAmount.subtract(payrollAmount).setScale(2, RoundingMode.HALF_UP);
                String status = diff.compareTo(BigDecimal.ZERO) == 0 ? "EXACT_MATCH" : "WITHIN_TOLERANCE";
                matched.add(MatchedIncomePairResponse.builder()
                        .payrollRecordId(payroll.getId())
                        .bankCreditId(bestCandidate.getId())
                        .payPeriod(payroll.getPayPeriod())
                        .payrollAmount(payrollAmount.setScale(2, RoundingMode.HALF_UP))
                        .bankCreditAmount(creditAmount.setScale(2, RoundingMode.HALF_UP))
                        .difference(diff)
                        .matchStatus(status)
                        .build());
            } else {
                unmatchedPayroll.add(payroll);
            }
        }

        List<TransactionRecordResponse> unmatchedBankCredits = salaryCredits.stream()
                .filter(credit -> !matchedCreditIds.contains(credit.getId()))
                .toList();

        boolean matchingReady = !payrollRecords.isEmpty() && !salaryCredits.isEmpty();

        return CandidateMatchingResponse.builder()
                .dossierId(dossierId)
                .matched(matched)
                .unmatchedPayroll(unmatchedPayroll)
                .unmatchedBankCredits(unmatchedBankCredits)
                .matchingReady(matchingReady)
                .build();
    }

    private TransactionRecordResponse findBestMatchingCredit(
            PayrollRecordResponse payroll,
            YearMonth payPeriod,
            List<TransactionRecordResponse> salaryCredits,
            Set<String> matchedCreditIds) {
        if (payPeriod == null || payroll.getNetSalary() == null || payroll.getNetSalary().compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        BigDecimal tolerance = payroll.getNetSalary().multiply(new BigDecimal("0.15"));
        TransactionRecordResponse best = null;
        BigDecimal bestDiff = null;
        for (TransactionRecordResponse credit : salaryCredits) {
            if (matchedCreditIds.contains(credit.getId()) || credit.getTransactionDate() == null) {
                continue;
            }
            if (!YearMonth.from(credit.getTransactionDate()).equals(payPeriod)) {
                continue;
            }
            BigDecimal creditAmount = resolveCreditAmount(credit);
            BigDecimal absDiff = creditAmount.subtract(payroll.getNetSalary()).abs();
            if (absDiff.compareTo(tolerance) <= 0 && (bestDiff == null || absDiff.compareTo(bestDiff) < 0)) {
                best = credit;
                bestDiff = absDiff;
            }
        }
        return best;
    }

    private BigDecimal resolveCreditAmount(TransactionRecordResponse credit) {
        return credit.getAmount() != null ? credit.getAmount() : BigDecimal.ZERO;
    }

    private List<TransactionRecord> filterAndDeduplicateCredits(
            List<TransactionRecord> rawRecords,
            YearMonth filterMonth,
            String normalizedCategory) {

        List<TransactionRecord> result = new ArrayList<>();
        Set<String> seenDuplicateGroups = new HashSet<>();
        Set<String> seenFallbackFingerprints = new HashSet<>();

        for (TransactionRecord tx : rawRecords) {
            if (Boolean.FALSE.equals(tx.getIsAccepted())) {
                continue;
            }
            if (!"CREDIT".equalsIgnoreCase(tx.getDirection())) {
                continue;
            }
            if (filterMonth != null && (tx.getTransactionDate() == null
                    || !YearMonth.from(tx.getTransactionDate()).equals(filterMonth))) {
                continue;
            }

            String txCategory = resolveCategory(tx);
            if ("ALL".equals(normalizedCategory)) {
            } else if (normalizedCategory != null) {
                if (!normalizedCategory.equals(txCategory)) {
                    continue;
                }
            } else {
                if (!INCOME_CREDIT_CATEGORIES.contains(txCategory)) {
                    continue;
                }
            }

            if (Boolean.TRUE.equals(tx.getIsDuplicate())) {
                if (tx.getDuplicateGroupId() != null && !tx.getDuplicateGroupId().isBlank()) {
                    if (!seenDuplicateGroups.add(tx.getDuplicateGroupId())) {
                        continue;
                    }
                } else {
                    String fingerprint = tx.getTransactionDate()
                            + "|" + effectiveAmount(tx).stripTrailingZeros().toPlainString()
                            + "|" + (tx.getNormalizedDescription() != null
                            ? tx.getNormalizedDescription()
                            : tx.getDescription());
                    if (!seenFallbackFingerprints.add(fingerprint)) {
                        continue;
                    }
                }
            }

            result.add(tx);
        }
        return result;
    }

    private YearMonth parseOptionalMonth(String month) {
        if (month == null || month.isBlank()) {
            return null;
        }
        try {
            return YearMonth.parse(month.trim());
        } catch (DateTimeParseException ex) {
            throw new BusinessValidationException("Invalid month format (expected YYYY-MM): " + month);
        }
    }

    private String normalizeOptionalCategory(String category) {
        if (category == null || category.isBlank()) {
            return null;
        }
        return category.trim().toUpperCase(Locale.ROOT);
    }

    private String resolveCategory(TransactionRecord tx) {
        if (tx.getNormalizedCategory() != null && !tx.getNormalizedCategory().isBlank()) {
            return tx.getNormalizedCategory().trim().toUpperCase(Locale.ROOT);
        }
        if (tx.getClassification() != null && !tx.getClassification().isBlank()) {
            String cls = tx.getClassification().trim().toUpperCase(Locale.ROOT);
            if ("SALARY_CANDIDATE".equals(cls)) {
                return "SALARY";
            }
            if ("VARIABLE_PAY".equals(cls) || "REIMBURSEMENT".equals(cls)) {
                return "OTHER_INCOME";
            }
            if ("BORROWING".equals(cls)) {
                return "DEBT_REPAYMENT";
            }
            if ("TRANSFER".equals(cls)) {
                return "INTERNAL_TRANSFER";
            }
            return cls;
        }
        return "OTHER_INCOME";
    }

    private BigDecimal effectiveAmount(TransactionRecord tx) {
        BigDecimal raw = tx.getAdjustedAmount() != null ? tx.getAdjustedAmount() : tx.getAmount();
        return raw != null ? raw.setScale(2, RoundingMode.HALF_UP) : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal scaleAmount(BigDecimal value) {
        return value != null ? value.setScale(2, RoundingMode.HALF_UP) : null;
    }

    private BigDecimal scaleAmountRequired(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private Dossier requireDossier(String dossierId) {
        return dossierRepository.findById(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + dossierId));
    }

    private void requireEditableDossier(Dossier dossier) {
        if ("PENDING_APPROVAL".equalsIgnoreCase(dossier.getStatus())
                || "APPROVED".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Dossier is locked while status is " + dossier.getStatus());
        }
    }

    private void recordAudit(
            String dossierId,
            String entityId,
            String action,
            String oldValue,
            String newValue,
            String actorId,
            String reason) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName("PAYROLL_RECORD")
                .entityId(entityId)
                .action(action)
                .fieldName("payroll_records")
                .oldValue(oldValue)
                .newValue(newValue)
                .actorId(actorId)
                .actorRole("MAKER")
                .reason(reason)
                .build();
        auditLogRepository.save(log);
    }

    private PayrollRecordResponse toPayrollResponse(PayrollRecord entity) {
        return PayrollRecordResponse.builder()
                .id(entity.getId())
                .dossierId(entity.getDossierId())
                .employerName(entity.getEmployerName())
                .payPeriod(entity.getPayPeriod())
                .payDate(entity.getPayDate())
                .grossSalary(entity.getGrossSalary())
                .netSalary(entity.getNetSalary())
                .allowances(entity.getAllowances())
                .deductions(entity.getDeductions())
                .currency(entity.getCurrency())
                .source(entity.getSource())
                .evidenceId(entity.getEvidenceId())
                .notes(entity.getNotes())
                .createdBy(entity.getCreatedBy())
                .createdAt(entity.getCreatedAt())
                .build();
    }

    private TransactionRecordResponse toTransactionResponse(TransactionRecord t) {
        return TransactionRecordResponse.builder()
                .id(t.getId())
                .accountId(t.getAccountId())
                .dossierId(t.getDossierId())
                .transactionDate(t.getTransactionDate())
                .bookingDate(t.getBookingDate())
                .amount(effectiveAmount(t))
                .currency(t.getCurrency())
                .direction(t.getDirection())
                .runningBalance(t.getRunningBalance())
                .description(t.getDescription())
                .normalizedDescription(t.getNormalizedDescription())
                .classification(t.getClassification())
                .normalizedCategory(t.getNormalizedCategory())
                .confidenceScore(t.getConfidenceScore())
                .isRecurringSalary(t.getIsRecurringSalary())
                .isDuplicate(t.getIsDuplicate())
                .duplicateGroupId(t.getDuplicateGroupId())
                .isAnomaly(t.getIsAnomaly())
                .anomalyReason(t.getAnomalyReason())
                .externalTransactionId(t.getExternalTransactionId())
                .source(t.getSource())
                .normalizedAt(t.getNormalizedAt())
                .sourcePage(t.getSourcePage())
                .sourceRow(t.getSourceRow())
                .isAccepted(t.getIsAccepted())
                .exclusionReason(t.getExclusionReason())
                .adjustedAmount(t.getAdjustedAmount())
                .adjustedBy(t.getAdjustedBy())
                .adjustedAt(t.getAdjustedAt())
                .adjustmentReason(t.getAdjustmentReason())
                .createdAt(t.getCreatedAt())
                .build();
    }
}
