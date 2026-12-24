package vn.unit.affordability.financial.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.IncomeCreditsResponse;
import vn.unit.affordability.financial.dto.IncomeSourceDto;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.MonthlyIncomeBreakdownDto;
import vn.unit.affordability.financial.dto.UpdateIncomeSourceStatusRequest;
import vn.unit.affordability.financial.model.IncomeSourceDecision;
import vn.unit.affordability.financial.repository.IncomeSourceDecisionRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;
import vn.unit.affordability.statement.model.TransactionRecord;
import vn.unit.affordability.statement.repository.TransactionRecordRepository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class IncomeAggregationService {

    public static final String SOURCE_KEY_BASIC_SALARY = "BASIC_SALARY";
    public static final String SOURCE_KEY_VARIABLE_OTHER = "VARIABLE_OTHER_INCOME";
    public static final String SOURCE_KEY_DECLARED_PAYROLL = "DECLARED_PAYROLL";

    private static final BigDecimal SALARY_VARIANCE_THRESHOLD = new BigDecimal("0.1500");
    private static final int REQUIRED_MONTHS = 6;

    private final DossierRepository dossierRepository;
    private final TransactionRecordRepository transactionRepository;
    private final IncomeSourceDecisionRepository incomeSourceDecisionRepository;
    private final AuditLogRepository auditLogRepository;

    public IncomeCreditsResponse getIncomeCredits(String dossierId) {
        Dossier dossier = requireDossier(dossierId);
        List<TransactionRecord> rawRecords = transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId);
        SplitCredits split = splitAndDeduplicateCredits(rawRecords);

        return IncomeCreditsResponse.builder()
                .dossierId(dossierId)
                .declaredMonthlyIncome(dossier.getDeclaredMonthlyIncome())
                .deduplicatedCount(split.bankCredits().size() + split.payrollAndOther().size())
                .bankCredits(split.bankCredits().stream().map(this::toTransactionResponse).toList())
                .payrollAndOther(split.payrollAndOther().stream().map(this::toTransactionResponse).toList())
                .build();
    }

    @Transactional
    public IncomeSummaryResponse matchAndEvaluateIncome(String dossierId, String actorId) {
        Dossier dossier = requireDossier(dossierId);
        requireEditableDossier(dossier);
        List<TransactionRecord> rawRecords = transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId);
        SplitCredits split = splitAndDeduplicateCredits(rawRecords);
        Map<String, IncomeSourceDecision> existingDecisions = loadDecisionMap(dossierId);

        List<IncomeSourceDecision> matched = buildMatchedSources(dossier, split, existingDecisions);
        for (IncomeSourceDecision decision : matched) {
            incomeSourceDecisionRepository.save(decision);
        }

        recordAudit(
                dossierId,
                "INCOME_AGGREGATION",
                dossierId,
                "MATCH",
                "income_sources",
                null,
                "sources=" + matched.size(),
                actorId,
                "MAKER",
                "Candidate matching and 6-month salary lookback evaluation"
        );

        return computeSummary(dossierId, split, matched);
    }

    public IncomeSummaryResponse getIncomeSummary(String dossierId) {
        Dossier dossier = requireDossier(dossierId);
        List<TransactionRecord> rawRecords = transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId);
        SplitCredits split = splitAndDeduplicateCredits(rawRecords);
        Map<String, IncomeSourceDecision> existingDecisions = loadDecisionMap(dossierId);

        List<IncomeSourceDecision> resolvedSources = buildMatchedSources(dossier, split, existingDecisions);
        return computeSummary(dossierId, split, resolvedSources);
    }

    @Transactional
    public IncomeSummaryResponse updateSourceStatus(
            String dossierId,
            String sourceKey,
            UpdateIncomeSourceStatusRequest request,
            String actorId) {

        Dossier dossier = requireDossier(dossierId);
        requireEditableDossier(dossier);
        String normalizedKey = sourceKey.trim().toUpperCase(Locale.ROOT);
        String newStatus = request.getStatus().trim().toUpperCase(Locale.ROOT);
        if (!"VERIFIED".equals(newStatus) && !"EXCLUDED".equals(newStatus)) {
            throw new BusinessValidationException("Invalid income source status: " + request.getStatus());
        }

        List<TransactionRecord> rawRecords = transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId);
        SplitCredits split = splitAndDeduplicateCredits(rawRecords);
        Map<String, IncomeSourceDecision> existingDecisions = loadDecisionMap(dossierId);
        List<IncomeSourceDecision> resolvedSources = buildMatchedSources(dossier, split, existingDecisions);

        IncomeSourceDecision target = resolvedSources.stream()
                .filter(item -> item.getSourceKey().equals(normalizedKey))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Income source not found: " + normalizedKey));

        String oldStatus = target.getStatus();
        String auditReason = request.getReason().trim();
        target.setStatus(newStatus);
        if (request.getNote() != null && !request.getNote().isBlank()) {
            target.setNote(request.getNote().trim());
        } else {
            target.setNote(auditReason);
        }
        target.setReviewedBy(actorId);
        target.setReviewedAt(OffsetDateTime.now());

        for (IncomeSourceDecision source : resolvedSources) {
            incomeSourceDecisionRepository.save(source);
        }

        recordAudit(
                dossierId,
                "INCOME_SOURCE",
                normalizedKey,
                "UPDATE",
                "status",
                oldStatus,
                newStatus,
                actorId,
                "MAKER",
                auditReason
        );

        return computeSummary(dossierId, split, resolvedSources);
    }

    private SplitCredits splitAndDeduplicateCredits(List<TransactionRecord> rawRecords) {
        List<TransactionRecord> bankCredits = new ArrayList<>();
        List<TransactionRecord> payrollAndOther = new ArrayList<>();
        Set<String> seenDuplicateGroups = new HashSet<>();
        Set<String> seenFallbackFingerprints = new HashSet<>();

        for (TransactionRecord tx : rawRecords) {
            if (Boolean.FALSE.equals(tx.getIsAccepted())) {
                continue;
            }
            if (!"CREDIT".equalsIgnoreCase(tx.getDirection())) {
                continue;
            }
            if (Boolean.TRUE.equals(tx.getIsDuplicate())) {
                if (tx.getDuplicateGroupId() != null && !tx.getDuplicateGroupId().isBlank()) {
                    if (!seenDuplicateGroups.add(tx.getDuplicateGroupId())) {
                        continue;
                    }
                } else {
                    String fingerprint = tx.getTransactionDate()
                            + "|" + effectiveAmount(tx).stripTrailingZeros().toPlainString()
                            + "|" + (tx.getNormalizedDescription() != null ? tx.getNormalizedDescription() : tx.getDescription());
                    if (!seenFallbackFingerprints.add(fingerprint)) {
                        continue;
                    }
                }
            }

            String category = resolveCategory(tx);
            if ("SALARY".equals(category)) {
                bankCredits.add(tx);
            } else if ("OTHER_INCOME".equals(category)) {
                payrollAndOther.add(tx);
            }
        }

        return new SplitCredits(bankCredits, payrollAndOther);
    }

    private List<IncomeSourceDecision> buildMatchedSources(
            Dossier dossier,
            SplitCredits split,
            Map<String, IncomeSourceDecision> existingDecisions) {

        List<TransactionRecord> allCredits = new ArrayList<>();
        allCredits.addAll(split.bankCredits());
        allCredits.addAll(split.payrollAndOther());

        Set<YearMonth> windowMonths = extractLookbackMonths(allCredits);
        List<TransactionRecord> windowBankCredits = filterByMonths(split.bankCredits(), windowMonths);
        List<TransactionRecord> windowOtherCredits = filterByMonths(split.payrollAndOther(), windowMonths);

        int denominatorMonths = Math.max(1, windowMonths.size());
        List<IncomeSourceDecision> result = new ArrayList<>();

        if (!windowBankCredits.isEmpty()) {
            BigDecimal salarySum = sumAmounts(windowBankCredits);
            BigDecimal avgSalary = salarySum.divide(BigDecimal.valueOf(denominatorMonths), 2, RoundingMode.HALF_UP);
            String evidenceLabel = resolveEvidenceLabel(windowBankCredits);

            IncomeSourceDecision existing = existingDecisions.get(SOURCE_KEY_BASIC_SALARY);
            String status;
            String note;
            String reviewedBy = existing != null ? existing.getReviewedBy() : null;
            OffsetDateTime reviewedAt = existing != null ? existing.getReviewedAt() : null;

            if (existing != null && existing.getReviewedBy() != null) {
                status = existing.getStatus();
                note = existing.getNote();
            } else {
                MatchEvaluation eval = evaluateBasicSalaryMatch(windowBankCredits, avgSalary, dossier.getDeclaredMonthlyIncome());
                status = eval.status();
                note = eval.note();
            }

            result.add(IncomeSourceDecision.builder()
                    .id(existing != null ? existing.getId() : UUID.randomUUID().toString())
                    .dossierId(dossier.getId())
                    .sourceKey(SOURCE_KEY_BASIC_SALARY)
                    .sourceName("Basic Salary")
                    .monthlyAmount(avgSalary)
                    .evidenceLabel(evidenceLabel)
                    .status(status)
                    .note(note)
                    .reviewedBy(reviewedBy)
                    .reviewedAt(reviewedAt)
                    .build());
        } else if (dossier.getDeclaredMonthlyIncome() != null
                && dossier.getDeclaredMonthlyIncome().compareTo(BigDecimal.ZERO) > 0) {
            IncomeSourceDecision existing = existingDecisions.get(SOURCE_KEY_DECLARED_PAYROLL);
            String status = (existing != null && existing.getReviewedBy() != null) ? existing.getStatus() : "NEEDS_REVIEW";
            String note = (existing != null && existing.getReviewedBy() != null)
                    ? existing.getNote()
                    : "Declared income has no matching bank salary credits yet";

            result.add(IncomeSourceDecision.builder()
                    .id(existing != null ? existing.getId() : UUID.randomUUID().toString())
                    .dossierId(dossier.getId())
                    .sourceKey(SOURCE_KEY_DECLARED_PAYROLL)
                    .sourceName("Declared Payroll")
                    .monthlyAmount(dossier.getDeclaredMonthlyIncome().setScale(2, RoundingMode.HALF_UP))
                    .evidenceLabel("Manual Declaration")
                    .status(status)
                    .note(note)
                    .reviewedBy(existing != null ? existing.getReviewedBy() : null)
                    .reviewedAt(existing != null ? existing.getReviewedAt() : null)
                    .build());
        }

        if (!windowOtherCredits.isEmpty()) {
            BigDecimal otherSum = sumAmounts(windowOtherCredits);
            BigDecimal avgOther = otherSum.divide(BigDecimal.valueOf(denominatorMonths), 2, RoundingMode.HALF_UP);
            String evidenceLabel = resolveEvidenceLabel(windowOtherCredits);

            IncomeSourceDecision existing = existingDecisions.get(SOURCE_KEY_VARIABLE_OTHER);
            String status = (existing != null && existing.getReviewedBy() != null)
                    ? existing.getStatus()
                    : "NEEDS_REVIEW";
            String note = (existing != null && existing.getReviewedBy() != null)
                    ? existing.getNote()
                    : "Confirm whether variable/other income is recurring";

            result.add(IncomeSourceDecision.builder()
                    .id(existing != null ? existing.getId() : UUID.randomUUID().toString())
                    .dossierId(dossier.getId())
                    .sourceKey(SOURCE_KEY_VARIABLE_OTHER)
                    .sourceName("Variable / Other Income")
                    .monthlyAmount(avgOther)
                    .evidenceLabel(evidenceLabel)
                    .status(status)
                    .note(note)
                    .reviewedBy(existing != null ? existing.getReviewedBy() : null)
                    .reviewedAt(existing != null ? existing.getReviewedAt() : null)
                    .build());
        }

        return result;
    }

    private IncomeSummaryResponse computeSummary(
            String dossierId,
            SplitCredits split,
            List<IncomeSourceDecision> sources) {

        Map<String, IncomeSourceDecision> byKey = new HashMap<>();
        for (IncomeSourceDecision source : sources) {
            byKey.put(source.getSourceKey(), source);
        }

        boolean basicVerified = isVerified(byKey.get(SOURCE_KEY_BASIC_SALARY));
        boolean otherVerified = isVerified(byKey.get(SOURCE_KEY_VARIABLE_OTHER));

        List<TransactionRecord> allCredits = new ArrayList<>();
        allCredits.addAll(split.bankCredits());
        allCredits.addAll(split.payrollAndOther());

        Set<YearMonth> windowMonths = extractLookbackMonths(allCredits);
        Map<YearMonth, BigDecimal> totalByMonth = new TreeMap<>();
        Map<YearMonth, BigDecimal> eligibleByMonth = new TreeMap<>();

        for (YearMonth ym : windowMonths) {
            totalByMonth.put(ym, BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
            eligibleByMonth.put(ym, BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
        }

        for (TransactionRecord tx : filterByMonths(split.bankCredits(), windowMonths)) {
            YearMonth ym = YearMonth.from(tx.getTransactionDate());
            BigDecimal amt = effectiveAmount(tx);
            totalByMonth.merge(ym, amt, BigDecimal::add);
            if (basicVerified) {
                eligibleByMonth.merge(ym, amt, BigDecimal::add);
            }
        }

        for (TransactionRecord tx : filterByMonths(split.payrollAndOther(), windowMonths)) {
            YearMonth ym = YearMonth.from(tx.getTransactionDate());
            BigDecimal amt = effectiveAmount(tx);
            totalByMonth.merge(ym, amt, BigDecimal::add);
            if (otherVerified) {
                eligibleByMonth.merge(ym, amt, BigDecimal::add);
            }
        }

        List<MonthlyIncomeBreakdownDto> breakdown = new ArrayList<>();
        int verifiedMonths = 0;
        BigDecimal totalEligibleInWindow = BigDecimal.ZERO;

        for (YearMonth ym : windowMonths) {
            BigDecimal eligibleAmt = eligibleByMonth.getOrDefault(ym, BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
            BigDecimal totalCreditAmt = totalByMonth.getOrDefault(ym, BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
            if (eligibleAmt.compareTo(BigDecimal.ZERO) > 0) {
                verifiedMonths++;
                totalEligibleInWindow = totalEligibleInWindow.add(eligibleAmt);
            }
            breakdown.add(MonthlyIncomeBreakdownDto.builder()
                    .month(ym.toString())
                    .eligibleAmount(eligibleAmt)
                    .totalCreditAmount(totalCreditAmt)
                    .build());
        }

        BigDecimal eligibleMonthlyIncome = verifiedMonths > 0
                ? totalEligibleInWindow.divide(BigDecimal.valueOf(verifiedMonths), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

        boolean hasNeedsReview = sources.stream().anyMatch(s -> "NEEDS_REVIEW".equals(s.getStatus()));
        String dmnGateStatus;
        String dmnGateMessage;
        if (verifiedMonths < REQUIRED_MONTHS) {
            dmnGateStatus = "INSUFFICIENT_EVIDENCE";
            dmnGateMessage = "Insufficient Evidence (< 6 months): verified " + verifiedMonths + "/6 months";
        } else if (hasNeedsReview) {
            dmnGateStatus = "NEEDS_MAKER_CONFIRMATION";
            dmnGateMessage = "6 months verified, pending Maker confirmation on NEEDS_REVIEW items";
        } else {
            dmnGateStatus = "READY";
            dmnGateMessage = "READY_FOR_AFFORDABILITY: 6 months verified and all income sources confirmed";
        }

        List<IncomeSourceDto> sourceDtos = sources.stream()
                .map(s -> IncomeSourceDto.builder()
                        .sourceKey(s.getSourceKey())
                        .source(s.getSourceName())
                        .monthlyAmount(s.getMonthlyAmount())
                        .evidence(s.getEvidenceLabel())
                        .status(s.getStatus())
                        .note(s.getNote())
                        .build())
                .toList();

        return IncomeSummaryResponse.builder()
                .dossierId(dossierId)
                .eligibleMonthlyIncome(eligibleMonthlyIncome)
                .verifiedMonths(verifiedMonths)
                .requiredMonths(REQUIRED_MONTHS)
                .dmnGateStatus(dmnGateStatus)
                .dmnGateMessage(dmnGateMessage)
                .monthlyBreakdown(breakdown)
                .incomeSources(sourceDtos)
                .build();
    }

    private MatchEvaluation evaluateBasicSalaryMatch(
            List<TransactionRecord> salaryCredits,
            BigDecimal avgSalary,
            BigDecimal declaredMonthlyIncome) {

        if (hasDuplicateSalaryInSameMonth(salaryCredits)) {
            return new MatchEvaluation(
                    "NEEDS_REVIEW",
                    "Duplicate salary credit detected in the same month; please review to avoid double counting");
        }

        boolean hasSalaryKeyword = salaryCredits.stream().anyMatch(tx -> {
            if (Boolean.TRUE.equals(tx.getIsRecurringSalary())) {
                return true;
            }
            String desc = stripVietnameseAccents(
                    tx.getNormalizedDescription() != null ? tx.getNormalizedDescription() : tx.getDescription()
            ).toUpperCase(Locale.ROOT);
            return desc.contains("LUONG") || desc.contains("SALARY") || desc.contains("PAYROLL");
        });

        if (declaredMonthlyIncome != null && declaredMonthlyIncome.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal variance = avgSalary.subtract(declaredMonthlyIncome).abs()
                    .divide(declaredMonthlyIncome, 4, RoundingMode.HALF_UP);
            if (variance.compareTo(SALARY_VARIANCE_THRESHOLD) <= 0) {
                return new MatchEvaluation("VERIFIED", "Matched with declared income within 15% threshold");
            }
            if (hasSalaryKeyword) {
                return new MatchEvaluation("VERIFIED", "Verified recurring salary credits from bank statement");
            }
            return new MatchEvaluation("NEEDS_REVIEW", "Confirm salary variance against declared monthly income");
        }

        if (hasSalaryKeyword) {
            return new MatchEvaluation("VERIFIED", "Verified recurring salary credits from bank statement");
        }
        return new MatchEvaluation("NEEDS_REVIEW", "Confirm whether bank credit is regular salary");
    }

    private boolean hasDuplicateSalaryInSameMonth(List<TransactionRecord> salaryCredits) {
        Set<YearMonth> seenMonths = new HashSet<>();
        for (TransactionRecord tx : salaryCredits) {
            if (Boolean.TRUE.equals(tx.getIsDuplicate())) {
                continue;
            }
            if (tx.getTransactionDate() != null) {
                YearMonth ym = YearMonth.from(tx.getTransactionDate());
                if (!seenMonths.add(ym)) {
                    return true;
                }
            }
        }
        return false;
    }

    private Set<YearMonth> extractLookbackMonths(List<TransactionRecord> credits) {
        TreeSet<YearMonth> allMonths = new TreeSet<>();
        for (TransactionRecord tx : credits) {
            if (tx.getTransactionDate() != null) {
                allMonths.add(YearMonth.from(tx.getTransactionDate()));
            }
        }
        if (allMonths.size() <= REQUIRED_MONTHS) {
            return allMonths;
        }
        YearMonth maxMonth = allMonths.last();
        YearMonth cutoff = maxMonth.minusMonths(REQUIRED_MONTHS - 1L);
        TreeSet<YearMonth> window = new TreeSet<>();
        for (YearMonth ym : allMonths) {
            if (!ym.isBefore(cutoff) && !ym.isAfter(maxMonth)) {
                window.add(ym);
            }
        }
        while (window.size() > REQUIRED_MONTHS) {
            window.pollFirst();
        }
        return window;
    }

    private List<TransactionRecord> filterByMonths(List<TransactionRecord> records, Set<YearMonth> windowMonths) {
        return records.stream()
                .filter(tx -> tx.getTransactionDate() != null && windowMonths.contains(YearMonth.from(tx.getTransactionDate())))
                .toList();
    }

    private BigDecimal sumAmounts(List<TransactionRecord> records) {
        return records.stream()
                .map(this::effectiveAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal effectiveAmount(TransactionRecord tx) {
        BigDecimal raw = tx.getAdjustedAmount() != null ? tx.getAdjustedAmount() : tx.getAmount();
        return raw != null ? raw.setScale(2, RoundingMode.HALF_UP) : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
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

    private String resolveEvidenceLabel(List<TransactionRecord> records) {
        boolean hasDataAi = records.stream().anyMatch(tx -> "DATA_AI".equalsIgnoreCase(tx.getSource()));
        boolean hasManual = records.stream().anyMatch(tx -> "MANUAL".equalsIgnoreCase(tx.getSource()));
        if (hasDataAi && hasManual) {
            return "DATA_AI Statement + Manual Entry";
        }
        if (hasManual) {
            return "Manual Entry";
        }
        return "DATA_AI Statement";
    }

    private boolean isVerified(IncomeSourceDecision decision) {
        return decision != null && "VERIFIED".equals(decision.getStatus());
    }

    private Map<String, IncomeSourceDecision> loadDecisionMap(String dossierId) {
        Map<String, IncomeSourceDecision> map = new LinkedHashMap<>();
        for (IncomeSourceDecision item : incomeSourceDecisionRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)) {
            map.put(item.getSourceKey(), item);
        }
        return map;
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

    private String stripVietnameseAccents(String input) {
        if (input == null) {
            return "";
        }
        String normalized = Normalizer.normalize(input, Normalizer.Form.NFD);
        return normalized
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('\u0111', 'd')
                .replace('\u0110', 'D');
    }

    private void recordAudit(
            String dossierId,
            String entityName,
            String entityId,
            String action,
            String fieldName,
            String oldValue,
            String newValue,
            String actorId,
            String actorRole,
            String reason) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName(entityName)
                .entityId(entityId)
                .action(action)
                .fieldName(fieldName)
                .oldValue(oldValue)
                .newValue(newValue)
                .actorId(actorId)
                .actorRole(actorRole)
                .reason(reason)
                .build();
        auditLogRepository.save(log);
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

    private record SplitCredits(List<TransactionRecord> bankCredits, List<TransactionRecord> payrollAndOther) {
    }

    private record MatchEvaluation(String status, String note) {
    }
}
