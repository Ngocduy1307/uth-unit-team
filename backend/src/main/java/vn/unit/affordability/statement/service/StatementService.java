package vn.unit.affordability.statement.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.statement.client.DataAiClient;
import vn.unit.affordability.statement.client.DataAiTransactionItem;
import vn.unit.affordability.statement.dto.AdjustTransactionRequest;
import vn.unit.affordability.statement.dto.NormalizeStatementRequest;
import vn.unit.affordability.statement.dto.RawTransactionInput;
import vn.unit.affordability.statement.dto.StatementAccountResponse;
import vn.unit.affordability.statement.dto.StatementNormalizationResponse;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;
import vn.unit.affordability.statement.dto.UpdateTransactionRequest;
import vn.unit.affordability.statement.dto.VerifyAccountRequest;
import vn.unit.affordability.statement.model.StatementAccount;
import vn.unit.affordability.statement.model.StatementNormalizationRun;
import vn.unit.affordability.statement.model.TransactionRecord;
import vn.unit.affordability.statement.repository.StatementAccountRepository;
import vn.unit.affordability.statement.repository.StatementNormalizationRunRepository;
import vn.unit.affordability.statement.repository.TransactionRecordRepository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class StatementService {

    private static final BigDecimal HIGH_VALUE_THRESHOLD = new BigDecimal("500000000.00");
    private static final List<DateTimeFormatter> DATE_FORMATTERS = List.of(
            DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("dd/MM/yyyy"),
            DateTimeFormatter.ofPattern("dd-MM-yyyy"),
            DateTimeFormatter.ofPattern("yyyy/MM/dd")
    );
    private static final Set<String> VALID_NORMALIZED_CATEGORIES = Set.of(
            "SALARY",
            "OTHER_INCOME",
            "DEBT_REPAYMENT",
            "LIVING_EXPENSE",
            "INTERNAL_TRANSFER"
    );

    private final StatementAccountRepository accountRepository;
    private final TransactionRecordRepository transactionRepository;
    private final StatementNormalizationRunRepository normalizationRunRepository;
    private final DossierRepository dossierRepository;
    private final AuditLogRepository auditLogRepository;
    private final DataAiClient dataAiClient;

    public List<StatementAccountResponse> getAccountsByDossierId(String dossierId) {
        requireDossierExists(dossierId);
        return accountRepository.findByDossierId(dossierId).stream()
                .map(this::toAccountResponse)
                .toList();
    }

    public List<TransactionRecordResponse> getTransactionsByDossierId(String dossierId) {
        requireDossierExists(dossierId);
        return transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId).stream()
                .map(this::toTransactionResponse)
                .toList();
    }

    public List<TransactionRecordResponse> getTransactionsByDossierAndClassification(
            String dossierId, String classification) {
        requireDossierExists(dossierId);
        return transactionRepository.findByDossierIdAndClassification(dossierId, classification).stream()
                .map(this::toTransactionResponse)
                .toList();
    }

    public List<TransactionRecordResponse> getTransactionsByDossierAndNormalizedCategory(
            String dossierId, String normalizedCategory) {
        requireDossierExists(dossierId);
        return transactionRepository.findByDossierIdAndNormalizedCategory(dossierId, normalizedCategory).stream()
                .map(this::toTransactionResponse)
                .toList();
    }

    @Transactional
    public StatementAccountResponse verifyAccount(String accountId, VerifyAccountRequest request) {
        StatementAccount account = accountRepository.findById(accountId)
                .orElseThrow(() -> new ResourceNotFoundException("Statement account not found: " + accountId));
        account.setIsVerified(request.getIsVerified());
        account.setVerifiedBy(request.getVerifiedBy());
        account.setVerifiedAt(OffsetDateTime.now());
        if (request.getIsHolderMatched() != null) {
            account.setIsHolderMatched(request.getIsHolderMatched());
        }
        return toAccountResponse(accountRepository.save(account));
    }

    @Transactional
    public TransactionRecordResponse adjustTransaction(String transactionId, AdjustTransactionRequest request) {
        TransactionRecord record = transactionRepository.findById(transactionId)
                .orElseThrow(() -> new ResourceNotFoundException("Transaction not found: " + transactionId));
        dossierRepository.findById(record.getDossierId()).ifPresent(this::requireEditableDossier);
        record.setAdjustedAmount(request.getAdjustedAmount());
        record.setAdjustedBy(request.getAdjustedBy());
        record.setAdjustedAt(OffsetDateTime.now());
        record.setAdjustmentReason(request.getAdjustmentReason());
        record.setIsAccepted(request.getIsAccepted());
        if (request.getExclusionReason() != null) {
            record.setExclusionReason(request.getExclusionReason());
        }
        return toTransactionResponse(transactionRepository.save(record));
    }

    @Transactional
    public TransactionRecordResponse updateTransaction(
            String transactionId,
            UpdateTransactionRequest request,
            String actorId) {
        TransactionRecord record = transactionRepository.findById(transactionId)
                .orElseThrow(() -> new ResourceNotFoundException("Transaction not found: " + transactionId));
        dossierRepository.findById(record.getDossierId()).ifPresent(this::requireEditableDossier);

        String oldSummary = "category=" + record.getNormalizedCategory() + ",accepted=" + record.getIsAccepted();

        if (request.getNormalizedCategory() != null && !request.getNormalizedCategory().isBlank()) {
            String category = request.getNormalizedCategory().trim().toUpperCase(Locale.ROOT);
            if (!VALID_NORMALIZED_CATEGORIES.contains(category)) {
                throw new BusinessValidationException("Invalid normalizedCategory: " + category);
            }
            record.setNormalizedCategory(category);
            record.setClassification(mapCategoryToClassification(category));
            record.setIsRecurringSalary("SALARY".equals(category));
        }

        if (request.getIsAccepted() != null) {
            record.setIsAccepted(request.getIsAccepted());
        }
        if (request.getExclusionReason() != null) {
            record.setExclusionReason(request.getExclusionReason());
        }
        if (request.getAdjustedAmount() != null) {
            if (request.getAdjustedAmount().compareTo(BigDecimal.ZERO) <= 0) {
                throw new BusinessValidationException("Adjusted amount must be greater than 0");
            }
            record.setAdjustedAmount(request.getAdjustedAmount().setScale(2, RoundingMode.HALF_UP));
            record.setAdjustedBy(actorId);
            record.setAdjustedAt(OffsetDateTime.now());
        }
        if (request.getAdjustmentReason() != null) {
            record.setAdjustmentReason(request.getAdjustmentReason());
        }
        if (request.getIsDuplicate() != null) {
            record.setIsDuplicate(request.getIsDuplicate());
        }
        if (request.getIsAnomaly() != null) {
            record.setIsAnomaly(request.getIsAnomaly());
        }
        if (request.getAnomalyReason() != null) {
            record.setAnomalyReason(request.getAnomalyReason());
        }

        record.setNormalizedAt(OffsetDateTime.now());
        TransactionRecord saved = transactionRepository.save(record);

        String newSummary = "category=" + saved.getNormalizedCategory() + ",accepted=" + saved.getIsAccepted();
        recordAudit(
                saved.getDossierId(),
                "TRANSACTION",
                saved.getId(),
                "UPDATE",
                "normalized_fields",
                oldSummary,
                newSummary,
                actorId,
                "MAKER",
                request.getAdjustmentReason() != null ? request.getAdjustmentReason() : "Manual transaction normalization update"
        );

        return toTransactionResponse(saved);
    }

    @Transactional
    public StatementNormalizationResponse normalizeDossierStatements(
            String dossierId,
            NormalizeStatementRequest request,
            String actorId,
            String actorRoles) {

        Dossier dossier = dossierRepository.findById(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + dossierId));
        requireEditableDossier(dossier);

        NormalizeStatementRequest effectiveRequest = request != null ? request : new NormalizeStatementRequest();
        OffsetDateTime now = OffsetDateTime.now();
        String sourceSystem = "LOCAL_DB";
        List<TransactionRecord> workingRecords = new ArrayList<>();

        if (effectiveRequest.getTransactions() != null && !effectiveRequest.getTransactions().isEmpty()) {
            sourceSystem = (effectiveRequest.getSource() != null && !effectiveRequest.getSource().isBlank())
                    ? effectiveRequest.getSource().trim().toUpperCase(Locale.ROOT)
                    : "MANUAL";
            String defaultAccountId = resolveOrCreateAccountId(dossierId, effectiveRequest.getAccountId(), dossier);
            for (RawTransactionInput raw : effectiveRequest.getTransactions()) {
                workingRecords.add(buildRecordFromRawInput(dossierId, defaultAccountId, raw, sourceSystem, now));
            }
        } else if (Boolean.TRUE.equals(effectiveRequest.getFetchFromDataAi())
                || (effectiveRequest.getExternalCaseId() != null && !effectiveRequest.getExternalCaseId().isBlank())) {
            sourceSystem = "DATA_AI";
            String caseId = effectiveRequest.getExternalCaseId() != null && !effectiveRequest.getExternalCaseId().isBlank()
                    ? effectiveRequest.getExternalCaseId()
                    : dossier.getApplicationId();
            String dataAiBankId = "b2000000-0000-4000-8000-000000000001".equals(caseId)
                    || dossier.getBankCode() == null
                    || dossier.getBankCode().isBlank()
                    || "MANUAL".equalsIgnoreCase(dossier.getBankCode())
                    ? "DEMO-BANK"
                    : dossier.getBankCode();
            List<DataAiTransactionItem> aiItems = dataAiClient.fetchCaseTransactions(
                    caseId,
                    actorId,
                    actorRoles,
                    dataAiBankId
            );
            String defaultAccountId = resolveOrCreateAccountId(dossierId, effectiveRequest.getAccountId(), dossier);
            for (DataAiTransactionItem item : aiItems) {
                workingRecords.add(buildRecordFromDataAiItem(dossierId, defaultAccountId, item, now));
            }
        } else {
            workingRecords.addAll(transactionRepository.findByDossierIdOrderByTransactionDateAsc(dossierId));
            for (TransactionRecord existing : workingRecords) {
                normalizeExistingRecord(existing, now);
            }
        }

        flagDuplicates(workingRecords);
        int duplicateCount = 0;
        int anomalyCount = 0;
        for (TransactionRecord record : workingRecords) {
            evaluateAnomaly(record);
            if (Boolean.TRUE.equals(record.getIsDuplicate())) {
                duplicateCount++;
            }
            if (Boolean.TRUE.equals(record.getIsAnomaly())) {
                anomalyCount++;
            }
        }

        List<TransactionRecord> savedRecords = workingRecords.isEmpty()
                ? List.of()
                : transactionRepository.saveAll(workingRecords);

        ContinuityResult continuity = evaluateSixMonthContinuity(savedRecords);

        StatementNormalizationRun run = StatementNormalizationRun.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .sourceSystem(sourceSystem)
                .totalTransactions(savedRecords.size())
                .duplicateCount(duplicateCount)
                .anomalyCount(anomalyCount)
                .monthsCovered(continuity.monthsCovered())
                .hasSixMonthContinuity(continuity.hasSixMonthContinuity())
                .continuityNotes(continuity.notes())
                .executedBy(actorId)
                .build();
        StatementNormalizationRun savedRun = normalizationRunRepository.save(run);

        recordAudit(
                dossierId,
                "STATEMENT_NORMALIZATION",
                savedRun.getId(),
                "NORMALIZE",
                "total_transactions",
                null,
                "total=" + savedRecords.size() + ",duplicates=" + duplicateCount + ",anomalies=" + anomalyCount,
                actorId,
                actorRoles,
                continuity.notes()
        );

        return StatementNormalizationResponse.builder()
                .runId(savedRun.getId())
                .dossierId(dossierId)
                .sourceSystem(sourceSystem)
                .totalTransactions(savedRecords.size())
                .duplicateCount(duplicateCount)
                .anomalyCount(anomalyCount)
                .monthsCovered(continuity.monthsCovered())
                .hasSixMonthContinuity(continuity.hasSixMonthContinuity())
                .continuityNotes(continuity.notes())
                .executedAt(savedRun.getCreatedAt() != null ? savedRun.getCreatedAt() : now)
                .transactions(savedRecords.stream().map(this::toTransactionResponse).toList())
                .build();
    }

    private TransactionRecord buildRecordFromRawInput(
            String dossierId,
            String defaultAccountId,
            RawTransactionInput raw,
            String sourceSystem,
            OffsetDateTime now) {
        LocalDate txDate = parseFlexibleDate(raw.getTransactionDate());
        LocalDate bookingDate = raw.getBookingDate() != null && !raw.getBookingDate().isBlank()
                ? parseFlexibleDate(raw.getBookingDate())
                : txDate;
        if ("MANUAL".equalsIgnoreCase(sourceSystem)) {
            if (raw.getAmount() == null || raw.getAmount().compareTo(BigDecimal.ZERO) == 0) {
                throw new BusinessValidationException("Transaction amount must be non-zero");
            }
            if (raw.getDescription() == null || raw.getDescription().isBlank()) {
                throw new BusinessValidationException("Transaction description is required");
            }
        }
        AmountAndDirection amountAndDir = normalizeAmountAndDirection(raw.getAmount(), raw.getDirection());
        String cleanDesc = cleanDescription(raw.getDescription());
        String category = classifyTransaction(cleanDesc, amountAndDir.direction(), raw.getCategory());

        return TransactionRecord.builder()
                .id(UUID.randomUUID().toString())
                .accountId(raw.getAccountId() != null && !raw.getAccountId().isBlank()
                        ? raw.getAccountId()
                        : defaultAccountId)
                .dossierId(dossierId)
                .transactionDate(txDate)
                .bookingDate(bookingDate)
                .amount(amountAndDir.amount())
                .currency(raw.getCurrency() != null && !raw.getCurrency().isBlank()
                        ? raw.getCurrency().trim().toUpperCase(Locale.ROOT)
                        : "VND")
                .direction(amountAndDir.direction())
                .runningBalance(raw.getRunningBalance() != null
                        ? raw.getRunningBalance().setScale(2, RoundingMode.HALF_UP)
                        : null)
                .description(raw.getDescription() != null ? raw.getDescription() : "")
                .normalizedDescription(cleanDesc)
                .normalizedCategory(category)
                .classification(mapCategoryToClassification(category))
                .confidenceScore(new BigDecimal("90.00"))
                .isRecurringSalary("SALARY".equals(category))
                .sourcePage(raw.getSourcePage())
                .sourceRow(raw.getSourceRow())
                .externalTransactionId(raw.getExternalTransactionId())
                .source(sourceSystem)
                .normalizedAt(now)
                .isAccepted(true)
                .build();
    }

    private TransactionRecord buildRecordFromDataAiItem(
            String dossierId,
            String defaultAccountId,
            DataAiTransactionItem item,
            OffsetDateTime now) {
        LocalDate txDate = parseFlexibleDate(item.getTransactionDate());
        AmountAndDirection amountAndDir = normalizeAmountAndDirection(item.getAmountVnd(), item.getDirection());
        String cleanDesc = cleanDescription(item.getDescription());
        String category = classifyTransaction(cleanDesc, amountAndDir.direction(), item.getCategory());

        return TransactionRecord.builder()
                .id(UUID.randomUUID().toString())
                .accountId(defaultAccountId)
                .dossierId(dossierId)
                .transactionDate(txDate)
                .bookingDate(txDate)
                .amount(amountAndDir.amount())
                .currency("VND")
                .direction(amountAndDir.direction())
                .description(item.getDescription() != null ? item.getDescription() : "")
                .normalizedDescription(cleanDesc)
                .normalizedCategory(category)
                .classification(mapCategoryToClassification(category))
                .confidenceScore(item.getClassificationConfidence() != null
                        ? item.getClassificationConfidence().setScale(2, RoundingMode.HALF_UP)
                        : new BigDecimal("85.00"))
                .isRecurringSalary("SALARY".equals(category))
                .sourcePage(item.getSourcePage())
                .sourceRow(item.getSourceRow())
                .externalTransactionId(item.getId())
                .source("DATA_AI")
                .normalizedAt(now)
                .isAccepted(true)
                .build();
    }

    private void normalizeExistingRecord(TransactionRecord record, OffsetDateTime now) {
        AmountAndDirection amountAndDir = normalizeAmountAndDirection(record.getAmount(), record.getDirection());
        String cleanDesc = cleanDescription(record.getDescription());
        String category = record.getNormalizedCategory() != null && !record.getNormalizedCategory().isBlank()
                ? record.getNormalizedCategory()
                : classifyTransaction(cleanDesc, amountAndDir.direction(), record.getClassification());

        record.setAmount(amountAndDir.amount());
        record.setDirection(amountAndDir.direction());
        record.setNormalizedDescription(cleanDesc);
        record.setNormalizedCategory(category);
        record.setClassification(mapCategoryToClassification(category));
        record.setIsRecurringSalary("SALARY".equals(category));
        record.setNormalizedAt(now);
    }

    private void requireEditableDossier(Dossier dossier) {
        if ("PENDING_APPROVAL".equalsIgnoreCase(dossier.getStatus())
                || "APPROVED".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Dossier is locked while status is " + dossier.getStatus());
        }
    }

    private String resolveOrCreateAccountId(String dossierId, String requestedAccountId, Dossier dossier) {
        if (requestedAccountId != null && !requestedAccountId.isBlank()) {
            return requestedAccountId;
        }
        List<StatementAccount> existing = accountRepository.findByDossierId(dossierId);
        if (!existing.isEmpty()) {
            return existing.get(0).getId();
        }
        StatementAccount created = StatementAccount.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .bankName(dossier.getBankCode())
                .bankCode(dossier.getBankCode())
                .accountNumber("AUTO-" + dossier.getApplicationId())
                .accountHolderName(dossier.getApplicantName())
                .currency("VND")
                .build();
        return accountRepository.save(created).getId();
    }

    public LocalDate parseFlexibleDate(String dateText) {
        if (dateText == null || dateText.isBlank()) {
            throw new BusinessValidationException("Transaction date cannot be blank");
        }
        String trimmed = dateText.trim();
        for (DateTimeFormatter formatter : DATE_FORMATTERS) {
            try {
                return LocalDate.parse(trimmed, formatter);
            } catch (DateTimeParseException ignored) {
            }
        }
        throw new BusinessValidationException("Unsupported transaction date format: " + dateText);
    }

    public AmountAndDirection normalizeAmountAndDirection(BigDecimal rawAmount, String rawDirection) {
        if (rawAmount == null) {
            throw new BusinessValidationException("Transaction amount cannot be null");
        }
        if (rawAmount.compareTo(BigDecimal.ZERO) == 0) {
            throw new BusinessValidationException("Transaction amount must be greater than 0");
        }
        String direction;
        if (rawDirection != null && !rawDirection.isBlank()) {
            direction = rawDirection.trim().toUpperCase(Locale.ROOT);
            if (!"CREDIT".equals(direction) && !"DEBIT".equals(direction)) {
                direction = rawAmount.compareTo(BigDecimal.ZERO) >= 0 ? "CREDIT" : "DEBIT";
            }
        } else {
            direction = rawAmount.compareTo(BigDecimal.ZERO) >= 0 ? "CREDIT" : "DEBIT";
        }
        BigDecimal normalizedAmount = rawAmount.abs().setScale(2, RoundingMode.HALF_UP);
        return new AmountAndDirection(normalizedAmount, direction);
    }

    public String cleanDescription(String rawDescription) {
        if (rawDescription == null) {
            return "";
        }
        return rawDescription
                .replaceAll("[\\p{Cntrl}]", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    public String classifyTransaction(String description, String direction, String sourceCategoryHint) {
        if (sourceCategoryHint != null && !sourceCategoryHint.isBlank()) {
            String hint = sourceCategoryHint.trim().toUpperCase(Locale.ROOT);
            if (VALID_NORMALIZED_CATEGORIES.contains(hint)) {
                return hint;
            }
            if ("SALARY_CANDIDATE".equals(hint)) {
                return "SALARY";
            }
            if ("VARIABLE_PAY".equals(hint) || "REIMBURSEMENT".equals(hint)) {
                return "OTHER_INCOME";
            }
            if ("BORROWING".equals(hint)) {
                return "DEBT_REPAYMENT";
            }
            if ("TRANSFER".equals(hint)) {
                return "INTERNAL_TRANSFER";
            }
        }

        String normalized = stripVietnameseAccents(description).toUpperCase(Locale.ROOT);

        if (containsAny(normalized, "CHUYEN KHOAN NOI BO", "INTERNAL TRANSFER", "CHUYEN TIEN GIUA CAC TAI KHOAN", "TU TAI KHOAN")) {
            return "INTERNAL_TRANSFER";
        }

        if ("CREDIT".equals(direction)) {
            if (containsAny(normalized, "LUONG", "SALARY", "PAYROLL", "TRA LUONG", "TIEN LUONG")) {
                return "SALARY";
            }
            return "OTHER_INCOME";
        }

        if (containsAny(normalized, "TRA NO", "GOC LAI", "KHOAN VAY", "THE TIN DUNG", "CREDIT CARD",
                "FE CREDIT", "HOME CREDIT", "MIRAE", "LOAN", "INSTALLMENT", "MORTGAGE")) {
            return "DEBT_REPAYMENT";
        }

        return "LIVING_EXPENSE";
    }

    private void flagDuplicates(List<TransactionRecord> records) {
        Map<String, List<TransactionRecord>> groups = new LinkedHashMap<>();
        for (TransactionRecord record : records) {
            String key = record.getTransactionDate()
                    + "|" + record.getAmount().stripTrailingZeros().toPlainString()
                    + "|" + record.getDirection()
                    + "|" + (record.getNormalizedDescription() != null ? record.getNormalizedDescription() : "");
            groups.computeIfAbsent(key, ignored -> new ArrayList<>()).add(record);
        }

        for (List<TransactionRecord> group : groups.values()) {
            if (group.size() > 1) {
                String groupId = UUID.randomUUID().toString();
                for (TransactionRecord item : group) {
                    item.setIsDuplicate(true);
                    item.setDuplicateGroupId(groupId);
                }
            } else {
                TransactionRecord single = group.get(0);
                single.setIsDuplicate(false);
                single.setDuplicateGroupId(null);
            }
        }
    }

    private void evaluateAnomaly(TransactionRecord record) {
        List<String> reasons = new ArrayList<>();
        if (record.getAmount().compareTo(BigDecimal.ZERO) <= 0) {
            reasons.add("Non-positive transaction amount");
        }
        if (record.getTransactionDate().isAfter(LocalDate.now())) {
            reasons.add("Transaction date is in the future");
        }
        if (record.getAmount().compareTo(HIGH_VALUE_THRESHOLD) >= 0) {
            reasons.add("High-value transaction requires verification");
        }
        if (record.getRunningBalance() != null && record.getRunningBalance().compareTo(BigDecimal.ZERO) < 0) {
            reasons.add("Negative running balance");
        }

        if (!reasons.isEmpty()) {
            record.setIsAnomaly(true);
            record.setAnomalyReason(String.join("; ", reasons));
        } else {
            record.setIsAnomaly(false);
            record.setAnomalyReason(null);
        }
    }

    private ContinuityResult evaluateSixMonthContinuity(List<TransactionRecord> records) {
        if (records.isEmpty()) {
            return new ContinuityResult(0, false, "No transactions found for 6-month continuity check");
        }

        TreeSet<YearMonth> months = new TreeSet<>();
        for (TransactionRecord record : records) {
            months.add(YearMonth.from(record.getTransactionDate()));
        }

        YearMonth minMonth = months.first();
        YearMonth maxMonth = months.last();
        List<YearMonth> missingMonths = new ArrayList<>();
        YearMonth cursor = minMonth;
        while (!cursor.isAfter(maxMonth)) {
            if (!months.contains(cursor)) {
                missingMonths.add(cursor);
            }
            cursor = cursor.plusMonths(1);
        }

        boolean continuousSixMonths = months.size() >= 6 && missingMonths.isEmpty();
        String notes;
        if (continuousSixMonths) {
            notes = "Continuous 6+ month statement verified (" + minMonth + " to " + maxMonth + ")";
        } else if (!missingMonths.isEmpty()) {
            notes = "Statement gap detected; missing months: " + missingMonths;
        } else {
            notes = "Insufficient statement history: only " + months.size() + " month(s) covered";
        }
        return new ContinuityResult(months.size(), continuousSixMonths, notes);
    }

    private String mapCategoryToClassification(String normalizedCategory) {
        return switch (normalizedCategory) {
            case "SALARY" -> "SALARY_CANDIDATE";
            case "OTHER_INCOME" -> "VARIABLE_PAY";
            case "DEBT_REPAYMENT" -> "BORROWING";
            case "INTERNAL_TRANSFER" -> "TRANSFER";
            default -> "OTHER";
        };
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

    private boolean containsAny(String text, String... keywords) {
        for (String keyword : keywords) {
            if (text.contains(keyword)) {
                return true;
            }
        }
        return false;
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

    private void requireDossierExists(String dossierId) {
        if (!dossierRepository.existsById(dossierId)) {
            throw new ResourceNotFoundException("Dossier not found: " + dossierId);
        }
    }

    private StatementAccountResponse toAccountResponse(StatementAccount a) {
        return StatementAccountResponse.builder()
                .id(a.getId())
                .dossierId(a.getDossierId())
                .bankName(a.getBankName())
                .bankCode(a.getBankCode())
                .accountNumber(a.getAccountNumber())
                .accountHolderName(a.getAccountHolderName())
                .currency(a.getCurrency())
                .statementFromDate(a.getStatementFromDate())
                .statementToDate(a.getStatementToDate())
                .totalCreditAmount(a.getTotalCreditAmount())
                .totalDebitAmount(a.getTotalDebitAmount())
                .isHolderMatched(a.getIsHolderMatched())
                .matchConfidence(a.getMatchConfidence())
                .isVerified(a.getIsVerified())
                .verifiedBy(a.getVerifiedBy())
                .verifiedAt(a.getVerifiedAt())
                .createdAt(a.getCreatedAt())
                .build();
    }

    private TransactionRecordResponse toTransactionResponse(TransactionRecord t) {
        return TransactionRecordResponse.builder()
                .id(t.getId())
                .accountId(t.getAccountId())
                .dossierId(t.getDossierId())
                .transactionDate(t.getTransactionDate())
                .bookingDate(t.getBookingDate())
                .amount(t.getAmount())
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

    public record AmountAndDirection(BigDecimal amount, String direction) {
    }

    private record ContinuityResult(int monthsCovered, boolean hasSixMonthContinuity, String notes) {
    }
}
