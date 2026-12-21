package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.DebtRegisterItemInput;
import vn.unit.affordability.financial.enums.DeduplicationStatus;
import vn.unit.affordability.financial.enums.ObligationCategory;
import vn.unit.affordability.financial.enums.PreDisbursementStatus;
import vn.unit.affordability.financial.enums.ValidationDomain;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Validates consolidated Debt Register entries per RFP AFF 03, AFF 04, Section 2 Pilot limits,
 * KAN-88, and Jira KAN-275:
 * - Enforces pilot cap of 20 active existing obligations (Hold, never silently truncate).
 * - Detects unresolved deduplication and potential un-merged duplicates across sources.
 * - Rejects unknown material amounts, missing source refs, non-VND currency, stale evidence,
 *   unresolved pre-disbursement/arrears status, and double-counted card settlements.
 * - Emits non-blocking WARNING when payment due day precedes salary receipt day.
 */
@Component
public class DebtRegisterValidationRule {

    public static final int MAX_PILOT_OBLIGATIONS = 20;
    public static final String CORE_CURRENCY = "VND";

    public List<ValidationIssue> validate(
            List<DebtRegisterItemInput> obligations,
            LocalDate analysisDate,
            Integer maxEvidenceAgeDays,
            Integer salaryReceiptDayOfMonth) {

        List<ValidationIssue> issues = new ArrayList<>();
        if (obligations == null || obligations.isEmpty()) {
            return issues;
        }

        List<DebtRegisterItemInput> activeObligations = new ArrayList<>();
        Map<String, String> duplicateFingerprintToDebtId = new HashMap<>();

        for (int idx = 0; idx < obligations.size(); idx++) {
            DebtRegisterItemInput item = obligations.get(idx);
            String targetId = (item != null && item.getDebtId() != null) ? item.getDebtId() : "debt[" + idx + "]";
            if (item == null) {
                issues.add(error(ValidationRuleCode.UNKNOWN_OBLIGATION_AMOUNT, targetId,
                        "Obligation entry at index " + idx + " is null"));
                continue;
            }

            if (item.getDeduplicationStatus() == DeduplicationStatus.DUPLICATE_EXCLUDED) {
                continue;
            }

            activeObligations.add(item);

            if (item.getDeduplicationStatus() == DeduplicationStatus.UNRESOLVED
                    || item.getDeduplicationStatus() == null) {
                issues.add(error(ValidationRuleCode.UNRESOLVED_DEBT_DUPLICATION, targetId,
                        "Debt deduplication status is UNRESOLVED; cannot proceed until duplicate check is confirmed"));
            }

            if (item.getSourceRefs() == null || item.getSourceRefs().isEmpty()) {
                issues.add(error(ValidationRuleCode.MISSING_OBLIGATION_SOURCE_REF, targetId,
                        "Obligation must retain at least one source reference (Declaration, CIC, or Internal)"));
            }

            if (item.getCurrency() == null || !CORE_CURRENCY.equalsIgnoreCase(item.getCurrency().trim())) {
                issues.add(error(ValidationRuleCode.OUT_OF_SCOPE_DEBT_CURRENCY, targetId,
                        "Obligation currency '" + item.getCurrency() + "' is outside core VND scope"));
            }

            if (item.isUnknownMaterialAmount() || item.getMonthlyPayment() == null) {
                issues.add(error(ValidationRuleCode.UNKNOWN_OBLIGATION_AMOUNT, targetId,
                        "Obligation monthly payment is unknown or missing (RFP AFF 03)"));
            } else if (item.getMonthlyPayment().compareTo(BigDecimal.ZERO) < 0) {
                issues.add(error(ValidationRuleCode.INVALID_OBLIGATION_AMOUNT, targetId,
                        "Obligation monthly payment must not be negative: " + item.getMonthlyPayment()));
            }

            if (item.getOutstandingBalance() != null
                    && item.getOutstandingBalance().compareTo(BigDecimal.ZERO) < 0) {
                issues.add(error(ValidationRuleCode.INVALID_OBLIGATION_AMOUNT, targetId,
                        "Obligation outstanding balance must not be negative: " + item.getOutstandingBalance()));
            }

            if (requiresMaturityDate(item.getObligationCategory()) && item.getMaturityDate() == null) {
                issues.add(error(ValidationRuleCode.MISSING_OBLIGATION_MATURITY, targetId,
                        "Verified maturity date is required to carry debt through forecast months"));
            }

            if (item.isPreDisbursementObligation() || item.getObligationCategory() == ObligationCategory.ARREARS) {
                if (item.getPreDisbursementStatus() == null
                        || item.getPreDisbursementStatus() == PreDisbursementStatus.UNKNOWN
                        || item.getPreDisbursementStatus() == PreDisbursementStatus.NOT_APPLICABLE) {
                    issues.add(error(ValidationRuleCode.UNRESOLVED_PRE_DISBURSEMENT_DEBT, targetId,
                            "Pre-disbursement debt or arrears must be confirmed as SETTLED or CARRY_IN (KAN-89)"));
                }
            }

            if (item.isCardSettlementForTrackedExpense()) {
                issues.add(error(ValidationRuleCode.CARD_SETTLEMENT_DOUBLE_COUNTED, targetId,
                        "Card settlement duplicating a tracked living expense must be deduplicated (RFP AFF 04)"));
            }

            if (analysisDate != null && maxEvidenceAgeDays != null && item.getEvidenceDate() != null) {
                long ageDays = ChronoUnit.DAYS.between(item.getEvidenceDate(), analysisDate);
                if (ageDays > maxEvidenceAgeDays) {
                    issues.add(error(ValidationRuleCode.STALE_LIABILITY_EVIDENCE, targetId,
                            "Liability evidence dated " + item.getEvidenceDate()
                                    + " exceeds freshness limit of " + maxEvidenceAgeDays + " days"));
                }
            }

            // Automatic potential duplicate detection across active obligations
            String fingerprint = buildDuplicateFingerprint(item);
            if (fingerprint != null) {
                String existingId = duplicateFingerprintToDebtId.putIfAbsent(fingerprint, targetId);
                if (existingId != null) {
                    issues.add(error(ValidationRuleCode.POTENTIAL_DUPLICATE_OBLIGATION, targetId,
                            "Potential duplicate debt detected matching " + existingId
                                    + " (" + item.getInstitutionName() + ", " + item.getObligationCategory() + ")"));
                }
            }

            // Timing gap advisory: due date precedes salary receipt day (RFP p. 7, KAN-88 p. 3)
            if (salaryReceiptDayOfMonth != null
                    && item.getDueDayOfMonth() != null
                    && item.getDueDayOfMonth() < salaryReceiptDayOfMonth) {
                issues.add(ValidationIssue.builder()
                        .code(ValidationRuleCode.PAYMENT_BEFORE_SALARY_TIMING_GAP)
                        .severity(ValidationSeverity.WARNING)
                        .domain(ValidationDomain.DEBT)
                        .targetId(targetId)
                        .message("Debt due day (" + item.getDueDayOfMonth()
                                + ") is earlier than salary receipt day (" + salaryReceiptDayOfMonth
                                + "); staff should review intramonth liquidity")
                        .build());
            }
        }

        if (activeObligations.size() > MAX_PILOT_OBLIGATIONS) {
            issues.add(error(ValidationRuleCode.EXCEEDS_PILOT_OBLIGATION_LIMIT, null,
                    "Active existing obligations (" + activeObligations.size()
                            + ") exceed pilot limit of " + MAX_PILOT_OBLIGATIONS + "; hold without truncating"));
        }

        return issues;
    }

