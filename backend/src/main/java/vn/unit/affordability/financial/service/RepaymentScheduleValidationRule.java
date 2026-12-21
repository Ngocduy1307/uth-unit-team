package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.RepaymentInstallmentInput;
import vn.unit.affordability.financial.dto.RepaymentScheduleInput;
import vn.unit.affordability.financial.enums.ValidationDomain;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;

/**
 * Validates bank-supplied Repayment Schedule P per RFP AFF 05, KAN-88, KAN-89, and Jira KAN-276:
 * - Checks product version, VND currency, 6..36 month term, and installment count.
 * - Verifies every row: p_j = principal_j + interest_j + mandatoryFee_j == declaredRowTotal.
 * - Verifies schedule total: sum(p_j) == declaredTotalScheduleAmount.
 * - Blocks optional insurance silently bundled into mandatory P.
 * - Verifies dueDate ordering relative to disbursementDate and flags salary/payment timing gaps.
 */
@Component
public class RepaymentScheduleValidationRule {

    public static final int MIN_TERM_MONTHS = 6;
    public static final int MAX_TERM_MONTHS = 36;
    public static final String CORE_CURRENCY = "VND";

    public List<ValidationIssue> validate(RepaymentScheduleInput schedule, Integer salaryReceiptDayOfMonth) {
        List<ValidationIssue> issues = new ArrayList<>();

        if (schedule == null) {
            issues.add(error(ValidationRuleCode.MISSING_REPAYMENT_SCHEDULE, null, null,
                    "Bank-supplied repayment schedule P is required (RFP AFF 05)"));
            return issues;
        }

        String scheduleId = schedule.getScheduleId();

        if (schedule.getProductVersion() == null || schedule.getProductVersion().isBlank()) {
            issues.add(error(ValidationRuleCode.MISSING_REPAYMENT_SCHEDULE, scheduleId, null,
                    "Repayment schedule productVersion is required"));
        }

        if (schedule.getDisbursementDate() == null) {
            issues.add(error(ValidationRuleCode.MISSING_REPAYMENT_SCHEDULE, scheduleId, null,
                    "Proposed disbursementDate is required"));
        }

        if (schedule.getCurrency() == null || !CORE_CURRENCY.equalsIgnoreCase(schedule.getCurrency().trim())) {
            issues.add(error(ValidationRuleCode.OUT_OF_SCOPE_SCHEDULE_CURRENCY, scheduleId, null,
                    "Repayment schedule currency '" + schedule.getCurrency() + "' is outside core VND scope"));
        }

        List<RepaymentInstallmentInput> installments = schedule.getInstallments();
        if (installments == null || installments.isEmpty()) {
            issues.add(error(ValidationRuleCode.MISSING_REPAYMENT_SCHEDULE, scheduleId, null,
                    "Repayment schedule must contain installment rows"));
            return issues;
        }

        Integer term = schedule.getProposedTermMonths();
        if (term == null || term < MIN_TERM_MONTHS || term > MAX_TERM_MONTHS) {
            issues.add(error(ValidationRuleCode.INVALID_REPAYMENT_SCHEDULE_TERM, scheduleId, null,
                    "Proposed term " + term + " is outside core 6..36 months scope"));
        } else if (installments.size() != term) {
            issues.add(error(ValidationRuleCode.INVALID_REPAYMENT_SCHEDULE_TERM, scheduleId, null,
                    "Installment count (" + installments.size() + ") does not match proposed term (" + term + ")"));
        }

        BigDecimal computedScheduleTotal = BigDecimal.ZERO;
        LocalDate previousDueDate = null;

        for (int idx = 0; idx < installments.size(); idx++) {
            RepaymentInstallmentInput row = installments.get(idx);
            String rowTarget = "installment[" + (row != null ? row.getInstallmentNumber() : idx + 1) + "]";

            if (row == null) {
                issues.add(error(ValidationRuleCode.INVALID_INSTALLMENT_ROW, rowTarget, null,
                        "Installment row at index " + idx + " is null"));
                continue;
            }

            YearMonth rowPeriod = row.getDueDate() != null ? YearMonth.from(row.getDueDate()) : null;

            if (row.getDueDate() == null) {
                issues.add(error(ValidationRuleCode.INVALID_INSTALLMENT_DUE_DATE, rowTarget, null,
                        "Installment dueDate is required"));
            } else {
                if (schedule.getDisbursementDate() != null
                        && row.getDueDate().isBefore(schedule.getDisbursementDate())) {
                    issues.add(error(ValidationRuleCode.INVALID_INSTALLMENT_DUE_DATE, rowTarget, rowPeriod,
                            "Installment dueDate " + row.getDueDate()
                                    + " cannot be before disbursementDate " + schedule.getDisbursementDate()));
                }
                if (previousDueDate != null && !row.getDueDate().isAfter(previousDueDate)) {
                    issues.add(error(ValidationRuleCode.INVALID_INSTALLMENT_DUE_DATE, rowTarget, rowPeriod,
                            "Installment dueDate " + row.getDueDate()
                                    + " must be strictly after previous dueDate " + previousDueDate));
                }
                previousDueDate = row.getDueDate();

                if (salaryReceiptDayOfMonth != null
                        && row.getDueDate().getDayOfMonth() < salaryReceiptDayOfMonth) {
                    issues.add(ValidationIssue.builder()
                            .code(ValidationRuleCode.PAYMENT_BEFORE_SALARY_TIMING_GAP)
                            .severity(ValidationSeverity.WARNING)
                            .domain(ValidationDomain.REPAYMENT_SCHEDULE)
                            .targetId(rowTarget)
                            .period(rowPeriod)
                            .message("Installment due day (" + row.getDueDate().getDayOfMonth()
                                    + ") precedes salary receipt day (" + salaryReceiptDayOfMonth
                                    + "); review intramonth liquidity")
                            .build());
                }
            }

            if (row.isOptionalInsuranceIncludedInRowTotal()
                    && row.getOptionalInsuranceFee() != null
                    && row.getOptionalInsuranceFee().compareTo(BigDecimal.ZERO) > 0) {
                issues.add(error(ValidationRuleCode.OPTIONAL_INSURANCE_INCLUDED_IN_MANDATORY_P, rowTarget, rowPeriod,
                        "Optional insurance cannot silently become a mandatory loan charge (RFP AFF 05)"));
            }

            boolean missingComponent = row.getPrincipal() == null
                    || row.getInterest() == null
                    || row.getMandatoryFee() == null
                    || row.getDeclaredRowTotal() == null;
            if (missingComponent) {
                issues.add(error(ValidationRuleCode.INVALID_INSTALLMENT_ROW, rowTarget, rowPeriod,
                        "Installment principal, interest, mandatoryFee, and declaredRowTotal are all required"));
                continue;
            }

            boolean negativeComponent = row.getPrincipal().compareTo(BigDecimal.ZERO) < 0
                    || row.getInterest().compareTo(BigDecimal.ZERO) < 0
                    || row.getMandatoryFee().compareTo(BigDecimal.ZERO) < 0
                    || row.getDeclaredRowTotal().compareTo(BigDecimal.ZERO) < 0;
            if (negativeComponent) {
                issues.add(error(ValidationRuleCode.INVALID_INSTALLMENT_ROW, rowTarget, rowPeriod,
                        "Installment monetary components must not be negative"));
                continue;
            }

            BigDecimal expectedRowTotal = row.getPrincipal()
                    .add(row.getInterest())
                    .add(row.getMandatoryFee());

            if (expectedRowTotal.compareTo(row.getDeclaredRowTotal()) != 0) {
                issues.add(error(ValidationRuleCode.INSTALLMENT_ROW_TOTAL_MISMATCH, rowTarget, rowPeriod,
                        "Installment total mismatch: principal+interest+mandatoryFee=" + expectedRowTotal
                                + " != declaredRowTotal=" + row.getDeclaredRowTotal()));
            }

            computedScheduleTotal = computedScheduleTotal.add(expectedRowTotal);
        }

        if (schedule.getDeclaredTotalScheduleAmount() == null) {
            issues.add(error(ValidationRuleCode.SCHEDULE_TOTAL_MISMATCH, scheduleId, null,
                    "declaredTotalScheduleAmount is required for schedule total verification"));
        } else if (computedScheduleTotal.compareTo(schedule.getDeclaredTotalScheduleAmount()) != 0) {
            issues.add(error(ValidationRuleCode.SCHEDULE_TOTAL_MISMATCH, scheduleId, null,
                    "Schedule total mismatch: sum(p_j)=" + computedScheduleTotal
                            + " != declaredTotalScheduleAmount=" + schedule.getDeclaredTotalScheduleAmount()));
        }

        return issues;
    }

    private ValidationIssue error(ValidationRuleCode code, String targetId, YearMonth period, String message) {
        return ValidationIssue.builder()
                .code(code)
                .severity(ValidationSeverity.ERROR)
                .domain(ValidationDomain.REPAYMENT_SCHEDULE)
                .targetId(targetId)
                .period(period)
                .message(message)
                .build();
    }
}
