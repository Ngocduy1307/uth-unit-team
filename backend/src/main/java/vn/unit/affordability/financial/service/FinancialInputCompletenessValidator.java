package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.FinancialInputValidationRequest;
import vn.unit.affordability.financial.enums.ValidationDomain;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.dto.ValidationReport;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * Orchestrates all Expenses, Debt Register, Payroll Deduction, Repayment Schedule P,
 * and Input Completeness business rules (RFP AFF 01..05, Jira KAN-198 / KAN-273..277).
 */
@Component
@RequiredArgsConstructor
public class FinancialInputCompletenessValidator {

    private final ExpenseValidationRule expenseValidationRule;
    private final DebtRegisterValidationRule debtRegisterValidationRule;
    private final PayrollDeductionValidationRule payrollDeductionValidationRule;
    private final RepaymentScheduleValidationRule repaymentScheduleValidationRule;

    public ValidationReport validate(FinancialInputValidationRequest request) {
        List<ValidationIssue> issues = new ArrayList<>();

        if (request == null) {
            issues.add(ValidationIssue.builder()
                    .code(ValidationRuleCode.MISSING_FORECAST_WINDOW)
                    .severity(ValidationSeverity.ERROR)
                    .domain(ValidationDomain.COMPLETENESS)
                    .message("Validation request must not be null")
                    .build());
            return ValidationReport.fromIssues(issues);
        }

        if (request.getForecastMonths() == null || request.getForecastMonths().isEmpty()) {
            issues.add(ValidationIssue.builder()
                    .code(ValidationRuleCode.MISSING_FORECAST_WINDOW)
                    .severity(ValidationSeverity.ERROR)
                    .domain(ValidationDomain.COMPLETENESS)
                    .message("Forecast calendar months window is required for completeness validation")
                    .build());
        }

        issues.addAll(expenseValidationRule.validate(
                request.getExpenses(),
                request.getForecastMonths(),
                request.getApprovedLivingExpenseFloor()));

        issues.addAll(debtRegisterValidationRule.validate(
                request.getDebtRegister(),
                request.getAnalysisDate(),
                request.getMaxLiabilityEvidenceAgeDays(),
                request.getSalaryReceiptDayOfMonth()));

        issues.addAll(payrollDeductionValidationRule.validate(
                request.getPayrollDeductions(),
                request.getDebtRegister()));

        issues.addAll(repaymentScheduleValidationRule.validate(
                request.getRepaymentSchedule(),
                request.getSalaryReceiptDayOfMonth()));

        return ValidationReport.fromIssues(issues);
    }
}