    private boolean requiresMaturityDate(ObligationCategory category) {
        return category == ObligationCategory.INSTALLMENT_LOAN
                || category == ObligationCategory.PAYROLL_LOAN;
    }

    private String buildDuplicateFingerprint(DebtRegisterItemInput item) {
        if (item.getInstitutionName() == null || item.getInstitutionName().isBlank()
                || item.getObligationCategory() == null) {
            return null;
        }
        String normInst = item.getInstitutionName().trim().toLowerCase(Locale.ROOT);
        if (item.getAccountOrContractRef() != null && !item.getAccountOrContractRef().isBlank()) {
            return normInst + "|" + item.getObligationCategory() + "|REF:"
                    + item.getAccountOrContractRef().trim().toLowerCase(Locale.ROOT);
        }
        if (item.getMonthlyPayment() != null && item.getOutstandingBalance() != null) {
            return normInst + "|" + item.getObligationCategory() + "|AMT:"
                    + item.getMonthlyPayment().stripTrailingZeros().toPlainString() + ":"
                    + item.getOutstandingBalance().stripTrailingZeros().toPlainString();
        }
        return null;
    }

    private ValidationIssue error(ValidationRuleCode code, String targetId, String message) {
        return ValidationIssue.builder()
                .code(code)
                .severity(ValidationSeverity.ERROR)
                .domain(ValidationDomain.DEBT)
                .targetId(targetId)
                .message(message)
                .build();
    }
}
