package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.enums.ExpenseCategory;
import vn.unit.affordability.financial.dto.ExpenseItemInput;
import vn.unit.affordability.financial.enums.ValidationDomain;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Validates ordinary living expenses per RFP AFF 02, AFF 04 and Jira KAN-273 / KAN-274:
 * - Missing declared expenses cannot silently become minimum floor without bank review.
 * - Checks amount, category, period, household size, applicant share ratio, and staff review evidence.
 * - Ensures card-funded ordinary living expenses are NOT wrongfully excluded from E.
 * - Emits non-blocking WARNING when reviewed monthly expense is below approved floor (floor will apply).
 */
@Component
public class ExpenseValidationRule {

    public List<ValidationIssue> validate(
            List<ExpenseItemInput> expenses,
            List<YearMonth> forecastMonths,
            BigDecimal approvedFloor) {

        List<ValidationIssue> issues = new ArrayList<>();

        if (expenses == null || expenses.isEmpty()) {
            issues.add(ValidationIssue.builder()
                    .code(ValidationRuleCode.MISSING_DECLARED_EXPENSE)
                    .severity(ValidationSeverity.ERROR)
                    .domain(ValidationDomain.EXPENSE)
                    .message("Declared living expenses are missing; cannot silently apply floor without bank review")
                    .build());
            return issues;
        }

        YearMonth startMonth = (forecastMonths != null && !forecastMonths.isEmpty()) ? forecastMonths.get(0) : null;
        YearMonth endMonth = (forecastMonths != null && !forecastMonths.isEmpty())
                ? forecastMonths.get(forecastMonths.size() - 1) : null;

        Map<YearMonth, BigDecimal> monthlyIncludedTotals = new HashMap<>();

        for (int idx = 0; idx < expenses.size(); idx++) {
            ExpenseItemInput item = expenses.get(idx);
            String targetId = (item != null && item.getExpenseId() != null) ? item.getExpenseId() : "expense[" + idx + "]";
            if (item == null) {
                issues.add(error(ValidationRuleCode.MISSING_DECLARED_EXPENSE, targetId, null,
                        "Expense entry at index " + idx + " is null"));
                continue;
            }

            YearMonth period = item.getPeriod();
            if (period == null) {
                issues.add(error(ValidationRuleCode.INVALID_EXPENSE_PERIOD, targetId, null,
                        "Expense period (YearMonth) is required"));
            } else if (startMonth != null && (period.isBefore(startMonth) || period.isAfter(endMonth))) {
                issues.add(error(ValidationRuleCode.INVALID_EXPENSE_PERIOD, targetId, period,
                        "Expense period " + period + " is outside forecast window " + startMonth + ".." + endMonth));
            }

            if (item.getCategory() == null) {
                issues.add(error(ValidationRuleCode.INVALID_EXPENSE_CATEGORY, targetId, period,
                        "Expense category is required"));
            }

            if (item.isUnknownAmount() || item.getDeclaredAmount() == null) {
                issues.add(error(ValidationRuleCode.UNKNOWN_EXPENSE_AMOUNT, targetId, period,
                        "Expense amount is unknown or missing"));
            } else if (item.getDeclaredAmount().compareTo(BigDecimal.ZERO) < 0) {
                issues.add(error(ValidationRuleCode.INVALID_EXPENSE_AMOUNT, targetId, period,
                        "Expense amount must not be negative: " + item.getDeclaredAmount()));
            }

            if (item.getHouseholdSize() == null || item.getHouseholdSize() <= 0) {
                issues.add(error(ValidationRuleCode.INVALID_HOUSEHOLD_SIZE, targetId, period,
                        "Household size must be a positive integer"));
            }

            if (item.getApplicantShareRatio() == null
                    || item.getApplicantShareRatio().compareTo(BigDecimal.ZERO) <= 0
                    || item.getApplicantShareRatio().compareTo(BigDecimal.ONE) > 0) {
                issues.add(error(ValidationRuleCode.INVALID_APPLICANT_SHARE_RATIO, targetId, period,
                        "Applicant share ratio must be within (0, 1]"));
            }

            if (!item.isReviewedByStaff() || item.getSourceRef() == null || item.getSourceRef().isBlank()) {
                issues.add(error(ValidationRuleCode.UNREVIEWED_EXPENSE_EVIDENCE, targetId, period,
                        "Expense must be reviewed by bank staff with a valid source reference"));
            }

            boolean isCardLiving = item.isCardFundedLivingExpense()
                    || item.getCategory() == ExpenseCategory.CARD_LIVING_EXPENSE;
            if (isCardLiving && item.isExcludedFromExpense()) {
                issues.add(error(ValidationRuleCode.CARD_LIVING_EXPENSE_WRONGFULLY_EXCLUDED, targetId, period,
                        "Ordinary card-funded living costs must remain in E regardless of payment method (RFP AFF 04)"));
            }

            if (!item.isExcludedFromExpense()
                    && period != null
                    && item.getDeclaredAmount() != null
                    && item.getDeclaredAmount().compareTo(BigDecimal.ZERO) >= 0
                    && item.getApplicantShareRatio() != null
                    && item.getApplicantShareRatio().compareTo(BigDecimal.ZERO) > 0
                    && item.getApplicantShareRatio().compareTo(BigDecimal.ONE) <= 0) {
                BigDecimal allocated = item.getDeclaredAmount().multiply(item.getApplicantShareRatio());
                monthlyIncludedTotals.merge(period, allocated, BigDecimal::add);
            }
        }

        if (forecastMonths != null) {
            for (YearMonth month : forecastMonths) {
                if (!monthlyIncludedTotals.containsKey(month)) {
                    issues.add(error(ValidationRuleCode.MISSING_DECLARED_EXPENSE, null, month,
                            "No reviewed declared living expense found for forecast month " + month));
                } else if (approvedFloor != null
                        && monthlyIncludedTotals.get(month).compareTo(approvedFloor) < 0) {
                    issues.add(ValidationIssue.builder()
                            .code(ValidationRuleCode.EXPENSE_BELOW_FLOOR_APPLIED)
                            .severity(ValidationSeverity.WARNING)
                            .domain(ValidationDomain.EXPENSE)
                            .period(month)
                            .message("Reviewed living expense (" + monthlyIncludedTotals.get(month)
                                    + ") is below approved floor (" + approvedFloor + "); floor will be applied")
                            .build());
                }
            }
        }

        return issues;
    }

    private ValidationIssue error(ValidationRuleCode code, String targetId, YearMonth period, String message) {
        return ValidationIssue.builder()
                .code(code)
                .severity(ValidationSeverity.ERROR)
                .domain(ValidationDomain.EXPENSE)
                .targetId(targetId)
                .period(period)
                .message(message)
                .build();
    }
}
